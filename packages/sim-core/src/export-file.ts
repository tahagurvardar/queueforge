import { digest } from "./digest.js";
import { ConfigurationError } from "./errors.js";
import {
  experimentMetrics,
  parseExperimentSpec,
  summariseExperiment,
  type ExperimentReport,
  type ExperimentSpec,
  type ReplicationResult,
} from "./experiment.js";
import { SERIAL_ENGINE_VERSION, type SerialScenario } from "./serial/types.js";
import { parseSerialScenario } from "./serial/validation.js";
import { unknownFieldErrors } from "./strict-input.js";

export const EXPORT_VERSION = 2;

/** The largest experiment stays below this. Check it before parsing. */
export const MAX_EXPORT_BYTES = 8 * 1_024 * 1_024;

export interface ScenarioFile {
  readonly kind: "queueforge-scenario";
  readonly exportVersion: typeof EXPORT_VERSION;
  readonly exportedAt: string;
  readonly scenario: SerialScenario;
}

export interface ExperimentResult {
  readonly replications: readonly ReplicationResult[];
  readonly report: ExperimentReport;
}

export interface ExperimentFile {
  readonly kind: "queueforge-experiment";
  readonly exportVersion: typeof EXPORT_VERSION;
  readonly exportedAt: string;
  readonly spec: ExperimentSpec;
  /** Null when the experiment has not been run. */
  readonly result: ExperimentResult | null;
}

export class ExportFileError extends Error {
  public constructor(
    public readonly code: "INVALID_FILE" | "UNSUPPORTED_VERSION",
    message: string,
  ) {
    super(message);
    this.name = "ExportFileError";
  }
}

const invalid = (message: string): ExportFileError =>
  new ExportFileError("INVALID_FILE", message);

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const isDigest = (value: unknown): value is string =>
  typeof value === "string" && /^qf-[0-9a-f]{16}$/.test(value);

const isMetricValue = (value: unknown): value is number | null =>
  value === null ||
  (typeof value === "number" &&
    Number.isFinite(value) &&
    Math.abs(value) <= Number.MAX_SAFE_INTEGER);

const REP_SHAPE = { index: true, seed: true, runs: true } as const;
const RUN_SHAPE = {
  variantId: true,
  workloadDigest: true,
  eventDigest: true,
  complete: true,
  metrics: true,
} as const;

function isValidReplication(
  entry: unknown,
  position: number,
  spec: ExperimentSpec,
  allowedMetrics: ReadonlySet<string>,
): boolean {
  if (
    !isRecord(entry) ||
    unknownFieldErrors(entry, REP_SHAPE).length > 0 ||
    entry.index !== position ||
    entry.seed !==
      digest({ experimentSeed: spec.seed, replication: position }) ||
    !Array.isArray(entry.runs) ||
    entry.runs.length !== spec.variants.length
  ) {
    return false;
  }
  return entry.runs.every((run, variantIndex) => {
    if (
      !isRecord(run) ||
      unknownFieldErrors(run, RUN_SHAPE).length > 0 ||
      run.variantId !== spec.variants[variantIndex]?.id ||
      !isDigest(run.workloadDigest) ||
      !isDigest(run.eventDigest) ||
      typeof run.complete !== "boolean" ||
      !isRecord(run.metrics)
    ) {
      return false;
    }
    return Object.entries(run.metrics).every(
      ([key, value]) => allowedMetrics.has(key) && isMetricValue(value),
    );
  });
}

/**
 * The report is computed again from the replications, so a file cannot carry a
 * report that its own data does not support. Whether the replications are
 * genuine can only be shown by running the experiment again.
 */
function parseResult(
  spec: ExperimentSpec,
  input: unknown,
): ExperimentResult | null {
  if (input === null) {
    return null;
  }
  const { replications, report } = (input ?? {}) as {
    replications?: unknown;
    report?: { engineVersion?: unknown } | null;
  };
  if (report?.engineVersion !== SERIAL_ENGINE_VERSION) {
    throw new ExportFileError(
      "UNSUPPORTED_VERSION",
      `Results must come from engine ${SERIAL_ENGINE_VERSION}.`,
    );
  }
  if (
    !Array.isArray(replications) ||
    replications.length !== spec.replications
  ) {
    throw invalid("The file does not contain every replication.");
  }
  let recomputed: ExperimentReport;
  try {
    const results = replications as ReplicationResult[];
    const allowedMetrics = new Set(experimentMetrics(spec).map(({ id }) => id));
    const isPlausible = replications.every((entry, position) =>
      isValidReplication(entry, position, spec, allowedMetrics),
    );
    if (!isPlausible) {
      throw new Error("Invalid replication payload");
    }
    recomputed = summariseExperiment(spec, results);
    if (digest(recomputed) !== digest(report)) {
      throw new Error("Mismatch");
    }
  } catch {
    throw invalid("The report does not match the replications in the file.");
  }
  return {
    replications: replications as ReplicationResult[],
    report: recomputed,
  };
}

/** Reads a file exported by version 2. Throws on anything else. */
export function parseExportFile(input: unknown):
  | { readonly kind: "queueforge-scenario"; readonly scenario: SerialScenario }
  | {
      readonly kind: "queueforge-experiment";
      readonly spec: ExperimentSpec;
      readonly result: ExperimentResult | null;
    } {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    throw invalid("This is not a QueueForge export file.");
  }
  const file = input as Readonly<Record<string, unknown>>;
  const isScenario = file.kind === "queueforge-scenario";
  if (!isScenario && file.kind !== "queueforge-experiment") {
    throw invalid("This is not a QueueForge scenario or experiment file.");
  }
  if (file.exportVersion !== EXPORT_VERSION) {
    throw new ExportFileError(
      "UNSUPPORTED_VERSION",
      `Only export version ${EXPORT_VERSION} can be imported.`,
    );
  }
  const errors = unknownFieldErrors(file, {
    kind: true,
    exportVersion: true,
    exportedAt: true,
    ...(isScenario ? { scenario: true } : { spec: true, result: true }),
  });
  if (typeof file.exportedAt !== "string") {
    errors.push("exportedAt is required.");
  }
  if (!isScenario && !Object.hasOwn(file, "result")) {
    errors.push("result is required.");
  }
  if (errors.length > 0) {
    throw new ConfigurationError(errors);
  }
  if (isScenario) {
    return {
      kind: "queueforge-scenario",
      scenario: parseSerialScenario(file.scenario),
    };
  }
  const spec = parseExperimentSpec(file.spec);
  return {
    kind: "queueforge-experiment",
    spec,
    result: parseResult(spec, file.result),
  };
}
