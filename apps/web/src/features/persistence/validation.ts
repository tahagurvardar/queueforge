import {
  digest,
  validateScenario,
  type Complexity,
  type ResourceType,
  type ScenarioConfig,
  type SimulationMetrics,
  type SimulationStatus,
  type SimulationSummary,
  type TerminationReason,
} from "@queueforge/sim-core";

import {
  MAX_PERSISTED_RECORD_BYTES,
  RUN_RECORD_VERSION,
  SCENARIO_RECORD_VERSION,
} from "./constants";
import { RepositoryError } from "./repository";
import type {
  LibraryStore,
  QuarantinedRecord,
  SavedComparisonPair,
  SavedRunRecord,
  SavedRunSource,
  SavedScenarioRecord,
  SaveRunInput,
} from "./types";

const DIGEST_PATTERN = /^qf-[0-9a-f]{16}$/;
const STATUSES: readonly SimulationStatus[] = [
  "READY",
  "RUNNING",
  "PAUSED",
  "COMPLETED",
  "STOPPED",
  "FAILED",
];
const TERMINATIONS: readonly (TerminationReason | null)[] = [
  null,
  "COMPLETED",
  "MANUAL_STOP",
  "EVENT_LIMIT",
  "TIME_LIMIT",
  "FAILED",
];
const COMPLEXITIES: readonly Complexity[] = ["SIMPLE", "STANDARD", "COMPLEX"];
const RESOURCE_TYPES: readonly ResourceType[] = [
  "ORDER_STATION",
  "KITCHEN_WORKER",
  "PICKUP_STATION",
];

function assertRecordSize(input: unknown, recordName: string): void {
  try {
    const serialised = JSON.stringify(input);
    if (
      serialised === undefined ||
      new TextEncoder().encode(serialised).byteLength >
        MAX_PERSISTED_RECORD_BYTES
    ) {
      throw new Error("Record size limit exceeded.");
    }
  } catch (error) {
    throw new RepositoryError(
      "CORRUPT_RECORD",
      `The saved ${recordName} exceeds the supported local record size.`,
      { cause: error },
    );
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isString(value: unknown, maximum = 256): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= maximum
  );
}

function isIdentifier(value: unknown): value is string {
  return isString(value, 128);
}

function isDigest(value: unknown): value is string {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isTimestamp(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 64 &&
    Number.isFinite(Date.parse(value))
  );
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return isNonNegativeNumber(value) && Number.isInteger(value);
}

function isRatio(value: unknown): value is number {
  return isNonNegativeNumber(value) && value <= 1;
}

function isWaitMetric(value: unknown): boolean {
  return (
    isRecord(value) &&
    isNonNegativeNumber(value.meanMs) &&
    isNonNegativeNumber(value.maximumMs) &&
    isNonNegativeNumber(value.p95Ms) &&
    isNonNegativeInteger(value.observations)
  );
}

function isQueueMetric(value: unknown): boolean {
  return (
    isRecord(value) &&
    isNonNegativeNumber(value.averageLength) &&
    isNonNegativeInteger(value.maximumLength) &&
    isRatio(value.nonEmptyRatio)
  );
}

function validateMetrics(value: unknown): value is SimulationMetrics {
  if (
    !isRecord(value) ||
    !isNonNegativeInteger(value.completedCustomers) ||
    !isNonNegativeInteger(value.abandonedCustomers) ||
    !isNonNegativeInteger(value.arrivedCustomers) ||
    !isRatio(value.abandonmentRate) ||
    !isNonNegativeNumber(value.throughputPerHour) ||
    !isWaitMetric(value.orderWait) ||
    !isWaitMetric(value.kitchenWait) ||
    !isWaitMetric(value.pickupWait) ||
    !isWaitMetric(value.preparationDuration) ||
    !isWaitMetric(value.leadTime) ||
    !isRecord(value.kitchenWaitByComplexity) ||
    !isNonNegativeInteger(value.ordersOverAgeingThreshold) ||
    !isRecord(value.queue) ||
    !isQueueMetric(value.queue.ordering) ||
    !isQueueMetric(value.queue.kitchen) ||
    !isQueueMetric(value.queue.pickup) ||
    !isRecord(value.utilisation) ||
    !(
      value.bottleneckCandidate === null ||
      RESOURCE_TYPES.includes(value.bottleneckCandidate as ResourceType)
    )
  ) {
    return false;
  }

  const kitchenWaitByComplexity = value.kitchenWaitByComplexity;
  const utilisation = value.utilisation;
  return (
    COMPLEXITIES.every((key) => isWaitMetric(kitchenWaitByComplexity[key])) &&
    RESOURCE_TYPES.every((key) => isRatio(utilisation[key])) &&
    value.completedCustomers + value.abandonedCustomers <=
      value.arrivedCustomers
  );
}

export function validateSimulationSummary(input: unknown): SimulationSummary {
  if (
    !isRecord(input) ||
    !isIdentifier(input.runId) ||
    !isString(input.engineVersion, 64) ||
    !STATUSES.includes(input.status as SimulationStatus) ||
    !TERMINATIONS.includes(
      input.terminationReason as TerminationReason | null,
    ) ||
    typeof input.isComplete !== "boolean" ||
    !isNonNegativeNumber(input.simulatedDurationMs) ||
    !["FIFO", "SEPT_AGING"].includes(String(input.strategy)) ||
    !isDigest(input.workloadDigest) ||
    !isDigest(input.eventDigest) ||
    !isDigest(input.operationalEventDigest) ||
    !isDigest(input.finalStateDigest) ||
    !isNonNegativeInteger(input.processedScheduledEvents) ||
    !isNonNegativeInteger(input.emittedEventCount) ||
    !validateMetrics(input.metrics)
  ) {
    throw new RepositoryError(
      "CORRUPT_RECORD",
      "A saved run contains an invalid simulation summary.",
    );
  }
  if (
    input.isComplete !==
      (input.status === "COMPLETED" &&
        input.terminationReason === "COMPLETED") ||
    (input.status === "FAILED" && input.terminationReason !== "FAILED") ||
    (input.terminationReason === "FAILED" && input.status !== "FAILED")
  ) {
    throw new RepositoryError(
      "CORRUPT_RECORD",
      "A saved run has inconsistent completion fields.",
    );
  }
  return deepFreeze(structuredClone(input)) as unknown as SimulationSummary;
}

function validateSource(input: unknown): SavedRunSource {
  if (!isRecord(input) || typeof input.type !== "string") {
    throw new RepositoryError("CORRUPT_RECORD", "The run source is invalid.");
  }
  switch (input.type) {
    case "PRESET":
      if (isIdentifier(input.presetId)) {
        return { type: "PRESET", presetId: input.presetId };
      }
      break;
    case "CUSTOM":
      return { type: "CUSTOM" };
    case "SAVED_SCENARIO":
      if (isIdentifier(input.scenarioId)) {
        return { type: "SAVED_SCENARIO", scenarioId: input.scenarioId };
      }
      break;
    case "COMPARISON":
      if (isIdentifier(input.comparisonGroupId)) {
        return {
          type: "COMPARISON",
          comparisonGroupId: input.comparisonGroupId,
        };
      }
      break;
  }
  throw new RepositoryError("CORRUPT_RECORD", "The run source is invalid.");
}

function readVersion(
  value: unknown,
  expected: number,
  recordName: string,
): void {
  if (typeof value === "number" && value > expected) {
    throw new RepositoryError(
      "UNSUPPORTED_VERSION",
      `This ${recordName} was created by a newer QueueForge version.`,
    );
  }
  if (value !== expected) {
    throw new RepositoryError(
      "CORRUPT_RECORD",
      `The ${recordName} version is invalid.`,
    );
  }
}

export function validateSavedScenarioRecord(
  input: unknown,
): SavedScenarioRecord {
  if (!isRecord(input)) {
    throw new RepositoryError(
      "CORRUPT_RECORD",
      "The saved scenario record is invalid.",
    );
  }
  assertRecordSize(input, "scenario");
  readVersion(input.recordVersion, SCENARIO_RECORD_VERSION, "scenario");
  if (
    !isIdentifier(input.id) ||
    !isTimestamp(input.createdAt) ||
    !isTimestamp(input.updatedAt) ||
    Date.parse(input.updatedAt) < Date.parse(input.createdAt) ||
    !isDigest(input.configDigest)
  ) {
    throw new RepositoryError(
      "CORRUPT_RECORD",
      "The saved scenario metadata is invalid.",
    );
  }
  const config = validateConfig(input.config);
  if (digest(config) !== input.configDigest) {
    throw new RepositoryError(
      "CORRUPT_RECORD",
      "The saved scenario digest does not match its configuration.",
    );
  }
  return deepFreeze({
    recordVersion: SCENARIO_RECORD_VERSION,
    id: input.id,
    createdAt: input.createdAt,
    updatedAt: input.updatedAt,
    configDigest: input.configDigest,
    config,
  });
}

export function validateSavedRunRecord(input: unknown): SavedRunRecord {
  if (!isRecord(input)) {
    throw new RepositoryError(
      "CORRUPT_RECORD",
      "The saved run record is invalid.",
    );
  }
  assertRecordSize(input, "run");
  readVersion(input.recordVersion, RUN_RECORD_VERSION, "run");
  if (
    !isIdentifier(input.id) ||
    !isTimestamp(input.savedAt) ||
    !isDigest(input.resultKey) ||
    !isDigest(input.configDigest) ||
    !isIdentifier(input.engineRunId) ||
    !isString(input.engineVersion, 64) ||
    !(
      input.comparisonGroupId === null || isIdentifier(input.comparisonGroupId)
    ) ||
    !(
      input.comparisonScenarioDigest === null ||
      isDigest(input.comparisonScenarioDigest)
    )
  ) {
    throw new RepositoryError(
      "CORRUPT_RECORD",
      "The saved run metadata is invalid.",
    );
  }
  const source = validateSource(input.source);
  const config = validateConfig(input.config);
  const summary = validateSimulationSummary(input.summary);
  if (
    !(
      (summary.status === "COMPLETED" &&
        summary.isComplete &&
        summary.terminationReason === "COMPLETED") ||
      (summary.status === "STOPPED" &&
        !summary.isComplete &&
        ["MANUAL_STOP", "EVENT_LIMIT", "TIME_LIMIT"].includes(
          String(summary.terminationReason),
        ))
    ) ||
    digest(config) !== input.configDigest ||
    summary.strategy !== config.kitchenStrategy ||
    summary.runId !== input.engineRunId ||
    summary.engineVersion !== input.engineVersion ||
    (source.type === "COMPARISON" &&
      (source.comparisonGroupId !== input.comparisonGroupId ||
        input.comparisonGroupId === null ||
        input.comparisonScenarioDigest === null ||
        input.comparisonScenarioDigest !==
          createComparisonScenarioDigest(config))) ||
    (source.type !== "COMPARISON" &&
      (input.comparisonGroupId !== null ||
        input.comparisonScenarioDigest !== null))
  ) {
    throw new RepositoryError(
      "CORRUPT_RECORD",
      "The saved run does not match its configuration or source.",
    );
  }
  const expectedResultKey = createResultKey({
    source,
    comparisonGroupId: input.comparisonGroupId,
    comparisonScenarioDigest: input.comparisonScenarioDigest,
    config,
    engineRunId: input.engineRunId,
    engineVersion: input.engineVersion,
    summary,
  });
  if (input.resultKey !== expectedResultKey) {
    throw new RepositoryError(
      "CORRUPT_RECORD",
      "The saved run result key does not match its authoritative summary.",
    );
  }
  return deepFreeze({
    recordVersion: RUN_RECORD_VERSION,
    id: input.id,
    savedAt: input.savedAt,
    resultKey: input.resultKey,
    source,
    comparisonGroupId: input.comparisonGroupId,
    comparisonScenarioDigest: input.comparisonScenarioDigest,
    configDigest: input.configDigest,
    config,
    engineRunId: input.engineRunId,
    engineVersion: input.engineVersion,
    summary,
  });
}

export function partitionRecords<T>(
  store: LibraryStore,
  entries: readonly { readonly key: IDBValidKey; readonly value: unknown }[],
  validate: (value: unknown) => T,
): {
  readonly valid: T[];
  readonly quarantined: QuarantinedRecord[];
} {
  const valid: T[] = [];
  const quarantined: QuarantinedRecord[] = [];
  for (const { key, value } of entries) {
    try {
      valid.push(validate(value));
    } catch (error) {
      quarantined.push({
        store,
        key,
        reason:
          error instanceof RepositoryError &&
          error.code === "UNSUPPORTED_VERSION"
            ? "UNSUPPORTED_VERSION"
            : "CORRUPT_RECORD",
        message:
          error instanceof RepositoryError
            ? error.message
            : "The saved record could not be read.",
        raw: value,
      });
    }
  }
  return { valid, quarantined };
}

export function validateConfig(input: unknown): ScenarioConfig {
  try {
    return validateScenario(structuredClone(input), "public");
  } catch (error) {
    throw new RepositoryError(
      "CORRUPT_RECORD",
      "The saved scenario configuration is invalid.",
      { cause: error },
    );
  }
}

export function createResultKey(input: SaveRunInput): string {
  return digest({
    comparisonGroupId:
      input.source.type === "COMPARISON"
        ? input.source.comparisonGroupId
        : null,
    engineRunId: input.engineRunId,
    engineVersion: input.engineVersion,
    status: input.summary.status,
    terminationReason: input.summary.terminationReason,
    simulatedDurationMs: input.summary.simulatedDurationMs,
    processedScheduledEvents: input.summary.processedScheduledEvents,
    operationalEventDigest: input.summary.operationalEventDigest,
    finalStateDigest: input.summary.finalStateDigest,
  });
}

export function buildSavedRunRecord(
  input: SaveRunInput,
  id: string,
  savedAt: string,
): SavedRunRecord {
  const config = validateConfig(input.config);
  const summary = validateSimulationSummary(input.summary);
  if (
    !["COMPLETED", "STOPPED"].includes(summary.status) ||
    summary.terminationReason === "FAILED"
  ) {
    throw new RepositoryError(
      "CORRUPT_RECORD",
      "Only successful complete or partial terminal summaries can be saved.",
    );
  }
  return validateSavedRunRecord({
    recordVersion: RUN_RECORD_VERSION,
    id,
    savedAt,
    resultKey: createResultKey({ ...input, config, summary }),
    source: input.source,
    comparisonGroupId: input.comparisonGroupId ?? null,
    comparisonScenarioDigest: input.comparisonScenarioDigest ?? null,
    configDigest: digest(config),
    config,
    engineRunId: input.engineRunId,
    engineVersion: input.engineVersion,
    summary,
  });
}

export function createComparisonScenarioDigest(config: ScenarioConfig): string {
  return digest({
    ...structuredClone(config),
    kitchenStrategy: undefined,
  });
}

export function validateSavedComparisonPair(
  fifoInput: SavedRunRecord,
  septAgingInput: SavedRunRecord,
): SavedComparisonPair {
  const fifo = validateSavedRunRecord(fifoInput);
  const septAging = validateSavedRunRecord(septAgingInput);
  if (
    fifo.source.type !== "COMPARISON" ||
    septAging.source.type !== "COMPARISON" ||
    fifo.summary.strategy !== "FIFO" ||
    septAging.summary.strategy !== "SEPT_AGING" ||
    fifo.comparisonGroupId !== septAging.comparisonGroupId ||
    fifo.comparisonScenarioDigest !== septAging.comparisonScenarioDigest ||
    fifo.summary.workloadDigest !== septAging.summary.workloadDigest ||
    fifo.engineVersion !== septAging.engineVersion ||
    fifo.savedAt !== septAging.savedAt ||
    !fifo.summary.isComplete ||
    !septAging.summary.isComplete
  ) {
    throw new RepositoryError(
      "CORRUPT_RECORD",
      "A saved comparison must contain one complete FIFO/SEPT pair for the same scenario, workload, engine, and save operation.",
    );
  }
  return deepFreeze({ fifo, septAging });
}

export function buildSavedScenarioRecord(
  configInput: ScenarioConfig,
  id: string,
  createdAt: string,
): SavedScenarioRecord {
  const config = validateConfig(configInput);
  return validateSavedScenarioRecord({
    recordVersion: SCENARIO_RECORD_VERSION,
    id,
    createdAt,
    updatedAt: createdAt,
    configDigest: digest(config),
    config,
  });
}

export function deepFreeze<T>(value: T): Readonly<T> {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
  }
  return value;
}
