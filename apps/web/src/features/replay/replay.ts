import {
  digest,
  ENGINE_VERSION,
  SCENARIO_SCHEMA_VERSION,
  type SimulationSnapshot,
  type SimulationSummary,
} from "@queueforge/sim-core";

import type { SavedRunRecord } from "../persistence/types";

export type ReplayVerificationStatus =
  "VERIFIED" | "MISMATCH" | "INCOMPATIBLE" | "NOT_COMPLETED";

export interface ReplayDifference {
  readonly field: string;
  readonly expected: string | number | boolean | null;
  readonly actual: string | number | boolean | null;
}

function compareCanonicalValue(
  differences: ReplayDifference[],
  field: string,
  expected: unknown,
  actual: unknown,
): void {
  if (
    expected !== null &&
    actual !== null &&
    typeof expected === "object" &&
    typeof actual === "object" &&
    !Array.isArray(expected) &&
    !Array.isArray(actual)
  ) {
    const expectedRecord = expected as Record<string, unknown>;
    const actualRecord = actual as Record<string, unknown>;
    const keys = [
      ...new Set([
        ...Object.keys(expectedRecord),
        ...Object.keys(actualRecord),
      ]),
    ].sort();
    for (const key of keys) {
      compareCanonicalValue(
        differences,
        `${field}.${key}`,
        expectedRecord[key],
        actualRecord[key],
      );
    }
    return;
  }
  if (
    expected !== actual &&
    (expected === null ||
      ["string", "number", "boolean"].includes(typeof expected)) &&
    (actual === null || ["string", "number", "boolean"].includes(typeof actual))
  ) {
    differences.push({
      field,
      expected: expected as string | number | boolean | null,
      actual: actual as string | number | boolean | null,
    });
  }
}

export interface ReplayVerification {
  readonly status: ReplayVerificationStatus;
  readonly message: string;
  readonly differences: readonly ReplayDifference[];
}

export function assessReplayEligibility(
  record: SavedRunRecord,
  currentEngineVersion = ENGINE_VERSION,
): ReplayVerification {
  if (
    !record.summary.isComplete ||
    record.summary.status !== "COMPLETED" ||
    record.summary.terminationReason !== "COMPLETED"
  ) {
    return {
      status: "NOT_COMPLETED",
      message: "Only naturally completed runs can be replayed.",
      differences: [],
    };
  }
  if (
    record.engineVersion !== currentEngineVersion ||
    record.summary.engineVersion !== currentEngineVersion ||
    record.config.schemaVersion !== SCENARIO_SCHEMA_VERSION
  ) {
    return {
      status: "INCOMPATIBLE",
      message:
        "This run uses a different engine or scenario schema version and cannot be verified by the current app.",
      differences: [],
    };
  }
  return {
    status: "VERIFIED",
    message: "This saved run is compatible with deterministic replay.",
    differences: [],
  };
}

function compareScalar(
  differences: ReplayDifference[],
  field: string,
  expected: string | number | boolean | null,
  actual: string | number | boolean | null,
): void {
  if (expected !== actual) {
    differences.push({ field, expected, actual });
  }
}

/**
 * Version 1.0.0 ran both halves of a comparison under the submitted scenario,
 * but saved each half with its own strategy. One half therefore holds a run ID
 * that its saved configuration does not lead to.
 */
function hasSubmittedScenarioRunId(record: SavedRunRecord): boolean {
  const { config, summary } = record;
  return (
    record.source.type === "COMPARISON" &&
    record.engineRunId ===
      digest({
        engineVersion: record.engineVersion,
        config: {
          ...config,
          kitchenStrategy:
            config.kitchenStrategy === "FIFO" ? "SEPT_AGING" : "FIFO",
        },
        workloadDigest: summary.workloadDigest,
        strategy: summary.strategy,
      })
  );
}

/** The final-state digest covers the run ID, so it is rebuilt with the saved one. */
function finalStateDigestAs(
  runId: string,
  snapshot: SimulationSnapshot,
): string {
  const { status, simulatedAt, queues, customers, orders, resources } =
    snapshot;
  return digest({
    runId,
    status,
    simulatedAt,
    queues,
    customers,
    orders,
    resources,
  });
}

export function verifyReplay(
  record: SavedRunRecord,
  actual: SimulationSummary,
  currentEngineVersion = ENGINE_VERSION,
  finalSnapshot: SimulationSnapshot | null = null,
): ReplayVerification {
  const eligibility = assessReplayEligibility(record, currentEngineVersion);
  if (eligibility.status !== "VERIFIED") {
    return eligibility;
  }
  if (
    actual.engineVersion !== currentEngineVersion ||
    actual.strategy !== record.config.kitchenStrategy
  ) {
    const differences: ReplayDifference[] = [];
    compareScalar(
      differences,
      "engineVersion",
      record.engineVersion,
      actual.engineVersion,
    );
    compareScalar(
      differences,
      "strategy",
      record.config.kitchenStrategy,
      actual.strategy,
    );
    return {
      status: "INCOMPATIBLE",
      message:
        "The replay result came from an incompatible engine or strategy.",
      differences,
    };
  }
  if (
    !actual.isComplete ||
    actual.status !== "COMPLETED" ||
    actual.terminationReason !== "COMPLETED"
  ) {
    return {
      status: "NOT_COMPLETED",
      message: "The replay did not reach natural completion.",
      differences: [],
    };
  }

  const expected = record.summary;
  const differences: ReplayDifference[] = [];
  compareScalar(
    differences,
    "workloadDigest",
    expected.workloadDigest,
    actual.workloadDigest,
  );
  compareScalar(
    differences,
    "operationalEventDigest",
    expected.operationalEventDigest,
    actual.operationalEventDigest,
  );
  compareScalar(
    differences,
    "finalStateDigest",
    expected.finalStateDigest,
    finalSnapshot !== null && hasSubmittedScenarioRunId(record)
      ? finalStateDigestAs(record.engineRunId, finalSnapshot)
      : actual.finalStateDigest,
  );
  compareScalar(
    differences,
    "processedScheduledEvents",
    expected.processedScheduledEvents,
    actual.processedScheduledEvents,
  );
  compareScalar(
    differences,
    "simulatedDurationMs",
    expected.simulatedDurationMs,
    actual.simulatedDurationMs,
  );
  compareScalar(
    differences,
    "terminationReason",
    expected.terminationReason,
    actual.terminationReason,
  );
  compareCanonicalValue(
    differences,
    "metrics",
    expected.metrics,
    actual.metrics,
  );

  return differences.length === 0
    ? {
        status: "VERIFIED",
        message:
          "Replay verified: workload, operational events, final state, and all authoritative metrics match.",
        differences: [],
      }
    : {
        status: "MISMATCH",
        message:
          "Replay completed, but one or more authoritative results differ.",
        differences,
      };
}
