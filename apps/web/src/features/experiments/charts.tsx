"use client";

import type {
  MetricDefinition,
  MetricEstimate,
  MetricComparison,
} from "@queueforge/sim-core";
import type { ReactNode } from "react";

import { formatDifference, formatMetric, formatPercent } from "@/lib/format";

import styles from "./charts.module.css";

const MOST_TICKS = 6;

/** The smallest round step of 1, 2 or 5 that gives at most six marks. */
export function niceTicks(minimum: number, maximum: number): readonly number[] {
  const span = maximum - minimum;
  if (!(span > 0)) {
    return [minimum];
  }
  const raw = span / MOST_TICKS;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step =
    ([1, 2, 5].find((factor) => factor * power >= raw) ?? 10) * power;
  const ticks: number[] = [];
  for (
    let tick = Math.ceil(minimum / step - 1e-9) * step;
    tick <= maximum + step * 1e-9;
    tick += step
  ) {
    ticks.push(Math.abs(tick) < step * 1e-9 ? 0 : tick);
  }
  return ticks;
}

/** Times read best at steps that suit their unit, such as 5 min. */
function ticksFor(
  minimum: number,
  maximum: number,
  unit: MetricDefinition["unit"],
): readonly number[] {
  if (unit !== "ms") {
    return niceTicks(minimum, maximum);
  }
  const size = Math.max(Math.abs(minimum), Math.abs(maximum));
  const scale =
    size >= 7_200_000
      ? 3_600_000
      : size >= 120_000
        ? 60_000
        : size >= 1_000
          ? 1_000
          : 1;
  return niceTicks(minimum / scale, maximum / scale).map(
    (tick) => tick * scale,
  );
}

interface Scale {
  readonly ticks: readonly number[];
  /** Largest value shown. All labels use its unit. */
  readonly size: number;
  /** Position in percent. */
  readonly at: (value: number) => number;
}

function scaleFor(
  values: readonly number[],
  unit: MetricDefinition["unit"],
): Scale {
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  const pad = (maximum - minimum) * 0.04 || Math.abs(maximum) * 0.1 || 1;
  const low = minimum - pad;
  const span = maximum + pad - low;
  return {
    size: Math.max(Math.abs(minimum), Math.abs(maximum)),
    ticks: ticksFor(low, maximum + pad, unit),
    at: (value) => (100 * (value - low)) / span,
  };
}

function Grid({
  scale,
  zero = false,
}: {
  readonly scale: Scale;
  readonly zero?: boolean;
}): ReactNode {
  return (
    <>
      {scale.ticks.map((tick) => (
        <line
          className={styles.grid}
          key={tick}
          x1={`${scale.at(tick)}%`}
          x2={`${scale.at(tick)}%`}
          y1="0"
          y2="100%"
        />
      ))}
      {zero ? (
        <line
          className={styles.zero}
          x1={`${scale.at(0)}%`}
          x2={`${scale.at(0)}%`}
          y1="0"
          y2="100%"
        />
      ) : null}
    </>
  );
}

function Axis({
  scale,
  format,
}: {
  readonly scale: Scale;
  readonly format: (value: number) => string;
}): ReactNode {
  return (
    <div aria-hidden="true" className={styles.axis}>
      {scale.ticks.map((tick) => (
        <span
          data-crowded={scale.ticks.length > 4 || undefined}
          key={tick}
          style={{ left: `${scale.at(tick)}%` }}
        >
          {format(tick)}
        </span>
      ))}
    </div>
  );
}

export interface DifferenceRow {
  readonly id: string;
  readonly name: string;
  readonly comparison: MetricComparison;
}

/** Difference of each variant from the baseline, with its interval. */
export function DifferenceChart({
  metric,
  rows,
}: {
  readonly metric: MetricDefinition;
  readonly rows: readonly DifferenceRow[];
}): ReactNode {
  const intervals = rows.flatMap(({ comparison: { difference } }) =>
    difference.status === "OK" ? [difference.lower, difference.upper] : [],
  );
  if (intervals.length === 0) {
    return (
      <p className={styles.key}>
        There are too few runs with this metric for an interval.
      </p>
    );
  }
  const scale = scaleFor([0, ...intervals], metric.unit);
  const confidence = rows.find(
    ({ comparison }) => comparison.difference.status === "OK",
  )?.comparison.difference;
  return (
    <figure style={{ margin: 0 }}>
      <div className={styles.chart}>
        {rows.map(({ id, name, comparison: { difference } }) => (
          <div className={styles.row} key={id}>
            <span className={styles.name}>{name}</span>
            <div aria-hidden="true" className={styles.plot}>
              <svg>
                <Grid scale={scale} zero />
                {difference.status === "OK" ? (
                  <line
                    className={`${styles.interval} ${
                      difference.lower <= 0 && difference.upper >= 0
                        ? styles.muted
                        : ""
                    }`}
                    x1={`${scale.at(difference.lower)}%`}
                    x2={`${scale.at(difference.upper)}%`}
                    y1="50%"
                    y2="50%"
                  />
                ) : null}
              </svg>
              {difference.status === "OK" ? (
                <span
                  className={styles.point}
                  style={{ left: `${scale.at(difference.mean)}%` }}
                  title={`${name}: ${formatDifference(difference.mean, metric.unit, scale.size)}`}
                />
              ) : null}
            </div>
            <span className={styles.reading}>
              {difference.status === "OK" ? (
                <>
                  {formatDifference(difference.mean, metric.unit, scale.size)}
                  <small>
                    {formatDifference(
                      difference.lower,
                      metric.unit,
                      scale.size,
                    )}{" "}
                    to{" "}
                    {formatDifference(
                      difference.upper,
                      metric.unit,
                      scale.size,
                    )}
                  </small>
                </>
              ) : (
                <small>too few runs</small>
              )}
            </span>
          </div>
        ))}
        <Axis
          format={(tick) => formatDifference(tick, metric.unit, scale.size)}
          scale={scale}
        />
      </div>
      <figcaption className={styles.key}>
        The point is the average difference within the same replication. The bar
        is its{" "}
        {confidence?.status === "OK"
          ? formatPercent(confidence.confidence)
          : ""}{" "}
        confidence interval, and it is grey when it reaches zero, the white
        line.
      </figcaption>
    </figure>
  );
}

export interface SpreadRow {
  readonly id: string;
  readonly name: string;
  /** Value of each replication; null when it had none. */
  readonly values: readonly (number | null)[];
  readonly estimate: MetricEstimate;
}

/** Every replication as one dot, so that no average hides the spread. */
export function SpreadChart({
  metric,
  rows,
}: {
  readonly metric: MetricDefinition;
  readonly rows: readonly SpreadRow[];
}): ReactNode {
  const all = rows.flatMap(({ values }) =>
    values.filter((value) => value !== null),
  );
  if (all.length === 0) {
    return (
      <p className={styles.key}>
        No run had enough observations for this metric.
      </p>
    );
  }
  const scale = scaleFor(all, metric.unit);
  return (
    <figure style={{ margin: 0 }}>
      <div className={styles.chart}>
        {rows.map(({ id, name, values, estimate }) => (
          <div className={styles.row} key={id}>
            <span className={styles.name}>{name}</span>
            <div aria-hidden="true" className={styles.plot}>
              <svg>
                <Grid scale={scale} />
              </svg>
              {estimate.mean.status === "OK" ? (
                <span
                  className={styles.band}
                  style={{
                    left: `${scale.at(estimate.mean.lower)}%`,
                    width: `${scale.at(estimate.mean.upper) - scale.at(estimate.mean.lower)}%`,
                  }}
                />
              ) : null}
              {values.map((value, index) =>
                value === null ? null : (
                  <span
                    className={styles.dot}
                    key={index}
                    style={{
                      left: `${scale.at(value)}%`,
                      // Spread over the row, so equal values stay visible.
                      top: `${20 + ((index * 37) % 60)}%`,
                    }}
                    title={`Replication ${index + 1}: ${formatMetric(value, metric.unit)}`}
                  />
                ),
              )}
              {estimate.acrossRuns.mean === null ? null : (
                <span
                  className={styles.mean}
                  style={{ left: `${scale.at(estimate.acrossRuns.mean)}%` }}
                />
              )}
            </div>
            <span className={styles.reading}>
              {formatMetric(estimate.acrossRuns.mean, metric.unit)}
              <small>average of {estimate.acrossRuns.observations} runs</small>
            </span>
          </div>
        ))}
        <Axis
          format={(tick) => formatMetric(tick, metric.unit, scale.size)}
          scale={scale}
        />
      </div>
      <figcaption className={styles.key}>
        One dot is one replication; its height has no meaning. The line is the
        average and the band its confidence interval. Single runs fall well
        outside the band, because it describes the average only.
      </figcaption>
    </figure>
  );
}
