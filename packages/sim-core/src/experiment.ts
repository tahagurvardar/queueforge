import { digest } from "./digest.js";
import { ConfigurationError, InvariantError } from "./errors.js";
import { SerialSimulation } from "./serial/engine.js";
import {
  SERIAL_ENGINE_VERSION,
  type SerialResult,
  type SerialScenario,
  type SerialStageMetrics,
} from "./serial/types.js";
import { parseSerialScenario } from "./serial/validation.js";
import {
  describeSample,
  meanConfidenceInterval,
  pairedDifferenceInterval,
  type Distribution,
  type IntervalResult,
} from "./statistics.js";
import { seedErrors, unknownFieldErrors } from "./strict-input.js";

export const EXPERIMENT_SCHEMA_VERSION = 1;

/** Below this, a t interval depends too much on the runs being normal. */
export const MINIMUM_REPLICATIONS = 5;

export const EXPERIMENT_LIMITS = Object.freeze({
  maxVariants: 6,
  maxReplications: 500,
});

export interface ExperimentVariant {
  readonly id: string;
  readonly name: string;
  /** Its own seed is ignored: the experiment seeds every replication. */
  readonly scenario: SerialScenario;
}

export interface ExperimentSpec {
  readonly schemaVersion: 1;
  readonly name: string;
  readonly seed: string | number;
  readonly replications: number;
  readonly confidence: number;
  /** The first variant is the baseline. */
  readonly variants: readonly ExperimentVariant[];
}

export interface VariantRun {
  readonly variantId: string;
  readonly workloadDigest: string;
  readonly eventDigest: string;
  readonly complete: boolean;
  /** Null when the run gave too few observations for the metric. */
  readonly metrics: Readonly<Record<string, number | null>>;
}

export interface ReplicationResult {
  readonly index: number;
  readonly seed: string;
  readonly runs: readonly VariantRun[];
}

export interface MetricDefinition {
  readonly id: string;
  readonly name: string;
  readonly unit: "ms" | "ratio" | "count" | "per-hour";
  readonly better: "LOWER" | "HIGHER" | null;
}

export interface MetricEstimate {
  readonly metricId: string;
  /** Replications without a value. The estimate only covers the others. */
  readonly missing: number;
  readonly acrossRuns: Distribution;
  readonly mean: IntervalResult;
}

export type ComparisonVerdict =
  "HIGHER" | "LOWER" | "INCONCLUSIVE" | "INSUFFICIENT";

export interface MetricComparison {
  readonly metricId: string;
  readonly missing: number;
  /** Candidate minus baseline, from the same replications. */
  readonly difference: IntervalResult;
  readonly verdict: ComparisonVerdict;
}

export interface VariantReport {
  readonly variantId: string;
  readonly incompleteRuns: number;
  readonly estimates: readonly MetricEstimate[];
}

export interface VariantComparison {
  readonly variantId: string;
  /** True when every replication gave both variants identical demand. */
  readonly sharedWorkload: boolean;
  readonly metrics: readonly MetricComparison[];
}

export interface ExperimentReport {
  readonly schemaVersion: 1;
  readonly engineVersion: string;
  readonly specDigest: string;
  readonly requestedReplications: number;
  readonly completedReplications: number;
  readonly confidence: number;
  /** Bonferroni-adjusted level when several variants meet one baseline. */
  readonly comparisonConfidence: number;
  readonly metrics: readonly MetricDefinition[];
  readonly variants: readonly VariantReport[];
  readonly comparisons: readonly VariantComparison[];
  /** Digest of all replication results, for reproducing the experiment. */
  readonly resultDigest: string;
}

export function parseExperimentSpec(input: unknown): ExperimentSpec {
  const errors = unknownFieldErrors(input, {
    schemaVersion: true,
    name: true,
    seed: true,
    replications: true,
    confidence: true,
    variants: true,
  });
  const spec = (input ?? {}) as Partial<ExperimentSpec>;
  if (spec.schemaVersion !== EXPERIMENT_SCHEMA_VERSION) {
    errors.push(`schemaVersion must be ${EXPERIMENT_SCHEMA_VERSION}.`);
  }
  const isText = (value: unknown, maximum: number): boolean =>
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= maximum;
  if (!isText(spec.name, 100)) {
    errors.push("name must contain between 1 and 100 characters.");
  }
  errors.push(...seedErrors(spec.seed));
  const { maxReplications, maxVariants } = EXPERIMENT_LIMITS;
  const replications = spec.replications;
  if (
    typeof replications !== "number" ||
    !Number.isInteger(replications) ||
    replications < 1 ||
    replications > maxReplications
  ) {
    errors.push(
      `replications must be an integer between 1 and ${maxReplications}.`,
    );
  }
  if (
    typeof spec.confidence !== "number" ||
    !(spec.confidence >= 0.8 && spec.confidence <= 0.999)
  ) {
    errors.push("confidence must be between 0.8 and 0.999.");
  }
  const variants: ExperimentVariant[] = [];
  if (
    !Array.isArray(spec.variants) ||
    spec.variants.length < 1 ||
    spec.variants.length > maxVariants
  ) {
    errors.push(`variants must have between 1 and ${maxVariants} entries.`);
  } else {
    spec.variants.forEach((entry: unknown, index) => {
      const path = `variants[${index}]`;
      const variant = (entry ?? {}) as Partial<ExperimentVariant>;
      errors.push(
        ...unknownFieldErrors(
          entry,
          { id: true, name: true, scenario: true },
          `${path}.`,
        ),
      );
      if (
        typeof variant.id !== "string" ||
        !/^[a-z][a-z0-9-]{0,31}$/.test(variant.id)
      ) {
        errors.push(`${path}.id must be a short lower-case identifier.`);
      }
      if (!isText(variant.name, 100)) {
        errors.push(`${path}.name must contain between 1 and 100 characters.`);
      }
      try {
        variants.push({
          id: String(variant.id),
          name: String(variant.name),
          scenario: parseSerialScenario(variant.scenario),
        });
      } catch (error) {
        if (!(error instanceof ConfigurationError)) {
          throw error;
        }
        errors.push(
          ...error.details.map((detail) => `${path}.scenario: ${detail}`),
        );
      }
    });
    if (new Set(variants.map(({ id }) => id)).size !== variants.length) {
      errors.push("variant IDs must be unique.");
    }
  }
  if (errors.length > 0) {
    throw new ConfigurationError(errors);
  }
  return Object.freeze({
    ...(structuredClone(input) as ExperimentSpec),
    variants: Object.freeze(variants),
  });
}

const RUN_METRICS: readonly (MetricDefinition & {
  readonly read: (result: SerialResult) => number | null;
})[] = [
  {
    id: "lead-time-mean",
    name: "Mean lead time",
    unit: "ms",
    better: "LOWER",
    read: ({ metrics }) => metrics.leadTime.mean,
  },
  {
    id: "lead-time-median",
    name: "Median lead time",
    unit: "ms",
    better: "LOWER",
    read: ({ metrics }) => metrics.leadTime.median,
  },
  {
    id: "lead-time-p95",
    name: "P95 lead time",
    unit: "ms",
    better: "LOWER",
    read: ({ metrics }) => metrics.leadTime.p95,
  },
  {
    id: "lead-time-p99",
    name: "P99 lead time",
    unit: "ms",
    better: "LOWER",
    read: ({ metrics }) => metrics.leadTime.p99,
  },
  {
    id: "throughput",
    name: "Throughput",
    unit: "per-hour",
    better: "HIGHER",
    read: ({ metrics }) => metrics.throughputPerHour,
  },
  {
    id: "abandonment-rate",
    name: "Abandonment rate",
    unit: "ratio",
    better: "LOWER",
    read: ({ metrics }) => metrics.abandonmentRate,
  },
  {
    id: "average-in-system",
    name: "Average in system",
    unit: "count",
    better: "LOWER",
    read: ({ metrics }) => metrics.averageInSystem,
  },
];

const STAGE_METRICS = [
  { id: "wait-mean", name: "mean wait", unit: "ms", better: "LOWER" },
  { id: "wait-p95", name: "P95 wait", unit: "ms", better: "LOWER" },
  { id: "wait-longest", name: "longest wait", unit: "ms", better: "LOWER" },
  // A rule that favours a type widens the gap on purpose: no better direction.
  { id: "wait-gap", name: "wait gap between types", unit: "ms", better: null },
  {
    id: "average-queue",
    name: "average queue",
    unit: "count",
    better: "LOWER",
  },
  { id: "utilisation", name: "utilisation", unit: "ratio", better: null },
] as const;

function stageIds(spec: ExperimentSpec): Map<string, string> {
  return new Map(
    spec.variants.flatMap(({ scenario }) =>
      scenario.stages.map(({ id, name }) => [id, name] as const),
    ),
  );
}

export function experimentMetrics(
  spec: ExperimentSpec,
): readonly MetricDefinition[] {
  return [
    ...RUN_METRICS.map(({ id, name, unit, better }) => ({
      id,
      name,
      unit,
      better,
    })),
    ...[...stageIds(spec)].flatMap(([stageId, stageName]) =>
      STAGE_METRICS.map(({ id, name, unit, better }) => ({
        id: `${stageId}:${id}`,
        name: `${stageName} ${name}`,
        unit,
        better,
      })),
    ),
  ];
}

/** Between the types with the longest and the shortest mean wait. */
function waitGap({ waitByClass }: SerialStageMetrics): number | null {
  const means = Object.values(waitByClass)
    .map(({ mean }) => mean)
    .filter((mean) => mean !== null);
  return means.length < 2 ? null : Math.max(...means) - Math.min(...means);
}

function readMetrics(result: SerialResult): Record<string, number | null> {
  return Object.fromEntries([
    ...RUN_METRICS.map(({ id, read }) => [id, read(result)] as const),
    ...result.metrics.stages.flatMap((stage) => {
      const { stageId, wait, averageQueue, utilisation } = stage;
      return [
        [`${stageId}:wait-mean`, wait.mean] as const,
        [`${stageId}:wait-p95`, wait.p95] as const,
        [`${stageId}:wait-longest`, wait.maximum] as const,
        [`${stageId}:wait-gap`, waitGap(stage)] as const,
        [`${stageId}:average-queue`, averageQueue] as const,
        [`${stageId}:utilisation`, utilisation] as const,
      ];
    }),
  ]);
}

/**
 * Runs one replication of every variant. The result depends only on the spec
 * and the index, so replications can run in any order and on any worker.
 */
export function runReplication(
  spec: ExperimentSpec,
  index: number,
): ReplicationResult {
  if (!Number.isInteger(index) || index < 0 || index >= spec.replications) {
    throw new RangeError(`Replication ${index} is outside the experiment.`);
  }
  const seed = digest({ experimentSeed: spec.seed, replication: index });
  return {
    index,
    seed,
    runs: spec.variants.map(({ id, scenario }) => {
      const result = new SerialSimulation({ ...scenario, seed }).run();
      return {
        variantId: id,
        workloadDigest: result.workloadDigest,
        eventDigest: result.eventDigest,
        complete: result.status === "COMPLETED",
        metrics: readMetrics(result),
      };
    }),
  };
}

function verdict(difference: IntervalResult): ComparisonVerdict {
  if (difference.status === "INSUFFICIENT") {
    return "INSUFFICIENT";
  }
  return difference.lower > 0
    ? "HIGHER"
    : difference.upper < 0
      ? "LOWER"
      : "INCONCLUSIVE";
}

/** Order of the results does not matter. Missing replications are allowed. */
export function summariseExperiment(
  spec: ExperimentSpec,
  results: readonly ReplicationResult[],
): ExperimentReport {
  const ordered = [...results].sort((left, right) => left.index - right.index);
  if (new Set(ordered.map(({ index }) => index)).size !== ordered.length) {
    throw new InvariantError("A replication was counted twice.");
  }
  const metrics = experimentMetrics(spec);
  const runsOf = (variantIndex: number): readonly VariantRun[] =>
    ordered.map(({ runs }) => {
      const run = runs[variantIndex];
      if (run?.variantId !== spec.variants[variantIndex]?.id) {
        throw new InvariantError(
          "A replication does not match the experiment.",
        );
      }
      return run as VariantRun;
    });
  const runs = spec.variants.map((_, index) => runsOf(index));
  const baseline = runs[0] as readonly VariantRun[];
  const candidates = spec.variants.length - 1;
  const comparisonConfidence =
    1 - (1 - spec.confidence) / Math.max(1, candidates);

  return {
    schemaVersion: 1,
    engineVersion: SERIAL_ENGINE_VERSION,
    specDigest: digest(spec),
    requestedReplications: spec.replications,
    completedReplications: ordered.length,
    confidence: spec.confidence,
    comparisonConfidence,
    metrics,
    variants: spec.variants.map(({ id }, index) => {
      const own = runs[index] as readonly VariantRun[];
      return {
        variantId: id,
        incompleteRuns: own.filter(({ complete }) => !complete).length,
        estimates: metrics.map(({ id: metricId }) => {
          const values = own
            .map((run) => run.metrics[metricId] ?? null)
            .filter((value) => value !== null);
          return {
            metricId,
            missing: own.length - values.length,
            acrossRuns: describeSample(values),
            mean: meanConfidenceInterval(
              values,
              spec.confidence,
              MINIMUM_REPLICATIONS,
            ),
          };
        }),
      };
    }),
    comparisons: spec.variants.slice(1).map(({ id }, offset) => {
      const own = runs[offset + 1] as readonly VariantRun[];
      return {
        variantId: id,
        sharedWorkload: own.every(
          ({ workloadDigest }, index) =>
            workloadDigest === baseline[index]?.workloadDigest,
        ),
        metrics: metrics.map(({ id: metricId }) => {
          const pairs = own.flatMap((run, index) => {
            const before = baseline[index]?.metrics[metricId] ?? null;
            const after = run.metrics[metricId] ?? null;
            return before === null || after === null
              ? []
              : [[before, after] as const];
          });
          const difference = pairedDifferenceInterval(
            pairs.map(([before]) => before),
            pairs.map(([, after]) => after),
            comparisonConfidence,
            MINIMUM_REPLICATIONS,
          );
          return {
            metricId,
            missing: own.length - pairs.length,
            difference,
            verdict: verdict(difference),
          };
        }),
      };
    }),
    resultDigest: digest(ordered),
  };
}

export interface ExperimentRun {
  readonly status: "COMPLETED" | "CANCELLED";
  readonly results: readonly ReplicationResult[];
  /** After cancellation this covers only the finished replications. */
  readonly report: ExperimentReport;
}

/** Runs in one thread and gives control back between replications. */
export async function runExperiment(
  input: ExperimentSpec,
  options: {
    readonly signal?: { readonly aborted: boolean };
    readonly onProgress?: (completed: number, total: number) => void;
    readonly yieldControl?: () => Promise<void>;
  } = {},
): Promise<ExperimentRun> {
  const spec = parseExperimentSpec(input);
  const results: ReplicationResult[] = [];
  while (
    results.length < spec.replications &&
    options.signal?.aborted !== true
  ) {
    results.push(runReplication(spec, results.length));
    options.onProgress?.(results.length, spec.replications);
    await options.yieldControl?.();
  }
  return {
    status: results.length === spec.replications ? "COMPLETED" : "CANCELLED",
    results,
    report: summariseExperiment(spec, results),
  };
}
