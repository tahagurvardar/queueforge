import type { ScenarioConfig, SimulationSummary } from "@queueforge/sim-core";

import type { RUN_RECORD_VERSION, SCENARIO_RECORD_VERSION } from "./constants";

export interface SavedScenarioRecord {
  readonly recordVersion: typeof SCENARIO_RECORD_VERSION;
  readonly id: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly configDigest: string;
  readonly config: ScenarioConfig;
}

export type SavedRunSource =
  | {
      readonly type: "PRESET";
      readonly presetId: string;
    }
  | {
      readonly type: "CUSTOM";
    }
  | {
      readonly type: "SAVED_SCENARIO";
      readonly scenarioId: string;
    }
  | {
      readonly type: "COMPARISON";
      readonly comparisonGroupId: string;
    };

export interface SavedRunRecord {
  readonly recordVersion: typeof RUN_RECORD_VERSION;
  readonly id: string;
  readonly savedAt: string;
  readonly resultKey: string;
  readonly source: SavedRunSource;
  readonly comparisonGroupId: string | null;
  readonly comparisonScenarioDigest: string | null;
  readonly configDigest: string;
  readonly config: ScenarioConfig;
  readonly engineRunId: string;
  readonly engineVersion: string;
  readonly summary: SimulationSummary;
}

export interface SaveRunInput {
  readonly source: SavedRunSource;
  readonly config: ScenarioConfig;
  readonly engineRunId: string;
  readonly engineVersion: string;
  readonly summary: SimulationSummary;
  readonly comparisonGroupId?: string | null;
  readonly comparisonScenarioDigest?: string | null;
}

export interface SaveComparisonInput {
  readonly comparisonGroupId: string;
  readonly config: ScenarioConfig;
  readonly fifoSummary: SimulationSummary;
  readonly septAgingSummary: SimulationSummary;
}

export interface SavedComparisonPair {
  readonly fifo: SavedRunRecord;
  readonly septAging: SavedRunRecord;
}

export type LibraryStore = "scenarios" | "runs";

/** A stored record that this version cannot read. It is never changed. */
export interface QuarantinedRecord {
  readonly store: LibraryStore;
  readonly key: IDBValidKey;
  readonly reason: "CORRUPT_RECORD" | "UNSUPPORTED_VERSION";
  readonly message: string;
  readonly raw: unknown;
}

export interface LibraryContents {
  readonly scenarios: readonly SavedScenarioRecord[];
  readonly runs: readonly SavedRunRecord[];
  readonly quarantined: readonly QuarantinedRecord[];
}

export type PersistenceAvailability = "checking" | "available" | "unavailable";
