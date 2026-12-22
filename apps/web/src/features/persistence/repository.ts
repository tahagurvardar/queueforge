import type { ScenarioConfig } from "@queueforge/sim-core";

import type {
  LibraryContents,
  QuarantinedRecord,
  SaveComparisonInput,
  SavedComparisonPair,
  SavedRunRecord,
  SavedScenarioRecord,
  SaveRunInput,
} from "./types";

export type RepositoryErrorCode =
  | "UNAVAILABLE"
  | "LIMIT_REACHED"
  | "QUOTA_EXCEEDED"
  | "TRANSACTION_FAILED"
  | "CORRUPT_RECORD"
  | "UNSUPPORTED_VERSION"
  | "NOT_FOUND";

export class RepositoryError extends Error {
  public constructor(
    public readonly code: RepositoryErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "RepositoryError";
  }
}

export interface QueueForgeRepository {
  close?(): void;

  /** Reads every record on its own, so one bad record cannot hide the rest. */
  loadLibrary(): Promise<LibraryContents>;
  deleteQuarantined(
    record: Pick<QuarantinedRecord, "store" | "key">,
  ): Promise<void>;

  listScenarios(): Promise<readonly SavedScenarioRecord[]>;
  getScenario(id: string): Promise<SavedScenarioRecord | null>;
  saveScenario(config: ScenarioConfig): Promise<SavedScenarioRecord>;
  renameScenario(id: string, name: string): Promise<SavedScenarioRecord>;
  duplicateScenario(id: string): Promise<SavedScenarioRecord>;
  deleteScenario(id: string): Promise<void>;

  listRuns(): Promise<readonly SavedRunRecord[]>;
  getRun(id: string): Promise<SavedRunRecord | null>;
  saveRun(input: SaveRunInput): Promise<SavedRunRecord>;
  saveComparison(input: SaveComparisonInput): Promise<SavedComparisonPair>;
  deleteRun(id: string): Promise<void>;
}

export interface RepositoryDependencies {
  readonly now?: () => string;
  readonly createId?: () => string;
}

export function defaultNow(): string {
  return new Date().toISOString();
}

export function defaultCreateId(): string {
  return crypto.randomUUID();
}

export function toRepositoryError(error: unknown): RepositoryError {
  if (error instanceof RepositoryError) {
    return error;
  }
  if (error instanceof DOMException && error.name === "QuotaExceededError") {
    return new RepositoryError(
      "QUOTA_EXCEEDED",
      "The browser does not have enough local storage for this record.",
      { cause: error },
    );
  }
  return new RepositoryError(
    "TRANSACTION_FAILED",
    "The local library operation could not be completed.",
    { cause: error },
  );
}
