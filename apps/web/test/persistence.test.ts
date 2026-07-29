import { digest, type ScenarioConfig } from "@queueforge/sim-core";
import { afterEach, describe, expect, it } from "vitest";

import { IndexedDbQueueForgeRepository } from "../src/features/persistence/indexeddb-repository";
import { MemoryQueueForgeRepository } from "../src/features/persistence/memory-repository";
import {
  RepositoryError,
  toRepositoryError,
} from "../src/features/persistence/repository";
import {
  validateSavedRunRecord,
  validateSavedScenarioRecord,
} from "../src/features/persistence/validation";
import { completedSummary, scenarioFixture } from "./phase-three-fixtures";

const databaseNames: string[] = [];

async function deleteDatabase(name: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Database deletion blocked."));
  });
}

afterEach(async () => {
  for (const name of databaseNames.splice(0)) {
    await deleteDatabase(name);
  }
});

describe("QueueForge repositories", () => {
  it("saves defensive scenario records, renames, duplicates, and orders by newest update", async () => {
    const ids = ["scenario-a", "scenario-b", "scenario-c"];
    const times = [
      "2026-01-01T00:00:00.000Z",
      "2026-01-02T00:00:00.000Z",
      "2026-01-03T00:00:00.000Z",
    ];
    const repository = new MemoryQueueForgeRepository({
      createId: () => ids.shift() ?? "fallback",
      now: () => times.shift() ?? "2026-01-04T00:00:00.000Z",
    });
    const input = structuredClone(scenarioFixture()) as ScenarioConfig & {
      name: string;
    };
    const saved = await repository.saveScenario(input);
    input.name = "mutated outside";

    expect(saved.config.name).toBe("Phase 3 test scenario");
    expect(Object.isFrozen(saved.config)).toBe(true);
    const duplicate = await repository.duplicateScenario(saved.id);
    const renamed = await repository.renameScenario(saved.id, "Renamed");
    const records = await repository.listScenarios();

    expect(renamed.config.name).toBe("Renamed");
    expect(renamed.configDigest).toBe(digest(renamed.config));
    expect(duplicate.id).not.toBe(saved.id);
    expect(records.map((record) => record.id)).toEqual([
      saved.id,
      duplicate.id,
    ]);
    await repository.deleteScenario(duplicate.id);
    expect(await repository.getScenario(duplicate.id)).toBeNull();
  });

  it("uses stable result keys for idempotent run saves and atomic comparison pairs", async () => {
    let id = 0;
    const repository = new MemoryQueueForgeRepository({
      createId: () => `record-${++id}`,
      now: () => "2026-02-01T00:00:00.000Z",
    });
    const config = scenarioFixture();
    const summary = completedSummary(config);
    const input = {
      source: { type: "CUSTOM" as const },
      config,
      engineRunId: summary.runId,
      engineVersion: summary.engineVersion,
      summary,
    };
    const first = await repository.saveRun(input);
    const duplicate = await repository.saveRun(input);

    expect(duplicate.id).toBe(first.id);
    expect((await repository.listRuns()).length).toBe(1);

    const septConfig = {
      ...structuredClone(config),
      kitchenStrategy: "SEPT_AGING" as const,
    };
    const pair = await repository.saveComparison({
      comparisonGroupId: "comparison-one",
      config,
      fifoSummary: summary,
      septAgingSummary: completedSummary(septConfig),
    });
    expect(pair.fifo.comparisonGroupId).toBe("comparison-one");
    expect(pair.septAging.comparisonGroupId).toBe("comparison-one");
    expect(pair.fifo.comparisonScenarioDigest).toBe(
      pair.septAging.comparisonScenarioDigest,
    );
    expect(pair.fifo.summary.workloadDigest).toBe(
      pair.septAging.summary.workloadDigest,
    );
    const duplicatePair = await repository.saveComparison({
      comparisonGroupId: "comparison-one",
      config,
      fifoSummary: summary,
      septAgingSummary: completedSummary(septConfig),
    });
    expect(duplicatePair.fifo.id).toBe(pair.fifo.id);
    expect(duplicatePair.septAging.id).toBe(pair.septAging.id);
    expect((await repository.listRuns()).length).toBe(3);
  });

  it("enforces scenario capacity without silently deleting old records", async () => {
    let id = 0;
    const repository = new MemoryQueueForgeRepository({
      createId: () => `scenario-${++id}`,
      now: () => "2026-03-01T00:00:00.000Z",
    });
    for (let index = 0; index < 30; index += 1) {
      await repository.saveScenario(
        scenarioFixture(`Scenario ${index}`, `seed-${index}`),
      );
    }
    await expect(
      repository.saveScenario(scenarioFixture("Overflow", "overflow")),
    ).rejects.toMatchObject({
      code: "LIMIT_REACHED",
    });
    expect((await repository.listScenarios()).length).toBe(30);
  });

  it("persists validated records across native IndexedDB repository instances", async () => {
    const databaseName = `queueforge-test-${crypto.randomUUID()}`;
    databaseNames.push(databaseName);
    const first = new IndexedDbQueueForgeRepository({
      databaseName,
      createId: () => "indexed-scenario",
      now: () => "2026-04-01T00:00:00.000Z",
    });
    const saved = await first.saveScenario(scenarioFixture());
    first.close();
    const second = new IndexedDbQueueForgeRepository({ databaseName });

    const loaded = await second.getScenario(saved.id);
    expect(loaded).toEqual(saved);
    expect(Object.isFrozen(loaded?.config)).toBe(true);
    second.close();
  });

  it("aborts both comparison inserts when one IndexedDB write fails", async () => {
    const databaseName = `queueforge-atomic-${crypto.randomUUID()}`;
    databaseNames.push(databaseName);
    const repository = new IndexedDbQueueForgeRepository({
      databaseName,
      createId: () => "same-record-id",
      now: () => "2026-04-02T00:00:00.000Z",
    });
    const config = scenarioFixture();
    const septConfig = {
      ...structuredClone(config),
      kitchenStrategy: "SEPT_AGING" as const,
    };
    await expect(
      repository.saveComparison({
        comparisonGroupId: "atomic-comparison",
        config,
        fifoSummary: completedSummary(config),
        septAgingSummary: completedSummary(septConfig),
      }),
    ).rejects.toBeTruthy();
    expect(await repository.listRuns()).toEqual([]);
    repository.close();
  });

  it("rejects mismatched comparison workloads before writing either record", async () => {
    const databaseName = `queueforge-workload-${crypto.randomUUID()}`;
    databaseNames.push(databaseName);
    const repository = new IndexedDbQueueForgeRepository({
      databaseName,
      createId: () => crypto.randomUUID(),
      now: () => "2026-04-02T01:00:00.000Z",
    });
    const config = scenarioFixture();
    const septConfig = {
      ...structuredClone(config),
      kitchenStrategy: "SEPT_AGING" as const,
    };
    const mismatchedSept = {
      ...completedSummary(septConfig),
      workloadDigest: "qf-0000000000000000",
    };
    await expect(
      repository.saveComparison({
        comparisonGroupId: "mismatched-workload",
        config,
        fifoSummary: completedSummary(config),
        septAgingSummary: mismatchedSept,
      }),
    ).rejects.toMatchObject({ code: "CORRUPT_RECORD" });
    expect(await repository.listRuns()).toEqual([]);
    repository.close();
  });

  it("serialises concurrent run saves so the IndexedDB limit cannot be bypassed", async () => {
    const databaseName = `queueforge-race-${crypto.randomUUID()}`;
    databaseNames.push(databaseName);
    let id = 0;
    const repository = new IndexedDbQueueForgeRepository({
      databaseName,
      createId: () => `race-${++id}`,
      now: () => "2026-04-02T02:00:00.000Z",
    });
    const save = async (index: number): Promise<void> => {
      const config = scenarioFixture(`Race ${index}`, `race-${index}`);
      const summary = completedSummary(config);
      await repository.saveRun({
        source: { type: "CUSTOM" },
        config,
        engineRunId: summary.runId,
        engineVersion: summary.engineVersion,
        summary,
      });
    };
    await Promise.all(Array.from({ length: 49 }, (_, index) => save(index)));
    const contenders = await Promise.allSettled([save(49), save(50)]);
    expect(
      contenders.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      contenders.filter(
        (result) =>
          result.status === "rejected" &&
          result.reason instanceof RepositoryError &&
          result.reason.code === "LIMIT_REACHED",
      ),
    ).toHaveLength(1);
    expect(await repository.listRuns()).toHaveLength(50);
    repository.close();
  });

  it("serialises concurrent scenario saves at the IndexedDB limit", async () => {
    const databaseName = `queueforge-scenario-race-${crypto.randomUUID()}`;
    databaseNames.push(databaseName);
    let id = 0;
    const repository = new IndexedDbQueueForgeRepository({
      databaseName,
      createId: () => `scenario-race-${++id}`,
      now: () => "2026-04-02T03:00:00.000Z",
    });
    await Promise.all(
      Array.from({ length: 29 }, (_, index) =>
        repository.saveScenario(
          scenarioFixture(`Scenario race ${index}`, `scenario-race-${index}`),
        ),
      ),
    );
    const contenders = await Promise.allSettled([
      repository.saveScenario(
        scenarioFixture("Scenario race 29", "scenario-race-29"),
      ),
      repository.saveScenario(
        scenarioFixture("Scenario race 30", "scenario-race-30"),
      ),
    ]);
    expect(
      contenders.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      contenders.filter(
        (result) =>
          result.status === "rejected" &&
          result.reason instanceof RepositoryError &&
          result.reason.code === "LIMIT_REACHED",
      ),
    ).toHaveLength(1);
    expect(await repository.listScenarios()).toHaveLength(30);
    repository.close();
  });

  it("serialises competing atomic comparisons at the IndexedDB run limit", async () => {
    const databaseName = `queueforge-comparison-race-${crypto.randomUUID()}`;
    databaseNames.push(databaseName);
    let id = 0;
    const repository = new IndexedDbQueueForgeRepository({
      databaseName,
      createId: () => `comparison-race-${++id}`,
      now: () => "2026-04-02T04:00:00.000Z",
    });
    for (let index = 0; index < 48; index += 1) {
      const config = scenarioFixture(
        `Comparison race seed ${index}`,
        `comparison-race-seed-${index}`,
      );
      const summary = completedSummary(config);
      await repository.saveRun({
        source: { type: "CUSTOM" },
        config,
        engineRunId: summary.runId,
        engineVersion: summary.engineVersion,
        summary,
      });
    }
    const comparisonInput = (suffix: string) => {
      const config = scenarioFixture(
        `Comparison contender ${suffix}`,
        `comparison-contender-${suffix}`,
      );
      const septConfig = {
        ...structuredClone(config),
        kitchenStrategy: "SEPT_AGING" as const,
      };
      return {
        comparisonGroupId: `comparison-contender-${suffix}`,
        config,
        fifoSummary: completedSummary(config),
        septAgingSummary: completedSummary(septConfig),
      };
    };
    const contenders = await Promise.allSettled([
      repository.saveComparison(comparisonInput("a")),
      repository.saveComparison(comparisonInput("b")),
    ]);
    expect(
      contenders.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      contenders.filter(
        (result) =>
          result.status === "rejected" &&
          result.reason instanceof RepositoryError &&
          result.reason.code === "LIMIT_REACHED",
      ),
    ).toHaveLength(1);
    const runs = await repository.listRuns();
    expect(runs).toHaveLength(50);
    const comparisonRuns = runs.filter(
      (record) => record.source.type === "COMPARISON",
    );
    expect(comparisonRuns).toHaveLength(2);
    expect(
      new Set(comparisonRuns.map((record) => record.comparisonGroupId)).size,
    ).toBe(1);
    repository.close();
  });

  it("enforces the run limit and maps unavailable and quota failures safely", async () => {
    let id = 0;
    const repository = new MemoryQueueForgeRepository({
      createId: () => `run-${++id}`,
      now: () => "2026-04-03T00:00:00.000Z",
    });
    for (let index = 0; index < 50; index += 1) {
      const config = scenarioFixture(
        `Run limit ${index}`,
        `run-limit-${index}`,
      );
      const summary = completedSummary(config);
      await repository.saveRun({
        source: { type: "CUSTOM" },
        config,
        engineRunId: summary.runId,
        engineVersion: summary.engineVersion,
        summary,
      });
    }
    const overflowConfig = scenarioFixture("Run overflow", "run-overflow");
    const overflowSummary = completedSummary(overflowConfig);
    await expect(
      repository.saveRun({
        source: { type: "CUSTOM" },
        config: overflowConfig,
        engineRunId: overflowSummary.runId,
        engineVersion: overflowSummary.engineVersion,
        summary: overflowSummary,
      }),
    ).rejects.toMatchObject({ code: "LIMIT_REACHED" });
    expect((await repository.listRuns()).length).toBe(50);

    const unavailable = new IndexedDbQueueForgeRepository({
      indexedDb: null,
    });
    await expect(unavailable.listScenarios()).rejects.toMatchObject({
      code: "UNAVAILABLE",
    });
    const quotaError = toRepositoryError(
      new DOMException("quota", "QuotaExceededError"),
    );
    expect(quotaError).toBeInstanceOf(RepositoryError);
    expect(quotaError).toMatchObject({
      code: "QUOTA_EXCEEDED",
    });
  });

  it("rejects future and digest-corrupt records safely", () => {
    const config = scenarioFixture();
    expect(() =>
      validateSavedScenarioRecord({
        recordVersion: 2,
        id: "future",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        configDigest: digest(config),
        config,
      }),
    ).toThrow(/newer QueueForge version/i);
    expect(() =>
      validateSavedScenarioRecord({
        recordVersion: 1,
        id: "corrupt",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        configDigest: "qf-0000000000000000",
        config,
      }),
    ).toThrow(/digest/i);

    const summary = completedSummary(config);
    const validRun = {
      recordVersion: 1,
      id: "run-record",
      savedAt: "2026-01-01T00:00:00.000Z",
      resultKey: "qf-0000000000000000",
      source: { type: "CUSTOM" },
      comparisonGroupId: null,
      comparisonScenarioDigest: null,
      configDigest: digest(config),
      config,
      engineRunId: summary.runId,
      engineVersion: summary.engineVersion,
      summary,
    };
    expect(() => validateSavedRunRecord(validRun)).toThrow(/result key/i);
    expect(() =>
      validateSavedRunRecord({
        ...validRun,
        summary: {
          ...summary,
          status: "RUNNING",
          terminationReason: null,
          isComplete: false,
        },
      }),
    ).toThrow(/configuration or source/i);
  });
});
