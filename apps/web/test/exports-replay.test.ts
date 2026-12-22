// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import {
  createRunJsonExport,
  createRunsCsvExport,
  createScenarioJsonExport,
  downloadExport,
  escapeCsvCell,
} from "../src/features/persistence/exports";
import { MemoryQueueForgeRepository } from "../src/features/persistence/memory-repository";
import {
  assessReplayEligibility,
  verifyReplay,
} from "../src/features/replay/replay";
import { completedSummary, scenarioFixture } from "./phase-three-fixtures";

describe("Phase 3 exports and replay", () => {
  it("creates versioned readable JSON envelopes and formula-safe RFC4180 CSV", async () => {
    let id = 0;
    const repository = new MemoryQueueForgeRepository({
      createId: () => `export-${++id}`,
      now: () => "2026-05-01T00:00:00.000Z",
    });
    const config = scenarioFixture("=SUM(A1:A2)", "export-seed");
    const scenario = await repository.saveScenario(config);
    const summary = completedSummary(config);
    const run = await repository.saveRun({
      source: { type: "CUSTOM" },
      config,
      engineRunId: summary.runId,
      engineVersion: summary.engineVersion,
      summary,
    });
    const scenarioExport = createScenarioJsonExport(
      scenario,
      "2026-05-02T00:00:00.000Z",
    );
    const runExport = createRunJsonExport(run, "2026-05-02T00:00:00.000Z");
    const csv = createRunsCsvExport([run]);

    expect(JSON.parse(scenarioExport.content)).toMatchObject({
      kind: "queueforge-scenario",
      exportVersion: 1,
      configDigest: scenario.configDigest,
      config: { name: "=SUM(A1:A2)" },
    });
    expect(JSON.parse(runExport.content)).toMatchObject({
      kind: "queueforge-run",
      exportVersion: 1,
      record: { id: run.id },
    });
    expect(scenarioExport.filename).toBe("sum-a1-a2-scenario.json");
    expect(csv.content.split("\r\n")[0]).toContain("simulated_duration_ms");
    expect(csv.content).toContain("'=SUM(A1:A2)");
    expect(csv.content).not.toContain("[object Object]");
    expect(escapeCsvCell('hello, "world"')).toBe('"hello, ""world"""');
    expect(escapeCsvCell(" \t=SUM(A1:A2)")).toBe("' \t=SUM(A1:A2)");
    expect(escapeCsvCell(-12.5)).toBe("-12.5");

    expect(() =>
      createRunsCsvExport(Array.from({ length: 10_000 }, () => run)),
    ).toThrow(/2 MB/i);

    const createObjectUrl = vi.fn(() => "blob:queueforge-test");
    const revokeObjectUrl = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: createObjectUrl,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: revokeObjectUrl,
    });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);
    downloadExport(runExport);
    expect(createObjectUrl).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:queueforge-test");
    Reflect.deleteProperty(URL, "createObjectURL");
    Reflect.deleteProperty(URL, "revokeObjectURL");
    click.mockRestore();
  });

  it("verifies all authoritative replay fields and reports mismatches", async () => {
    const repository = new MemoryQueueForgeRepository({
      createId: () => "replay-record",
      now: () => "2026-06-01T00:00:00.000Z",
    });
    const config = scenarioFixture();
    const summary = completedSummary(config);
    const record = await repository.saveRun({
      source: { type: "CUSTOM" },
      config,
      engineRunId: summary.runId,
      engineVersion: summary.engineVersion,
      summary,
    });

    expect(assessReplayEligibility(record).status).toBe("VERIFIED");
    expect(verifyReplay(record, completedSummary(config)).status).toBe(
      "VERIFIED",
    );

    const mismatched = {
      ...structuredClone(summary),
      metrics: {
        ...structuredClone(summary.metrics),
        completedCustomers: summary.metrics.completedCustomers + 1,
      },
    };
    expect(verifyReplay(record, mismatched)).toMatchObject({
      status: "MISMATCH",
      differences: [{ field: "metrics.completedCustomers" }],
    });
    for (const field of [
      "workloadDigest",
      "operationalEventDigest",
      "finalStateDigest",
    ] as const) {
      const digestMismatch = {
        ...structuredClone(summary),
        [field]: "qf-0000000000000000",
      };
      expect(verifyReplay(record, digestMismatch)).toMatchObject({
        status: "MISMATCH",
        differences: [expect.objectContaining({ field })],
      });
    }
    expect(assessReplayEligibility(record, "99.0.0").status).toBe(
      "INCOMPATIBLE",
    );
    expect(
      verifyReplay(record, { ...summary, engineVersion: "99.0.0" }),
    ).toMatchObject({
      status: "INCOMPATIBLE",
      differences: [{ field: "engineVersion" }],
    });
  });
});
