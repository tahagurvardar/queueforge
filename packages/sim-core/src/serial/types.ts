import type { Distribution } from "../statistics.js";
import type { Range } from "../types.js";

export const SERIAL_ENGINE_VERSION = "2.0.0";
export const SERIAL_SCHEMA_VERSION = 2;

/** Every kind uses one random draw, which keeps paired workloads in step. */
export type ServiceTime =
  | { readonly kind: "UNIFORM"; readonly minMs: number; readonly maxMs: number }
  | {
      readonly kind: "ESTIMATE";
      readonly estimatedMs: number;
      /** Actual time varies uniformly by this share, from 0 to 1. */
      readonly variation: number;
    }
  | { readonly kind: "EXPONENTIAL"; readonly meanMs: number };

/**
 * No discipline interrupts work in progress. The ageing limit puts entries that
 * waited too long first, oldest first, so that no class can starve.
 */
export type QueueDiscipline =
  | { readonly type: "FIFO" }
  | { readonly type: "SEPT_AGING"; readonly maxWaitMs: number }
  | { readonly type: "PRIORITY_AGING"; readonly maxWaitMs: number };

export interface EntityClass {
  readonly id: string;
  readonly name: string;
  readonly probability: number;
  /** Lower is served first by PRIORITY_AGING. */
  readonly priority: number;
}

export interface SerialStage {
  readonly id: string;
  readonly name: string;
  readonly capacity: number;
  readonly discipline: QueueDiscipline;
  /** Service time by class ID. */
  readonly service: Readonly<Record<string, ServiceTime>>;
}

export interface SerialScenario {
  readonly schemaVersion: 2;
  readonly name: string;
  /** Plural noun for what flows through the stages, such as "orders". */
  readonly entities: string;
  readonly seed: string | number;
  readonly arrival: {
    readonly ratePerHour: number;
    readonly horizonMs: number;
    readonly maxEntities: number;
  };
  readonly classes: readonly EntityClass[];
  /** How long entities wait for the first stage; null means indefinitely. */
  readonly patienceMs: Range | null;
  readonly stages: readonly SerialStage[];
  readonly safety: {
    readonly maxEvents: number;
    readonly maxSimulatedTimeMs: number;
  };
}

export interface SerialWorkloadEntity {
  readonly arrivalAt: number;
  readonly classIndex: number;
  readonly patienceMs: number | null;
  /** Actual service time by stage. */
  readonly serviceMs: readonly number[];
}

export interface SerialWorkload {
  readonly schemaVersion: 2;
  readonly entities: readonly SerialWorkloadEntity[];
  readonly digest: string;
}

export type SerialEntityState =
  "SCHEDULED" | "QUEUED" | "IN_SERVICE" | "COMPLETED" | "ABANDONED";

export interface SerialEntity {
  readonly id: string;
  readonly classIndex: number;
  readonly state: SerialEntityState;
  readonly stage: number;
  readonly arrivedAt: number | null;
  readonly finishedAt: number | null;
  readonly queuedAt: readonly number[];
  readonly startedAt: readonly number[];
  readonly servedAt: readonly number[];
}

export type SerialEventType =
  | "QUEUED"
  | "STARTED"
  | "SERVED"
  | "COMPLETED"
  | "ABANDONED"
  | "RUN_COMPLETED"
  | "RUN_STOPPED";

export interface SerialEvent {
  readonly sequence: number;
  readonly at: number;
  readonly type: SerialEventType;
  readonly entity: number | null;
  readonly stage: number | null;
  readonly server: number | null;
  /** Queue length of the stage after the event, when the event changed it. */
  readonly queueLength: number | null;
  /** Wait, service or lead time that ended with the event. */
  readonly durationMs: number | null;
}

export type SerialStatus = "RUNNING" | "COMPLETED" | "STOPPED" | "FAILED";
export type SerialStopReason =
  "COMPLETED" | "MANUAL_STOP" | "EVENT_LIMIT" | "TIME_LIMIT" | "FAILED";

export interface SerialStageSnapshot {
  readonly queue: readonly number[];
  /** Entity in each server, or null when the server is idle. */
  readonly servers: readonly (number | null)[];
}

export interface SerialSnapshot {
  readonly status: SerialStatus;
  readonly at: number;
  readonly processedEvents: number;
  readonly latestSequence: number;
  readonly arrived: number;
  readonly completed: number;
  readonly abandoned: number;
  readonly total: number;
  readonly stages: readonly SerialStageSnapshot[];
}

export interface SerialStageMetrics {
  readonly stageId: string;
  readonly served: number;
  readonly utilisation: number;
  readonly averageQueue: number;
  readonly maximumQueue: number;
  readonly nonEmptyRatio: number;
  /** Waits that ended in service. Unfinished waits are counted as censored. */
  readonly wait: Distribution;
  readonly waitByClass: Readonly<Record<string, Distribution>>;
  readonly service: Distribution;
}

export interface SerialMetrics {
  readonly arrived: number;
  readonly completed: number;
  readonly abandoned: number;
  readonly inSystem: number;
  readonly abandonmentRate: number;
  readonly throughputPerHour: number;
  readonly averageInSystem: number;
  /** Arrival to completion. Entities still inside are counted as censored. */
  readonly leadTime: Distribution;
  readonly stages: readonly SerialStageMetrics[];
  /** Stage with the most accumulated waiting. A heuristic, not a diagnosis. */
  readonly bottleneckStageId: string | null;
}

export interface SerialResult {
  readonly engineVersion: string;
  readonly scenarioDigest: string;
  readonly workloadDigest: string;
  readonly runId: string;
  readonly status: SerialStatus;
  readonly stopReason: SerialStopReason | null;
  readonly simulatedMs: number;
  readonly processedEvents: number;
  readonly emittedEvents: number;
  /** Digest of every event, also when events were not recorded. */
  readonly eventDigest: string;
  readonly metrics: SerialMetrics;
}
