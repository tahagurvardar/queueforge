import {
  digest,
  validateScenario,
  type ScenarioConfig,
} from "@queueforge/sim-core";

import { LOCAL_LIBRARY_LIMITS, SCENARIO_RECORD_VERSION } from "./constants";
import {
  defaultCreateId,
  defaultNow,
  RepositoryError,
  type QueueForgeRepository,
  type RepositoryDependencies,
} from "./repository";
import type {
  LibraryContents,
  QuarantinedRecord,
  SaveComparisonInput,
  SavedComparisonPair,
  SavedRunRecord,
  SavedScenarioRecord,
  SaveRunInput,
} from "./types";
import {
  buildSavedRunRecord,
  buildSavedScenarioRecord,
  createComparisonScenarioDigest,
  validateSavedComparisonPair,
  validateSavedRunRecord,
  validateSavedScenarioRecord,
} from "./validation";

function newestFirst<
  T extends { readonly updatedAt?: string; readonly savedAt?: string },
>(left: T, right: T): number {
  return String(right.updatedAt ?? right.savedAt).localeCompare(
    String(left.updatedAt ?? left.savedAt),
  );
}

export class MemoryQueueForgeRepository implements QueueForgeRepository {
  private readonly scenarios = new Map<string, SavedScenarioRecord>();
  private readonly runs = new Map<string, SavedRunRecord>();
  private readonly now: () => string;
  private readonly createId: () => string;

  public constructor(dependencies: RepositoryDependencies = {}) {
    this.now = dependencies.now ?? defaultNow;
    this.createId = dependencies.createId ?? defaultCreateId;
  }

  public async loadLibrary(): Promise<LibraryContents> {
    // Records are validated on the way in, so nothing here can be unreadable.
    const [scenarios, runs] = await Promise.all([
      this.listScenarios(),
      this.listRuns(),
    ]);
    return { scenarios, runs, quarantined: [] };
  }

  public async deleteQuarantined({
    store,
    key,
  }: Pick<QuarantinedRecord, "store" | "key">): Promise<void> {
    this[store].delete(String(key));
  }

  public async listScenarios(): Promise<readonly SavedScenarioRecord[]> {
    return [...this.scenarios.values()]
      .map(validateSavedScenarioRecord)
      .sort(newestFirst);
  }

  public async getScenario(id: string): Promise<SavedScenarioRecord | null> {
    const record = this.scenarios.get(id);
    return record === undefined ? null : validateSavedScenarioRecord(record);
  }

  public async saveScenario(
    config: ScenarioConfig,
  ): Promise<SavedScenarioRecord> {
    this.assertScenarioCapacity(1);
    const record = buildSavedScenarioRecord(
      config,
      this.createId(),
      this.now(),
    );
    this.scenarios.set(record.id, record);
    return validateSavedScenarioRecord(record);
  }

  public async renameScenario(
    id: string,
    name: string,
  ): Promise<SavedScenarioRecord> {
    const existing = this.requireScenario(id);
    const config = validateScenario(
      { ...structuredClone(existing.config), name },
      "public",
    );
    const renamed = validateSavedScenarioRecord({
      ...existing,
      recordVersion: SCENARIO_RECORD_VERSION,
      updatedAt: this.now(),
      configDigest: digest(config),
      config,
    });
    this.scenarios.set(id, renamed);
    return validateSavedScenarioRecord(renamed);
  }

  public async duplicateScenario(id: string): Promise<SavedScenarioRecord> {
    const existing = this.requireScenario(id);
    return this.saveScenario(existing.config);
  }

  public async deleteScenario(id: string): Promise<void> {
    this.scenarios.delete(id);
  }

  public async listRuns(): Promise<readonly SavedRunRecord[]> {
    return [...this.runs.values()]
      .map(validateSavedRunRecord)
      .sort(newestFirst);
  }

  public async getRun(id: string): Promise<SavedRunRecord | null> {
    const record = this.runs.get(id);
    return record === undefined ? null : validateSavedRunRecord(record);
  }

  public async saveRun(input: SaveRunInput): Promise<SavedRunRecord> {
    const candidate = buildSavedRunRecord(input, this.createId(), this.now());
    const duplicate = [...this.runs.values()].find(
      (record) => record.resultKey === candidate.resultKey,
    );
    if (duplicate !== undefined) {
      return validateSavedRunRecord(duplicate);
    }
    this.assertRunCapacity(1);
    this.runs.set(candidate.id, candidate);
    return validateSavedRunRecord(candidate);
  }

  public async saveComparison(
    input: SaveComparisonInput,
  ): Promise<SavedComparisonPair> {
    const baseConfig = structuredClone(input.config);
    const source = {
      type: "COMPARISON" as const,
      comparisonGroupId: input.comparisonGroupId,
    };
    const comparisonScenarioDigest = createComparisonScenarioDigest(
      input.config,
    );
    const savedAt = this.now();
    const fifo = buildSavedRunRecord(
      {
        source,
        comparisonGroupId: input.comparisonGroupId,
        comparisonScenarioDigest,
        config: { ...baseConfig, kitchenStrategy: "FIFO" },
        engineRunId: input.fifoSummary.runId,
        engineVersion: input.fifoSummary.engineVersion,
        summary: input.fifoSummary,
      },
      this.createId(),
      savedAt,
    );
    const septAging = buildSavedRunRecord(
      {
        source,
        comparisonGroupId: input.comparisonGroupId,
        comparisonScenarioDigest,
        config: { ...baseConfig, kitchenStrategy: "SEPT_AGING" },
        engineRunId: input.septAgingSummary.runId,
        engineVersion: input.septAgingSummary.engineVersion,
        summary: input.septAgingSummary,
      },
      this.createId(),
      savedAt,
    );
    const candidatePair = validateSavedComparisonPair(fifo, septAging);
    const byKey = new Map(
      [...this.runs.values()].map((record) => [record.resultKey, record]),
    );
    const existingFifo = byKey.get(fifo.resultKey);
    const existingSept = byKey.get(septAging.resultKey);
    if (existingFifo !== undefined || existingSept !== undefined) {
      if (existingFifo === undefined || existingSept === undefined) {
        throw new RepositoryError(
          "CORRUPT_RECORD",
          "Only one side of this saved comparison exists.",
        );
      }
      const existingPair = validateSavedComparisonPair(
        existingFifo,
        existingSept,
      );
      if (
        existingPair.fifo.comparisonScenarioDigest !==
          candidatePair.fifo.comparisonScenarioDigest ||
        existingPair.septAging.comparisonScenarioDigest !==
          candidatePair.septAging.comparisonScenarioDigest
      ) {
        throw new RepositoryError(
          "CORRUPT_RECORD",
          "The idempotency keys resolve to a different saved comparison.",
        );
      }
      return existingPair;
    }
    this.assertRunCapacity(2);
    this.runs.set(fifo.id, fifo);
    this.runs.set(septAging.id, septAging);
    return candidatePair;
  }

  public async deleteRun(id: string): Promise<void> {
    this.runs.delete(id);
  }

  private requireScenario(id: string): SavedScenarioRecord {
    const record = this.scenarios.get(id);
    if (record === undefined) {
      throw new RepositoryError("NOT_FOUND", "Saved scenario not found.");
    }
    return validateSavedScenarioRecord(record);
  }

  private assertScenarioCapacity(additional: number): void {
    if (this.scenarios.size + additional > LOCAL_LIBRARY_LIMITS.scenarios) {
      throw new RepositoryError(
        "LIMIT_REACHED",
        `The local library can hold up to ${LOCAL_LIBRARY_LIMITS.scenarios} scenarios. Delete one before saving another.`,
      );
    }
  }

  private assertRunCapacity(additional: number): void {
    if (this.runs.size + additional > LOCAL_LIBRARY_LIMITS.runs) {
      throw new RepositoryError(
        "LIMIT_REACHED",
        `The local library can hold up to ${LOCAL_LIBRARY_LIMITS.runs} runs. Delete old records before saving more.`,
      );
    }
  }
}
