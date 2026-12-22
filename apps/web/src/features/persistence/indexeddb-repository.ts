import {
  digest,
  validateScenario,
  type ScenarioConfig,
} from "@queueforge/sim-core";

import {
  LOCAL_LIBRARY_LIMITS,
  PERSISTENCE_STORES,
  QUEUEFORGE_DATABASE_NAME,
  QUEUEFORGE_DATABASE_VERSION,
  SCENARIO_RECORD_VERSION,
} from "./constants";
import {
  defaultCreateId,
  defaultNow,
  RepositoryError,
  toRepositoryError,
  type QueueForgeRepository,
  type RepositoryDependencies,
} from "./repository";
import type {
  LibraryContents,
  LibraryStore,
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
  partitionRecords,
  validateSavedComparisonPair,
  validateSavedRunRecord,
  validateSavedScenarioRecord,
} from "./validation";

export interface IndexedDbRepositoryOptions extends RepositoryDependencies {
  readonly databaseName?: string;
  readonly indexedDb?: IDBFactory | null;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.addEventListener("success", () => resolve(request.result), {
      once: true,
    });
    request.addEventListener(
      "error",
      () => reject(request.error ?? new Error("IndexedDB request failed.")),
      { once: true },
    );
  });
}

function transactionComplete(transaction: IDBTransaction): Promise<void> {
  const completion = new Promise<void>((resolve, reject) => {
    transaction.addEventListener("complete", () => resolve(), { once: true });
    transaction.addEventListener(
      "abort",
      () =>
        reject(
          transaction.error ?? new Error("IndexedDB transaction aborted."),
        ),
      { once: true },
    );
    transaction.addEventListener(
      "error",
      () =>
        reject(transaction.error ?? new Error("IndexedDB transaction failed.")),
      { once: true },
    );
  });
  // A request can abort before its caller reaches `await completion`.
  // Attaching a handler now avoids a transient unhandled-rejection report;
  // awaiting the original promise still observes the rejection.
  void completion.catch(() => undefined);
  return completion;
}

function newestScenarioFirst(
  left: SavedScenarioRecord,
  right: SavedScenarioRecord,
): number {
  return right.updatedAt.localeCompare(left.updatedAt);
}

function newestRunFirst(left: SavedRunRecord, right: SavedRunRecord): number {
  return right.savedAt.localeCompare(left.savedAt);
}

export class IndexedDbQueueForgeRepository implements QueueForgeRepository {
  private readonly now: () => string;
  private readonly createId: () => string;
  private readonly databaseName: string;
  private readonly indexedDb: IDBFactory | undefined;
  private databasePromise: Promise<IDBDatabase> | null = null;

  public constructor(options: IndexedDbRepositoryOptions = {}) {
    this.now = options.now ?? defaultNow;
    this.createId = options.createId ?? defaultCreateId;
    this.databaseName = options.databaseName ?? QUEUEFORGE_DATABASE_NAME;
    this.indexedDb =
      options.indexedDb === null
        ? undefined
        : (options.indexedDb ??
          (typeof globalThis.indexedDB === "undefined"
            ? undefined
            : globalThis.indexedDB));
  }

  public async loadLibrary(): Promise<LibraryContents> {
    return this.withDatabase(async (database) => {
      const [scenarioEntries, runEntries] = await Promise.all([
        this.readEntries(database, "scenarios"),
        this.readEntries(database, "runs"),
      ]);
      const scenarios = partitionRecords(
        "scenarios",
        scenarioEntries,
        validateSavedScenarioRecord,
      );
      const runs = partitionRecords("runs", runEntries, validateSavedRunRecord);
      return {
        scenarios: scenarios.valid.sort(newestScenarioFirst),
        runs: runs.valid.sort(newestRunFirst),
        quarantined: [...scenarios.quarantined, ...runs.quarantined],
      };
    });
  }

  public async deleteQuarantined({
    store,
    key,
  }: Pick<QuarantinedRecord, "store" | "key">): Promise<void> {
    return this.deleteRecord(store, key);
  }

  public async listScenarios(): Promise<readonly SavedScenarioRecord[]> {
    return (await this.loadLibrary()).scenarios;
  }

  public async getScenario(id: string): Promise<SavedScenarioRecord | null> {
    return this.withDatabase(async (database) => {
      const transaction = database.transaction(
        PERSISTENCE_STORES.scenarios,
        "readonly",
      );
      const complete = transactionComplete(transaction);
      const value = await requestResult<unknown>(
        transaction.objectStore(PERSISTENCE_STORES.scenarios).get(id),
      );
      await complete;
      return value === undefined ? null : validateSavedScenarioRecord(value);
    });
  }

  public async saveScenario(
    config: ScenarioConfig,
  ): Promise<SavedScenarioRecord> {
    const record = buildSavedScenarioRecord(
      config,
      this.createId(),
      this.now(),
    );
    return this.withDatabase(async (database) => {
      const transaction = database.transaction(
        PERSISTENCE_STORES.scenarios,
        "readwrite",
      );
      const complete = transactionComplete(transaction);
      const store = transaction.objectStore(PERSISTENCE_STORES.scenarios);
      const count = await requestResult(store.count());
      if (count >= LOCAL_LIBRARY_LIMITS.scenarios) {
        transaction.abort();
        await complete.catch(() => undefined);
        throw new RepositoryError(
          "LIMIT_REACHED",
          `The local library can hold up to ${LOCAL_LIBRARY_LIMITS.scenarios} scenarios. Delete one before saving another.`,
        );
      }
      await requestResult(store.add(structuredClone(record)));
      await complete;
      return validateSavedScenarioRecord(record);
    });
  }

  public async renameScenario(
    id: string,
    name: string,
  ): Promise<SavedScenarioRecord> {
    return this.withDatabase(async (database) => {
      const transaction = database.transaction(
        PERSISTENCE_STORES.scenarios,
        "readwrite",
      );
      const complete = transactionComplete(transaction);
      const store = transaction.objectStore(PERSISTENCE_STORES.scenarios);
      const value = await requestResult<unknown>(store.get(id));
      if (value === undefined) {
        transaction.abort();
        await complete.catch(() => undefined);
        throw new RepositoryError("NOT_FOUND", "Saved scenario not found.");
      }
      const existing = validateSavedScenarioRecord(value);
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
      await requestResult(store.put(structuredClone(renamed)));
      await complete;
      return renamed;
    });
  }

  public async duplicateScenario(id: string): Promise<SavedScenarioRecord> {
    const existing = await this.getScenario(id);
    if (existing === null) {
      throw new RepositoryError("NOT_FOUND", "Saved scenario not found.");
    }
    return this.saveScenario(existing.config);
  }

  public async deleteScenario(id: string): Promise<void> {
    return this.deleteRecord("scenarios", id);
  }

  public async listRuns(): Promise<readonly SavedRunRecord[]> {
    return (await this.loadLibrary()).runs;
  }

  public async getRun(id: string): Promise<SavedRunRecord | null> {
    return this.withDatabase(async (database) => {
      const transaction = database.transaction(
        PERSISTENCE_STORES.runs,
        "readonly",
      );
      const complete = transactionComplete(transaction);
      const value = await requestResult<unknown>(
        transaction.objectStore(PERSISTENCE_STORES.runs).get(id),
      );
      await complete;
      return value === undefined ? null : validateSavedRunRecord(value);
    });
  }

  public async saveRun(input: SaveRunInput): Promise<SavedRunRecord> {
    const candidate = buildSavedRunRecord(input, this.createId(), this.now());
    return this.withDatabase(async (database) => {
      const transaction = database.transaction(
        PERSISTENCE_STORES.runs,
        "readwrite",
      );
      const complete = transactionComplete(transaction);
      const store = transaction.objectStore(PERSISTENCE_STORES.runs);
      const index = store.index("resultKey");
      const existing = await requestResult<unknown>(
        index.get(candidate.resultKey),
      );
      if (existing !== undefined) {
        await complete;
        return validateSavedRunRecord(existing);
      }
      const count = await requestResult(store.count());
      if (count >= LOCAL_LIBRARY_LIMITS.runs) {
        transaction.abort();
        await complete.catch(() => undefined);
        throw new RepositoryError(
          "LIMIT_REACHED",
          `The local library can hold up to ${LOCAL_LIBRARY_LIMITS.runs} runs. Delete old records before saving more.`,
        );
      }
      await requestResult(store.add(structuredClone(candidate)));
      await complete;
      return candidate;
    });
  }

  public async saveComparison(
    input: SaveComparisonInput,
  ): Promise<SavedComparisonPair> {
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
        config: {
          ...structuredClone(input.config),
          kitchenStrategy: "FIFO",
        },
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
        config: {
          ...structuredClone(input.config),
          kitchenStrategy: "SEPT_AGING",
        },
        engineRunId: input.septAgingSummary.runId,
        engineVersion: input.septAgingSummary.engineVersion,
        summary: input.septAgingSummary,
      },
      this.createId(),
      savedAt,
    );
    const candidatePair = validateSavedComparisonPair(fifo, septAging);

    return this.withDatabase(async (database) => {
      const transaction = database.transaction(
        PERSISTENCE_STORES.runs,
        "readwrite",
      );
      const complete = transactionComplete(transaction);
      const store = transaction.objectStore(PERSISTENCE_STORES.runs);
      const index = store.index("resultKey");
      const existingFifo = await requestResult<unknown>(
        index.get(fifo.resultKey),
      );
      const existingSept = await requestResult<unknown>(
        index.get(septAging.resultKey),
      );
      if (existingFifo !== undefined || existingSept !== undefined) {
        if (existingFifo === undefined || existingSept === undefined) {
          transaction.abort();
          await complete.catch(() => undefined);
          throw new RepositoryError(
            "CORRUPT_RECORD",
            "Only one side of this saved comparison exists.",
          );
        }
        await complete;
        const existingPair = validateSavedComparisonPair(
          validateSavedRunRecord(existingFifo),
          validateSavedRunRecord(existingSept),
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
        return {
          fifo: existingPair.fifo,
          septAging: existingPair.septAging,
        };
      }
      const count = await requestResult(store.count());
      if (count + 2 > LOCAL_LIBRARY_LIMITS.runs) {
        transaction.abort();
        await complete.catch(() => undefined);
        throw new RepositoryError(
          "LIMIT_REACHED",
          `Saving a comparison needs two run slots. The local library can hold up to ${LOCAL_LIBRARY_LIMITS.runs} runs.`,
        );
      }
      await requestResult(store.add(structuredClone(fifo)));
      await requestResult(store.add(structuredClone(septAging)));
      await complete;
      return candidatePair;
    });
  }

  public async deleteRun(id: string): Promise<void> {
    return this.deleteRecord("runs", id);
  }

  public close(): void {
    if (this.databasePromise !== null) {
      const databasePromise = this.databasePromise;
      this.databasePromise = null;
      void databasePromise
        .then((database) => database.close())
        .catch(() => undefined);
    }
  }

  private async readEntries(
    database: IDBDatabase,
    store: LibraryStore,
  ): Promise<{ key: IDBValidKey; value: unknown }[]> {
    const transaction = database.transaction(
      PERSISTENCE_STORES[store],
      "readonly",
    );
    const complete = transactionComplete(transaction);
    const objectStore = transaction.objectStore(PERSISTENCE_STORES[store]);
    const [keys, values] = await Promise.all([
      requestResult(objectStore.getAllKeys()),
      requestResult<unknown[]>(objectStore.getAll()),
    ]);
    await complete;
    return keys.map((key, index) => ({ key, value: values[index] }));
  }

  private async deleteRecord(
    store: LibraryStore,
    key: IDBValidKey,
  ): Promise<void> {
    return this.withDatabase(async (database) => {
      const transaction = database.transaction(
        PERSISTENCE_STORES[store],
        "readwrite",
      );
      const complete = transactionComplete(transaction);
      await requestResult(
        transaction.objectStore(PERSISTENCE_STORES[store]).delete(key),
      );
      await complete;
    });
  }

  private async withDatabase<T>(
    operation: (database: IDBDatabase) => Promise<T>,
  ): Promise<T> {
    try {
      return await operation(await this.getDatabase());
    } catch (error) {
      throw toRepositoryError(error);
    }
  }

  private getDatabase(): Promise<IDBDatabase> {
    if (this.indexedDb === undefined) {
      return Promise.reject(
        new RepositoryError(
          "UNAVAILABLE",
          "This browser does not provide IndexedDB local storage.",
        ),
      );
    }
    if (this.databasePromise !== null) {
      return this.databasePromise;
    }
    let settled = false;
    const openingPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = this.indexedDb?.open(
        this.databaseName,
        QUEUEFORGE_DATABASE_VERSION,
      );
      if (request === undefined) {
        reject(
          new RepositoryError(
            "UNAVAILABLE",
            "This browser does not provide IndexedDB local storage.",
          ),
        );
        return;
      }
      request.addEventListener("upgradeneeded", () => {
        const database = request.result;
        const transaction = request.transaction;
        if (!database.objectStoreNames.contains(PERSISTENCE_STORES.scenarios)) {
          const scenarios = database.createObjectStore(
            PERSISTENCE_STORES.scenarios,
            { keyPath: "id" },
          );
          scenarios.createIndex("updatedAt", "updatedAt");
        } else if (transaction !== null) {
          const scenarios = transaction.objectStore(
            PERSISTENCE_STORES.scenarios,
          );
          if (!scenarios.indexNames.contains("updatedAt")) {
            scenarios.createIndex("updatedAt", "updatedAt");
          }
        }
        if (!database.objectStoreNames.contains(PERSISTENCE_STORES.runs)) {
          const runs = database.createObjectStore(PERSISTENCE_STORES.runs, {
            keyPath: "id",
          });
          runs.createIndex("savedAt", "savedAt");
          runs.createIndex("resultKey", "resultKey", { unique: true });
          runs.createIndex("comparisonGroupId", "comparisonGroupId");
        } else if (transaction !== null) {
          const runs = transaction.objectStore(PERSISTENCE_STORES.runs);
          if (!runs.indexNames.contains("savedAt")) {
            runs.createIndex("savedAt", "savedAt");
          }
          if (!runs.indexNames.contains("resultKey")) {
            runs.createIndex("resultKey", "resultKey", { unique: true });
          }
          if (!runs.indexNames.contains("comparisonGroupId")) {
            runs.createIndex("comparisonGroupId", "comparisonGroupId");
          }
        }
      });
      request.addEventListener("success", () => {
        const database = request.result;
        if (settled) {
          database.close();
          return;
        }
        settled = true;
        database.addEventListener("versionchange", () => {
          database.close();
          if (this.databasePromise === trackedPromise) {
            this.databasePromise = null;
          }
        });
        resolve(database);
      });
      request.addEventListener("blocked", () => {
        settled = true;
        reject(
          new RepositoryError(
            "UNAVAILABLE",
            "QueueForge local storage is open in another tab with an older version.",
          ),
        );
      });
      request.addEventListener("error", () => {
        settled = true;
        reject(
          new RepositoryError(
            "UNAVAILABLE",
            "QueueForge could not open its browser-local database.",
            { cause: request.error },
          ),
        );
      });
    });
    const trackedPromise = openingPromise.catch((error: unknown) => {
      if (this.databasePromise === trackedPromise) {
        this.databasePromise = null;
      }
      throw error;
    });
    this.databasePromise = trackedPromise;
    return trackedPromise;
  }
}
