import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";

import {
  runReplication,
  summariseExperiment,
  type ExperimentSpec,
} from "@queueforge/sim-core";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { MIGRATIONS, openDatabase, schemaVersion } from "../src/database.js";
import { SqliteStore, type Claim } from "../src/store.js";
import { experiment, template, temporaryDirectory } from "./fixtures.js";

const LEASE = 1_000;
const RETRY = { backoffMs: 100, maxBackoffMs: 250 };
const SUBMIT = { maxAttempts: 3, maxActiveJobs: 5, maxJobs: 100 };

let directory: ReturnType<typeof temporaryDirectory>;
let now: number;
let store: SqliteStore;
/** A second connection, as another process would have. */
let other: SqliteStore;
let spec: ExperimentSpec;

beforeEach(() => {
  directory = temporaryDirectory();
  now = 1_000_000;
  store = new SqliteStore(openDatabase(directory.database), () => now);
  other = new SqliteStore(openDatabase(directory.database), () => now);
  spec = experiment({ replications: 3 });
});

afterEach(() => {
  store.close();
  other.close();
  directory.remove();
});

async function submit(key = "key-00000001"): Promise<string> {
  const { experiment: created } = await store.createExperiment(spec, 100);
  return (await store.submitJob(created.id, key, SUBMIT)).job.id;
}

async function claim(from = store, worker = "w1"): Promise<Claim> {
  const claimed = await from.claimNext(worker, LEASE);
  if (claimed === null) {
    throw new Error("Expected a claim.");
  }
  return claimed;
}

async function runAll(from: SqliteStore, held: Claim): Promise<void> {
  for (let index = 0; index < spec.replications; index += 1) {
    if (!held.done.includes(index)) {
      await from.saveReplication(
        held.jobId,
        held.fence,
        runReplication(spec, index),
        LEASE,
      );
    }
  }
}

const report = async (jobId: string) =>
  summariseExperiment(spec, await store.getReplications(jobId));

describe("submission", () => {
  it("returns the first job for a repeated key", async () => {
    const { experiment: created } = await store.createExperiment(spec, 100);
    const first = await store.submitJob(created.id, "same-key-1", SUBMIT);
    const again = await other.submitJob(created.id, "same-key-1", SUBMIT);
    expect([first.created, again.created]).toEqual([true, false]);
    expect(again.job.id).toBe(first.job.id);
    expect(
      (await store.listJobs({ limit: 10, before: null })).items,
    ).toHaveLength(1);
  });

  it("refuses a key that belongs to another experiment", async () => {
    await submit("same-key-1");
    const { experiment: second } = await store.createExperiment(
      experiment({ name: "Other" }),
      100,
    );
    await expect(
      store.submitJob(second.id, "same-key-1", SUBMIT),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
  });

  it("limits active jobs and stored experiments", async () => {
    const { experiment: created } = await store.createExperiment(spec, 1);
    const options = { ...SUBMIT, maxActiveJobs: 1 };
    await store.submitJob(created.id, "key-00000001", options);
    await expect(
      store.submitJob(created.id, "key-00000002", options),
    ).rejects.toMatchObject({ code: "TOO_MANY_JOBS" });
    await expect(
      store.createExperiment(experiment({ name: "Other" }), 1),
    ).rejects.toMatchObject({ code: "STORAGE_LIMIT" });
    expect((await store.createExperiment(spec, 1)).created).toBe(false);
  });
});

describe("metrics", () => {
  it("counts jobs, waiting time and lost attempts", async () => {
    expect(await store.metrics(LEASE)).toMatchObject({
      jobs: { QUEUED: 0, SUCCEEDED: 0 },
      oldestWaitingMs: null,
      liveWorkers: 0,
      recent: { jobs: 0, medianQueuedMs: null, medianRunMs: null },
    });
    const jobId = await submit();
    now += 400;
    expect((await store.metrics(LEASE)).oldestWaitingMs).toBe(400);
    const held = await claim();
    now += LEASE;
    await store.recoverExpired(RETRY);
    now += RETRY.backoffMs;
    const next = await claim(other, "w2");
    await runAll(other, next);
    now += 50;
    await other.completeJob(jobId, next.fence, await report(jobId));
    await submit("key-00000002");
    await store.reportWorker("w2");
    expect(held.jobId).toBe(jobId);
    expect(await store.metrics(LEASE)).toEqual({
      jobs: {
        QUEUED: 1,
        RUNNING: 0,
        SUCCEEDED: 1,
        FAILED: 0,
        CANCELLED: 0,
        DEAD: 0,
      },
      oldestWaitingMs: 0,
      liveWorkers: 1,
      failedAttempts: 0,
      lostAttempts: 1,
      recent: {
        jobs: 1,
        medianQueuedMs: 400,
        medianRunMs: LEASE + RETRY.backoffMs + 50,
      },
    });
  });
});

describe("storage", () => {
  it("stops storing jobs at the limit, but repeats a known key", async () => {
    const { experiment: created } = await store.createExperiment(spec, 100);
    const limits = { ...SUBMIT, maxJobs: 1 };
    const { job } = await store.submitJob(created.id, "key-00000001", limits);
    await store.requestCancel(job.id);
    await expect(
      store.submitJob(created.id, "key-00000002", limits),
    ).rejects.toMatchObject({ code: "STORAGE_LIMIT" });
    await expect(
      store.submitJob(created.id, "key-00000001", limits),
    ).resolves.toMatchObject({ created: false });
  });

  it("refuses damaged and foreign files without changing them", () => {
    const damaged = join(directory.path, "damaged.db");
    writeFileSync(damaged, "This is not a database. ".repeat(100));
    const before = readFileSync(damaged);
    expect(() => openDatabase(damaged)).toThrow(/damaged or is not a SQLite/);
    expect(readFileSync(damaged)).toEqual(before);

    const foreign = join(directory.path, "foreign.db");
    const database = new Database(foreign);
    database.exec("CREATE TABLE theirs (value TEXT)");
    database.close();
    const original = readFileSync(foreign);
    expect(() => openDatabase(foreign)).toThrow(/belongs to another program/);
    expect(readFileSync(foreign)).toEqual(original);
  });
});

describe("claims", () => {
  it("gives a job to one worker only", async () => {
    await submit();
    const claims = await Promise.all([
      store.claimNext("w1", LEASE),
      other.claimNext("w2", LEASE),
    ]);
    expect(claims.filter((held) => held !== null)).toHaveLength(1);
  });

  it("runs to success and records each step", async () => {
    const id = await submit();
    const held = await claim();
    await runAll(store, held);
    expect(await store.completeJob(id, held.fence, await report(id))).toBe(
      "HELD",
    );
    expect(await store.getJob(id)).toMatchObject({
      state: "SUCCEEDED",
      attempts: 1,
      completed: 3,
      total: 3,
    });
    expect((await store.listJobEvents(id)).map(({ type }) => type)).toEqual([
      "QUEUED",
      "STARTED",
      "SUCCEEDED",
    ]);
  });

  it("refuses to succeed with missing replications", async () => {
    const id = await submit();
    const held = await claim();
    await expect(
      store.completeJob(id, held.fence, await report(id)),
    ).rejects.toThrow(/missing replications/);
    expect((await store.getJob(id)).state).toBe("RUNNING");
  });
});

describe("expired leases", () => {
  it("keeps a job whose lease is renewed", async () => {
    const id = await submit();
    const held = await claim();
    for (let beat = 0; beat < 5; beat += 1) {
      now += LEASE - 1;
      expect(await store.heartbeat(id, held.fence, LEASE)).toBe("HELD");
      expect(await other.recoverExpired(RETRY)).toBe(0);
    }
  });

  it("continues with another worker and keeps finished replications", async () => {
    const id = await submit();
    const first = await claim();
    await store.saveReplication(
      id,
      first.fence,
      runReplication(spec, 0),
      LEASE,
    );
    now += LEASE;
    expect(await other.recoverExpired(RETRY)).toBe(1);
    expect(await other.claimNext("w2", LEASE)).toBeNull();
    now += RETRY.backoffMs;
    const second = await claim(other, "w2");
    expect(second.fence).toBeGreaterThan(first.fence);
    expect(second.done).toEqual([0]);
  });

  it("ignores everything that a replaced worker still sends", async () => {
    const id = await submit();
    const stale = await claim();
    now += LEASE;
    await other.recoverExpired(RETRY);
    const late = runReplication(spec, 1);
    // Between the recovery and the next claim nobody owns the job.
    expect(await store.saveReplication(id, stale.fence, late, LEASE)).toBe(
      "LOST",
    );
    now += RETRY.backoffMs;
    const current = await claim(other, "w2");

    const attempts = [
      store.heartbeat(id, stale.fence, LEASE),
      store.saveReplication(id, stale.fence, late, LEASE),
      store.completeJob(id, stale.fence, await report(id)),
      store.failJob(id, stale.fence, { code: "X", message: "x" }, null),
      store.acknowledgeCancel(id, stale.fence),
      store.releaseJob(id, stale.fence),
    ];
    expect(new Set(await Promise.all(attempts))).toEqual(new Set(["LOST"]));
    expect(await store.getReplications(id)).toEqual([]);

    await runAll(other, current);
    await other.completeJob(id, current.fence, await report(id));
    expect(await store.completeJob(id, stale.fence, await report(id))).toBe(
      "LOST",
    );
    expect(await store.getJob(id)).toMatchObject({
      state: "SUCCEEDED",
      attempts: 2,
    });
  });

  it("ends as DEAD after the last attempt, with growing pauses", async () => {
    const id = await submit();
    const pauses: unknown[] = [];
    for (let attempt = 1; attempt <= SUBMIT.maxAttempts; attempt += 1) {
      await claim();
      now += LEASE;
      await store.recoverExpired(RETRY);
      now += RETRY.maxBackoffMs;
    }
    for (const { type, detail } of await store.listJobEvents(id)) {
      if (type === "RETRY_SCHEDULED") {
        pauses.push(detail.delayMs);
      }
    }
    expect(pauses).toEqual([100, 200]);
    expect(await store.getJob(id)).toMatchObject({
      state: "DEAD",
      attempts: 3,
      error: { code: "LEASE_EXPIRED" },
    });
    expect(await store.claimNext("w1", LEASE)).toBeNull();
  });
});

describe("failures", () => {
  it("retries a temporary error and ends on a permanent one", async () => {
    const id = await submit();
    const first = await claim();
    const error = { code: "THREAD_CRASHED", message: "crashed" };
    await store.failJob(id, first.fence, error, RETRY);
    expect(await store.getJob(id)).toMatchObject({ state: "QUEUED", error });
    now += RETRY.backoffMs;
    const second = await claim();
    expect((await store.getJob(id)).error).toBeNull();
    await store.failJob(
      id,
      second.fence,
      { code: "SIMULATION_FAILED", message: "bad" },
      null,
    );
    expect((await store.getJob(id)).state).toBe("FAILED");
  });

  it("accepts a repeated result and rejects a different one", async () => {
    const id = await submit();
    const { fence } = await claim();
    const result = runReplication(spec, 0);
    await store.saveReplication(id, fence, result, LEASE);
    expect(await store.saveReplication(id, fence, result, LEASE)).toBe("HELD");
    expect((await store.getJob(id)).completed).toBe(1);
    await expect(
      store.saveReplication(id, fence, { ...result, seed: "changed" }, LEASE),
    ).rejects.toMatchObject({ code: "NONDETERMINISTIC_RESULT" });
  });

  it("returns a job at shutdown without using an attempt", async () => {
    const id = await submit();
    const held = await claim();
    await store.releaseJob(id, held.fence);
    expect(await store.getJob(id)).toMatchObject({
      state: "QUEUED",
      attempts: 0,
    });
    expect((await claim(other, "w2")).fence).toBe(held.fence + 1);
  });
});

describe("cancellation races", () => {
  it("cancels a queued job at once", async () => {
    const id = await submit();
    expect((await store.requestCancel(id)).state).toBe("CANCELLED");
    expect(await store.claimNext("w1", LEASE)).toBeNull();
  });

  it("wins when it comes before completion", async () => {
    const id = await submit();
    const held = await claim();
    await runAll(store, held);
    expect((await other.requestCancel(id)).cancelRequested).toBe(true);
    expect(await store.heartbeat(id, held.fence, LEASE)).toBe(
      "CANCEL_REQUESTED",
    );
    await store.completeJob(id, held.fence, await report(id));
    expect((await store.getJob(id)).state).toBe("CANCELLED");
    expect(await store.getReport(id)).toBeNull();
  });

  it("changes nothing when it comes after completion", async () => {
    const id = await submit();
    const held = await claim();
    await runAll(store, held);
    await store.completeJob(id, held.fence, await report(id));
    expect(await other.requestCancel(id)).toMatchObject({
      state: "SUCCEEDED",
      cancelRequested: false,
    });
  });

  it("still ends the job when the worker dies before it notices", async () => {
    const id = await submit();
    await claim();
    await store.requestCancel(id);
    now += LEASE;
    await other.recoverExpired(RETRY);
    expect((await store.getJob(id)).state).toBe("CANCELLED");
  });
});

describe("stored data", () => {
  it("detects a scenario that changed since it was read", async () => {
    const created = await store.createScenario(template("warehouse"), 10);
    const next = { ...template("warehouse"), name: "Renamed" };
    expect((await store.updateScenario(created.id, 1, next)).revision).toBe(2);
    await expect(
      other.updateScenario(created.id, 1, next),
    ).rejects.toMatchObject({ code: "REVISION_CONFLICT" });
  });

  it("pages through history without gaps or repeats", async () => {
    for (let index = 0; index < 7; index += 1) {
      await store.createExperiment(experiment({ name: `E${index}` }), 100);
    }
    const names: string[] = [];
    let before: string | null = null;
    do {
      const page = await store.listExperiments({ limit: 3, before });
      names.push(...page.items.map(({ name }) => name));
      before = page.next;
    } while (before !== null);
    expect(names).toEqual(["E6", "E5", "E4", "E3", "E2", "E1", "E0"]);
  });

  it("deletes an experiment with its jobs, but not while one is active", async () => {
    const id = await submit();
    const { experimentId } = await store.getJob(id);
    await expect(store.deleteExperiment(experimentId)).rejects.toMatchObject({
      code: "JOB_ACTIVE",
    });
    await store.requestCancel(id);
    await store.deleteExperiment(experimentId);
    await expect(store.getJob(id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("migrations", () => {
  it("wait while another process is creating the file", async () => {
    const file = join(directory.path, "new.db");
    const holder = new Worker(
      `const { parentPort, workerData } = require("node:worker_threads");
       const database = new (require("better-sqlite3"))(workerData);
       database.exec("BEGIN IMMEDIATE");
       parentPort.postMessage("locked");
       Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
       database.exec("COMMIT");
       database.close();`,
      { eval: true, workerData: file },
    );
    const ended = once(holder, "exit");
    await once(holder, "message");
    const database = openDatabase(file);
    expect(database.pragma("journal_mode", { simple: true })).toBe("wal");
    expect(schemaVersion(database)).toBe(1);
    database.close();
    await ended;
  });

  it("apply once, in order, and keep existing data", async () => {
    const id = await submit();
    const extended = [
      ...MIGRATIONS,
      {
        version: 2,
        name: "note",
        sql: "ALTER TABLE experiments ADD COLUMN note TEXT",
      },
    ];
    for (let start = 0; start < 2; start += 1) {
      const database = openDatabase(directory.database, extended);
      expect(schemaVersion(database)).toBe(2);
      database.close();
    }
    expect((await store.getJob(id)).state).toBe("QUEUED");
  });

  it("leave no trace when one fails", () => {
    const broken = [
      ...MIGRATIONS,
      { version: 2, name: "broken", sql: "CREATE TABLE extra (id); NONSENSE" },
    ];
    expect(() => openDatabase(directory.database, broken)).toThrow();
    const database = openDatabase(directory.database);
    expect(schemaVersion(database)).toBe(1);
    expect(
      database
        .prepare("SELECT 1 FROM sqlite_master WHERE name = 'extra'")
        .get(),
    ).toBeUndefined();
    database.close();
  });

  it("refuse a file from a newer release", () => {
    const database = openDatabase(directory.database);
    database.pragma("user_version = 99");
    database.close();
    expect(() => openDatabase(directory.database)).toThrow(/schema version 99/);
  });
});
