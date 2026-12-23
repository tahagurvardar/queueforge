import { readFileSync } from "node:fs";
import { request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { ApiError, QueueForgeClient } from "@queueforge/api-client";
import {
  EXPERIMENT_LIMITS,
  runReplication,
  SERIAL_LIMITS,
  summariseExperiment,
} from "@queueforge/sim-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createApi, ROUTES } from "../src/api.js";
import { readConfig } from "../src/config.js";
import { openDatabase } from "../src/database.js";
import { SqliteStore } from "../src/store.js";
import { experiment, template, temporaryDirectory } from "./fixtures.js";

const ORIGIN = "http://127.0.0.1:3000";
let directory: ReturnType<typeof temporaryDirectory>;
let store: SqliteStore;
let server: Server;
let base: string;
let client: QueueForgeClient;

beforeEach(async () => {
  vi.spyOn(process.stdout, "write").mockReturnValue(true);
  directory = temporaryDirectory();
  store = new SqliteStore(openDatabase(directory.database));
  server = createApi(
    store,
    readConfig({
      QUEUEFORGE_MAX_BODY_BYTES: "60000",
      QUEUEFORGE_MAX_WORK: "100000",
    }),
  );
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  client = new QueueForgeClient(base);
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  store.close();
  directory.remove();
  vi.restoreAllMocks();
});

async function rejection(promise: Promise<unknown>): Promise<ApiError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  if (!(error instanceof ApiError)) {
    throw new Error("Expected an API error.");
  }
  return error;
}

describe("contract", () => {
  it("documents every route", () => {
    const documented = [
      ...readFileSync(
        new URL("../../../docs/api.md", import.meta.url),
        "utf8",
      ).matchAll(/^\| `([A-Z]+ \/\S*)`/gm),
    ].map(([, route]) => route);
    expect(documented.sort()).toEqual(Object.keys(ROUTES).sort());
  });

  it("creates, reads, updates and deletes scenarios", async () => {
    const created = await client.createScenario(template("manufacturing"));
    expect((await client.getScenario(created.id)).digest).toBe(created.digest);
    const changed = { ...created.scenario, name: "Changed" };
    expect(
      (await client.updateScenario(created.id, 1, changed)).scenario.name,
    ).toBe("Changed");
    const conflict = await rejection(
      client.updateScenario(created.id, 1, changed),
    );
    expect([conflict.status, conflict.code]).toEqual([
      409,
      "REVISION_CONFLICT",
    ]);
    expect((await client.listScenarios({ limit: 1 })).items).toHaveLength(1);
    await client.deleteScenario(created.id);
    expect((await rejection(client.getScenario(created.id))).status).toBe(404);
  });

  it("reports health, readiness and limits", async () => {
    expect(await (await fetch(`${base}/health`)).json()).toEqual({
      status: "ok",
    });
    expect(await client.ready()).toEqual({
      status: "ready",
      schemaVersion: 1,
      liveWorkers: 0,
    });
    await store.reportWorker("w1");
    expect((await client.ready()).liveWorkers).toBe(1);
    expect((await client.info()).limits.maxWork).toBe(100_000);
  });

  it("queues, repeats and cancels jobs", async () => {
    const { id } = await client.createExperiment(experiment());
    const job = await client.submitJob(id, "submit-0001");
    expect(job).toMatchObject({ state: "QUEUED", completed: 0, total: 6 });
    expect((await client.submitJob(id, "submit-0001")).id).toBe(job.id);
    expect((await rejection(client.getResult(job.id))).code).toBe(
      "RESULT_NOT_AVAILABLE",
    );
    expect((await client.cancelJob(job.id)).state).toBe("CANCELLED");
    expect((await client.getExperiment(id)).latestJob?.state).toBe("CANCELLED");
    expect((await rejection(client.submitJob(id, "short"))).status).toBe(400);
  });
});

describe("log", () => {
  it("connects a request with the job that it started, and shows no content", async () => {
    const lines: string[] = [];
    vi.mocked(process.stdout.write).mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });
    const { id } = await client.createExperiment(
      experiment({ name: "Confidential name" }),
    );
    const job = await client.submitJob(id, "logged-0001");
    await vi.waitFor(() => expect(lines).toHaveLength(2));
    const [created, submitted] = lines.map(
      (line) => JSON.parse(line) as Record<string, unknown>,
    );
    expect(created).not.toHaveProperty("job");
    expect(submitted).toMatchObject({ event: "request", job: job.id });
    expect(submitted?.request).toMatch(/^[0-9a-f-]{36}$/);
    expect(lines.join("")).not.toContain("Confidential");
  });
});

describe("export and import", () => {
  async function finishedExport() {
    const spec = experiment();
    const replications = Array.from({ length: spec.replications }, (_, index) =>
      runReplication(spec, index),
    );
    return {
      kind: "queueforge-experiment",
      exportVersion: 2,
      exportedAt: "2026-01-01T00:00:00.000Z",
      spec,
      result: { replications, report: summariseExperiment(spec, replications) },
    } as const;
  }

  it("round-trips a finished experiment once", async () => {
    const file = await finishedExport();
    const imported = await client.importExperiment(file);
    expect(imported.latestJob).toMatchObject({
      state: "SUCCEEDED",
      origin: "IMPORTED",
    });
    const again = await client.importExperiment(file);
    expect(again.latestJob?.id).toBe(imported.latestJob?.id);
    const { spec, result } = await client.exportExperiment(imported.id);
    expect({ spec, result }).toEqual({ spec: file.spec, result: file.result });
  });

  it("answers 201 only when an import stores something new", async () => {
    const file = await finishedExport();
    const post = async (body: unknown): Promise<number> =>
      (
        await fetch(`${base}/v1/imports`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        })
      ).status;
    const specOnly = { ...file, result: null };
    expect(await post(specOnly)).toBe(201); // new experiment
    expect(await post(specOnly)).toBe(200);
    expect(await post(file)).toBe(201); // known experiment, new result
    expect(await post(file)).toBe(200);
  });

  it("rejects a report that its data does not support", async () => {
    const file = await finishedExport();
    const [first, ...rest] = file.result.replications;
    const changes: [unknown, string][] = [
      [{ ...file, exportVersion: 1 }, "UNSUPPORTED_VERSION"],
      [{ ...file, extra: 1 }, "INVALID_SCENARIO"],
      [{ ...file, kind: "other" }, "INVALID_FILE"],
      [
        { ...file, result: { ...file.result, replications: rest } },
        "INVALID_FILE",
      ],
      [
        {
          ...file,
          result: {
            ...file.result,
            replications: [{ ...first, seed: "forged" }, ...rest],
          },
        },
        "INVALID_FILE",
      ],
      [
        { ...file, result: { replications: "x", report: {} } },
        "UNSUPPORTED_VERSION",
      ],
      [{ ...file, spec: null }, "INVALID_SCENARIO"],
    ];
    for (const [change, code] of changes) {
      expect((await rejection(client.importExperiment(change))).code).toBe(
        code,
      );
    }
    expect((await client.listExperiments()).items).toEqual([]);
  });
});

describe("protection", () => {
  const post = (init: RequestInit, path = "/v1/experiments") =>
    fetch(`${base}${path}`, { method: "POST", ...init });

  it("answers allowed origins only", async () => {
    const allowed = await fetch(`${base}/v1`, { headers: { origin: ORIGIN } });
    expect(allowed.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    for (const origin of [
      "https://evil.example",
      "null",
      `${ORIGIN}.evil.example`,
    ]) {
      const refused = await fetch(`${base}/v1`, { headers: { origin } });
      expect(refused.status).toBe(403);
      expect(refused.headers.get("access-control-allow-origin")).toBeNull();
    }
    const preflight = await fetch(`${base}/v1/experiments`, {
      method: "OPTIONS",
      headers: { origin: ORIGIN },
    });
    expect(preflight.status).toBe(204);
  });

  it("refuses foreign host names, which DNS rebinding would use", async () => {
    const status = await new Promise((resolve, reject) => {
      httpRequest(
        `${base}/v1`,
        { headers: { host: "evil.example" } },
        (response) => {
          response.resume();
          resolve(response.statusCode);
        },
      )
        .on("error", reject)
        .end();
    });
    expect(status).toBe(421);
  });

  it("refuses bodies that a cross-site form could send", async () => {
    expect((await post({ body: "{}" })).status).toBe(415);
  });

  it("refuses large bodies, also without a length", async () => {
    const headers = { "content-type": "application/json" };
    const body = JSON.stringify({ spec: "x".repeat(70_000) });
    expect((await post({ headers, body })).status).toBe(413);
    const chunk = new TextEncoder().encode("x".repeat(40_000));
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(chunk);
        controller.enqueue(chunk);
        controller.close();
      },
    });
    const streamed = await post({
      headers,
      body: stream,
      duplex: "half",
    } as RequestInit);
    expect(streamed.status).toBe(413);
  });

  it("refuses experiments that need too much work", async () => {
    const error = await rejection(
      client.createExperiment(experiment({ replications: 400 })),
    );
    expect([error.status, error.code]).toEqual([422, "EXPERIMENT_TOO_LARGE"]);
  });

  it("names invalid fields and hides internal errors", async () => {
    const headers = { "content-type": "application/json" };
    const broken = await post({ headers, body: "{" });
    expect(broken.status).toBe(400);
    const invalid = await rejection(
      client.createExperiment({ ...experiment(), seed: -1 }),
    );
    expect(invalid.details).toContainEqual(expect.stringMatching(/^seed/));

    vi.spyOn(store, "listJobs").mockRejectedValue(new Error("secret path"));
    const internal = await rejection(client.listJobs());
    expect(internal.status).toBe(500);
    expect(internal.message).not.toContain("secret");
  });

  it("treats input as data in queries", async () => {
    const name = "'); DROP TABLE jobs; --";
    const { id } = await client.createExperiment(experiment({ name }));
    expect((await client.getExperiment(id)).name).toBe(name);
    expect((await fetch(`${base}/v1/jobs?before=x'%20OR%201=1`)).status).toBe(
      400,
    );
    expect((await fetch(`${base}/v1/jobs/job_x'%20OR%201=1`)).status).toBe(404);
    expect((await client.listJobs()).items).toEqual([]);
  });

  it("separates unknown paths from wrong methods", async () => {
    expect((await fetch(`${base}/nothing`)).status).toBe(404);
    expect((await fetch(`${base}/health`, { method: "DELETE" })).status).toBe(
      405,
    );
  });
});

describe("configuration", () => {
  it("accepts the largest experiment that the service can export", () => {
    const { stages, ...rest } = template("restaurant");
    const [stage] = stages;
    if (stage === undefined) {
      throw new Error("The template has no stages.");
    }
    const scenario = {
      ...rest,
      stages: Array.from({ length: SERIAL_LIMITS.maxStages }, (_, index) => ({
        ...stage,
        id: `${"stage".repeat(4)}-${index}`,
        name: `Stage ${index}`,
      })),
    };
    const { maxVariants, maxReplications } = EXPERIMENT_LIMITS;
    const spec = experiment({
      replications: maxReplications,
      variants: Array.from({ length: maxVariants }, (_, index) => ({
        id: `variant-${index}`,
        name: `Variant ${index}`,
        scenario,
      })),
    });
    const replication = JSON.stringify(runReplication(spec, 0)).length;
    expect(replication * maxReplications * 1.2).toBeLessThan(
      readConfig({}).maxBodyBytes,
    );
  });

  it.each([
    [{ QUEUEFORGE_HOST: "0.0.0.0" }, /loopback/],
    [{ QUEUEFORGE_ALLOWED_ORIGINS: "*" }, /not an exact origin/],
    [{ QUEUEFORGE_PORT: "80.5" }, /QUEUEFORGE_PORT/],
    [
      { QUEUEFORGE_LEASE_MS: "1000", QUEUEFORGE_HEARTBEAT_MS: "900" },
      /three heartbeats/,
    ],
  ])("rejects %o", (env, message) => {
    expect(() => readConfig(env)).toThrow(message);
  });
});
