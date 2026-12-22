import type { MetricDefinition } from "@queueforge/sim-core";

const LOCALE = "en-US";
const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

export const MISSING = "n/a";

export function formatNumber(value: number, digits = 1): string {
  return value.toLocaleString(LOCALE, { maximumFractionDigits: digits });
}

/**
 * Picks the unit that keeps the number short: 250 ms, 4.2 min, 3 h 20 min.
 * Pass the largest value of a group as `like` to give all of it one unit.
 */
export function formatDuration(ms: number, like = ms): string {
  const size = Math.abs(like);
  if (size < SECOND) {
    return `${formatNumber(ms, 0)} ms`;
  }
  if (size < 2 * MINUTE) {
    return `${formatNumber(ms / SECOND)} s`;
  }
  const minutes = Math.round(Math.abs(ms) / MINUTE);
  if (size < 2 * HOUR || minutes < 60) {
    return `${formatNumber(ms / MINUTE)} min`;
  }
  const rest = minutes % 60;
  return `${ms < 0 ? "-" : ""}${Math.floor(minutes / 60)} h${rest === 0 ? "" : ` ${rest} min`}`;
}

/** Clock reading with a constant width: 02:14:09, or 14.250 s for short runs. */
export function formatClock(ms: number, durationMs: number): string {
  if (durationMs < 5 * MINUTE) {
    return `${(ms / SECOND).toFixed(durationMs < MINUTE ? 3 : 2)} s`;
  }
  const seconds = Math.floor(ms / SECOND);
  return [seconds / 3_600, (seconds / 60) % 60, seconds % 60]
    .map((part) => String(Math.floor(part)).padStart(2, "0"))
    .join(":");
}

export function formatPercent(ratio: number, digits = 1): string {
  return `${formatNumber(ratio * 100, digits)}%`;
}

export function formatMetric(
  value: number | null,
  unit: MetricDefinition["unit"],
  like = value ?? 0,
): string {
  if (value === null) {
    return MISSING;
  }
  switch (unit) {
    case "ms":
      return formatDuration(value, like);
    case "ratio":
      return formatPercent(value);
    case "per-hour":
      return `${formatNumber(value, value < 100 ? 1 : 0)} per hour`;
    case "count":
      return Math.abs(value) < 0.1
        ? value.toLocaleString(LOCALE, { maximumSignificantDigits: 2 })
        : formatNumber(value, 2);
  }
}

/** Differences always carry a sign. Shares differ by percentage points. */
export function formatDifference(
  value: number,
  unit: MetricDefinition["unit"],
  like = value,
): string {
  const text =
    unit === "ratio"
      ? `${formatNumber(value * 100)} points`
      : formatMetric(value, unit, like);
  return value > 0 ? `+${text}` : text;
}

export function formatDate(value: string): string {
  return new Date(value).toLocaleString(LOCALE, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function plural(count: number, noun: string, many = `${noun}s`): string {
  return `${count.toLocaleString(LOCALE)} ${count === 1 ? noun : many}`;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong.";
}
