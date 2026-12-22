import {
  isUnreadable,
  readRecord,
  type ExperimentRecord,
  type RecordTypes,
  type RunRecord,
  type ScenarioRecord,
  type StoreName,
  type UnreadableRecord,
} from "./records";

/**
 * Version 2 has its own database. Raising the version of the version 1
 * database would lock version 1 out of its data after a rollback.
 */
const DATABASE_NAME = "queueforge-studio";
const DATABASE_VERSION = 1;
const STORES: readonly StoreName[] = ["scenarios", "runs", "experiments"];

export const RECORD_LIMITS: Readonly<Record<StoreName, number>> = {
  scenarios: 100,
  runs: 200,
  experiments: 60,
};

export interface Records {
  readonly scenarios: readonly ScenarioRecord[];
  readonly runs: readonly RunRecord[];
  readonly experiments: readonly ExperimentRecord[];
  readonly unreadable: readonly UnreadableRecord[];
}

export class StorageError extends Error {}

function settle<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Unknown"));
  });
}

function finished(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () =>
      reject(
        transaction.error?.name === "QuotaExceededError"
          ? new StorageError(
              "This browser has no storage space left. Delete older records first.",
            )
          : (transaction.error ?? new Error("The change was not saved.")),
      );
  });
}

export class RecordDatabase {
  private connection: Promise<IDBDatabase> | null = null;

  public async load(): Promise<Records> {
    const database = await this.open();
    const transaction = database.transaction([...STORES], "readonly");
    const unreadable: UnreadableRecord[] = [];
    const read = async <Name extends StoreName>(
      name: Name,
    ): Promise<RecordTypes[Name][]> => {
      const store = transaction.objectStore(name);
      const [keys, values] = await Promise.all([
        settle(store.getAllKeys()),
        settle(store.getAll() as IDBRequest<unknown[]>),
      ]);
      return values
        .map((value, index) => readRecord(name, String(keys[index]), value))
        .filter((record): record is RecordTypes[Name] => {
          if (isUnreadable(record)) {
            unreadable.push(record);
            return false;
          }
          return true;
        })
        .sort((left, right) => right.savedAt.localeCompare(left.savedAt));
    };
    const [scenarios, runs, experiments] = await Promise.all([
      read("scenarios"),
      read("runs"),
      read("experiments"),
    ]);
    return { scenarios, runs, experiments, unreadable };
  }

  public async put<Name extends StoreName>(
    name: Name,
    record: RecordTypes[Name],
  ): Promise<void> {
    const database = await this.open();
    const transaction = database.transaction(name, "readwrite");
    const done = finished(transaction);
    const store = transaction.objectStore(name);
    const [stored, count] = await Promise.all([
      settle(store.getKey(record.id)),
      settle(store.count()),
    ]);
    if (stored === undefined && count >= RECORD_LIMITS[name]) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new StorageError(
        `This browser already holds ${RECORD_LIMITS[name]} ${name}. Delete one first.`,
      );
    }
    store.put(record);
    await done;
  }

  public async remove(name: StoreName, id: string): Promise<void> {
    const database = await this.open();
    const transaction = database.transaction(name, "readwrite");
    const done = finished(transaction);
    transaction.objectStore(name).delete(id);
    await done;
  }

  public close(): void {
    void this.connection?.then((database) => database.close()).catch(() => {});
    this.connection = null;
  }

  private open(): Promise<IDBDatabase> {
    this.connection ??= this.connect().catch((error: unknown) => {
      this.connection = null;
      throw error;
    });
    return this.connection;
  }

  private async connect(): Promise<IDBDatabase> {
    if (typeof indexedDB === "undefined") {
      throw new StorageError(
        "This browser does not offer IndexedDB here, so nothing can be saved.",
      );
    }
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      for (const name of STORES) {
        request.result.createObjectStore(name, { keyPath: "id" });
      }
    };
    const database = await settle(request).catch((error: unknown) => {
      throw new StorageError(
        error instanceof DOMException && error.name === "VersionError"
          ? "Saved records come from a newer QueueForge version. They were not changed."
          : "Saved records could not be opened. Private browsing can cause this.",
      );
    });
    // Let another tab upgrade or delete the database.
    database.onversionchange = () => this.close();
    return database;
  }
}
