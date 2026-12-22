import type {
  ExperimentReport,
  ExperimentSpec,
  MetricComparison,
  MetricDefinition,
} from "@queueforge/sim-core";

import { formatDifference, formatPercent } from "@/lib/format";

export type Effect = "BETTER" | "WORSE" | "DIFFERENT" | "UNCLEAR" | "TOO_FEW";

export function effectOf(
  { better }: MetricDefinition,
  { verdict }: MetricComparison,
): Effect {
  if (verdict === "INCONCLUSIVE") {
    return "UNCLEAR";
  }
  if (verdict === "INSUFFICIENT") {
    return "TOO_FEW";
  }
  return better === null
    ? "DIFFERENT"
    : verdict === better
      ? "BETTER"
      : "WORSE";
}

export const EFFECT_NAMES: Readonly<Record<Effect, string>> = {
  BETTER: "Better",
  WORSE: "Worse",
  DIFFERENT: "Different",
  UNCLEAR: "No clear difference",
  TOO_FEW: "Too few runs",
};

/** One statement per comparison, as strong as the interval allows. */
export function describeComparison(
  metric: MetricDefinition,
  comparison: MetricComparison,
  names: { readonly baseline: string; readonly candidate: string },
): string {
  const { difference, verdict } = comparison;
  const subject = metric.name.toLowerCase().replace(/^p(\d)/, "P$1");
  const start = `With "${names.candidate}",`;
  if (difference.status === "INSUFFICIENT") {
    return `${start} only ${difference.observations} pairs of runs have a value for ${subject}. An interval needs at least ${difference.required}.`;
  }
  const { lower, upper, mean, confidence } = difference;
  if (lower === 0 && upper === 0) {
    return `${start} ${subject} was the same as with "${names.baseline}" in every run.`;
  }
  const like = Math.max(Math.abs(lower), Math.abs(upper));
  const signed = (value: number): string =>
    formatDifference(value, metric.unit, like);
  const size = (value: number): string =>
    signed(Math.abs(value)).replace("+", "");
  const share = formatPercent(confidence);
  if (verdict === "INCONCLUSIVE") {
    return `${start} there is no clear difference in ${subject} from "${names.baseline}". The ${share} interval runs from ${signed(lower)} to ${signed(upper)} and includes zero, so only more runs or a larger change could tell.`;
  }
  const [near, far] = mean > 0 ? [lower, upper] : [upper, lower];
  const direction = mean > 0 ? "higher" : "lower";
  return `${start} ${subject} is ${size(mean)} ${direction} on average than with "${names.baseline}". The ${share} interval runs from ${size(near)} to ${size(far)} ${direction}.`;
}

/** Puts a difference in proportion. A clear effect can still be tiny. */
export function relativeChange(
  metric: MetricDefinition,
  difference: number,
  baseline: number | null,
): string | null {
  if (metric.unit === "ratio" || baseline === null || baseline === 0) {
    return null;
  }
  const change = difference / baseline;
  return Math.abs(change) < 0.001
    ? "under 0.1%"
    : `${change > 0 ? "+" : ""}${formatPercent(change)}`;
}

/** What differs between a variant and the baseline, in words. */
export function describeChanges(
  baseline: ExperimentSpec["variants"][number]["scenario"],
  candidate: ExperimentSpec["variants"][number]["scenario"],
  ruleName: (
    discipline: (typeof baseline.stages)[number]["discipline"],
  ) => string,
): readonly string[] {
  const changes: string[] = [];
  if (baseline.arrival.ratePerHour !== candidate.arrival.ratePerHour) {
    changes.push(
      `arrivals ${baseline.arrival.ratePerHour} to ${candidate.arrival.ratePerHour} per hour`,
    );
  }
  candidate.stages.forEach((stage, index) => {
    const before = baseline.stages[index];
    if (before === undefined || before.id !== stage.id) {
      changes.push(`other stage ${stage.name}`);
      return;
    }
    if (before.capacity !== stage.capacity) {
      changes.push(
        `${stage.name.toLowerCase()} servers ${before.capacity} to ${stage.capacity}`,
      );
    }
    if (
      JSON.stringify(before.discipline) !== JSON.stringify(stage.discipline)
    ) {
      changes.push(
        `${stage.name.toLowerCase()} rule: ${ruleName(stage.discipline).toLowerCase()}`,
      );
    }
  });
  return changes;
}

/** The stage that works closest to its limit in a variant. */
export function busiestStage(
  spec: ExperimentSpec,
  report: ExperimentReport,
  variant: number,
): { readonly name: string; readonly utilisation: number } | null {
  let busiest: { name: string; utilisation: number } | null = null;
  for (const { id, name } of spec.variants[variant]?.scenario.stages ?? []) {
    const utilisation = report.variants[variant]?.estimates.find(
      ({ metricId }) => metricId === `${id}:utilisation`,
    )?.acrossRuns.mean;
    if (
      utilisation !== undefined &&
      utilisation !== null &&
      utilisation > (busiest?.utilisation ?? -1)
    ) {
      busiest = { name, utilisation };
    }
  }
  return busiest;
}
