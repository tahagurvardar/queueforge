"use client";

import type { MetricDefinition } from "@queueforge/sim-core";
import { useState, type ReactNode } from "react";

import {
  Facts,
  numberCell,
  Section,
  SelectField,
  State,
  Table,
  type Tone,
} from "@/components/kit";
import type { ExperimentData } from "@/features/records/files";
import { describeDiscipline, describeScenario } from "@/features/studio/labels";
import {
  formatDifference,
  formatMetric,
  formatPercent,
  plural,
} from "@/lib/format";

import { DifferenceChart, SpreadChart } from "./charts";
import {
  busiestStage,
  describeChanges,
  describeComparison,
  effectOf,
  relativeChange,
  EFFECT_NAMES,
  type Effect,
} from "./conclusions";
import styles from "./report.module.css";

const EFFECT_TONES: Readonly<Record<Effect, Tone>> = {
  BETTER: "good",
  WORSE: "bad",
  DIFFERENT: "neutral",
  UNCLEAR: "neutral",
  TOO_FEW: "neutral",
};

export function EffectState({
  effect,
}: {
  readonly effect: Effect;
}): ReactNode {
  return <State tone={EFFECT_TONES[effect]}>{EFFECT_NAMES[effect]}</State>;
}

function Difference({
  metric,
  value,
  baseline,
}: {
  readonly metric: MetricDefinition;
  readonly value: number;
  readonly baseline: number | null;
}): ReactNode {
  const relative = value === 0 ? null : relativeChange(metric, value, baseline);
  return (
    <span className={styles.difference}>
      {/* The unit of the baseline, unless the difference is too small for it. */}
      {formatDifference(
        value,
        metric.unit,
        metric.unit === "ms" && Math.abs(value) >= 60_000
          ? (baseline ?? value)
          : value,
      )}
      {relative === null ? null : <small>{relative}</small>}
    </span>
  );
}

function MetricSelect({
  metrics,
  value,
  onChange,
}: {
  readonly metrics: readonly MetricDefinition[];
  readonly value: string;
  readonly onChange: (id: string) => void;
}): ReactNode {
  return (
    <div className={styles.metric}>
      <SelectField
        label="Metric"
        onChange={(event) => onChange(event.target.value)}
        value={value}
      >
        {metrics.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </SelectField>
    </div>
  );
}

/** The complete result of an experiment, wherever it was computed. */
export function ReportView({
  data: { spec, replications, report },
  source,
}: {
  readonly data: ExperimentData;
  readonly source: string;
}): ReactNode {
  const [metricId, setMetricId] = useState("lead-time-mean");
  const metric = (report.metrics.find(({ id }) => id === metricId) ??
    report.metrics[0]) as MetricDefinition;
  const nameOf = (id: string): string =>
    spec.variants.find((variant) => variant.id === id)?.name ?? id;
  const baseline = spec.variants[0] as ExperimentData["spec"]["variants"][0];
  const comparisons = report.comparisons.flatMap(({ variantId, metrics }) => {
    const comparison = metrics.find((entry) => entry.metricId === metric.id);
    return comparison === undefined
      ? []
      : [{ id: variantId, name: nameOf(variantId), comparison }];
  });
  const spreads = report.variants.flatMap(({ variantId, estimates }, index) => {
    const estimate = estimates.find((entry) => entry.metricId === metric.id);
    return estimate === undefined
      ? []
      : [
          {
            id: variantId,
            name: nameOf(variantId),
            estimate,
            values: replications.map(
              ({ runs }) => runs[index]?.metrics[metric.id] ?? null,
            ),
          },
        ];
  });
  const unfinished = report.variants.reduce(
    (sum, { incompleteRuns }) => sum + incompleteRuns,
    0,
  );
  const unpaired = report.comparisons.some(
    ({ sharedWorkload }) => !sharedWorkload,
  );
  const isPartial = report.completedReplications < report.requestedReplications;

  return (
    <>
      <Section
        actions={
          <MetricSelect
            metrics={report.metrics}
            onChange={setMetricId}
            value={metric.id}
          />
        }
        title="What the runs show"
      >
        {comparisons.length === 0 ? (
          <p>
            This experiment has one variant, so there is nothing to compare. Its
            spread across runs is below.
          </p>
        ) : (
          <ul className={styles.findings}>
            {comparisons.map(({ id, name, comparison }) => (
              <li key={id}>
                <span>
                  <EffectState effect={effectOf(metric, comparison)} />
                </span>
                {describeComparison(metric, comparison, {
                  baseline: baseline.name,
                  candidate: name,
                })}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {comparisons.length === 0 ? null : (
        <Section title={`${metric.name}: difference from ${baseline.name}`}>
          <DifferenceChart metric={metric} rows={comparisons} />
        </Section>
      )}

      <Section title={`${metric.name}: every run`}>
        <SpreadChart metric={metric} rows={spreads} />
        <Table label={`${metric.name} across runs`}>
          <thead>
            <tr>
              <th scope="col">Variant</th>
              {[
                "Runs",
                "Mean",
                "Median",
                "P95",
                "P99",
                "Lowest",
                "Highest",
              ].map((name) => (
                <th className={numberCell} key={name} scope="col">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {spreads.map(({ id, name, estimate: { acrossRuns, missing } }) => (
              <tr key={id}>
                <th scope="row">{name}</th>
                <td className={numberCell}>
                  {acrossRuns.observations}
                  {missing > 0 ? ` (${missing} without)` : ""}
                </td>
                {(
                  [
                    "mean",
                    "median",
                    "p95",
                    "p99",
                    "minimum",
                    "maximum",
                  ] as const
                ).map((key) => (
                  <td className={numberCell} key={key}>
                    {formatMetric(acrossRuns[key], metric.unit)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </Table>
        <p className={styles.tableNote}>
          These percentiles are taken across runs. P95 needs at least 20 runs
          and P99 at least 100.
        </p>
      </Section>

      <Section title="All metrics">
        <Table label="All metrics by variant">
          <thead>
            <tr>
              <th scope="col">Metric</th>
              <th className={numberCell} scope="col">
                {baseline.name}
              </th>
              {report.comparisons.map(({ variantId }) => (
                <th key={variantId} scope="col">
                  {nameOf(variantId)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {report.metrics.map((definition, row) => (
              <tr key={definition.id}>
                <th scope="row">{definition.name}</th>
                <td className={numberCell}>
                  {formatMetric(
                    report.variants[0]?.estimates[row]?.acrossRuns.mean ?? null,
                    definition.unit,
                  )}
                </td>
                {report.comparisons.map(({ variantId, metrics }) => {
                  const comparison = metrics[row];
                  return (
                    <td key={variantId}>
                      {comparison === undefined ? null : (
                        <>
                          {comparison.difference.status === "OK" ? (
                            <Difference
                              baseline={
                                report.variants[0]?.estimates[row]?.acrossRuns
                                  .mean ?? null
                              }
                              metric={definition}
                              value={comparison.difference.mean}
                            />
                          ) : null}
                          <EffectState
                            effect={effectOf(definition, comparison)}
                          />
                        </>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </Table>
      </Section>

      <Section title="Where the line is tightest">
        <Table label="Utilisation by stage">
          <thead>
            <tr>
              <th scope="col">Variant</th>
              <th scope="col">Busiest stage</th>
              <th className={numberCell} scope="col">
                Share of time working
              </th>
              <th scope="col">Changes from {baseline.name}</th>
            </tr>
          </thead>
          <tbody>
            {spec.variants.map(({ id, name, scenario }, index) => {
              const busiest = busiestStage(spec, report, index);
              return (
                <tr key={id}>
                  <th scope="row">{name}</th>
                  <td>{busiest?.name ?? "n/a"}</td>
                  <td className={numberCell}>
                    {busiest === null
                      ? "n/a"
                      : formatPercent(busiest.utilisation, 0)}
                  </td>
                  <td>
                    {index === 0
                      ? describeScenario(scenario)
                      : describeChanges(
                          baseline.scenario,
                          scenario,
                          describeDiscipline,
                        ).join("; ") || "none"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </Section>

      <Section title="How far this goes">
        <ul className={styles.limits}>
          <li>
            All demand is synthetic. The result describes this model, not a real
            operation, and is not a forecast.
          </li>
          <li>
            Every run starts empty and covers the whole period, so the figures
            include quiet times at the start and end.
          </li>
          <li>
            Choose the metric before you look. With{" "}
            {plural(report.metrics.length, "metric")}, a few will differ by
            chance, and the intervals only allow for the number of variants.
          </li>
          {isPartial ? (
            <li>
              The experiment was cancelled after {report.completedReplications}{" "}
              of {report.requestedReplications} replications.
            </li>
          ) : null}
          {unfinished > 0 ? (
            <li>
              {plural(unfinished, "run")} stopped at a limit before everything
              was finished. Their waiting times read too low.
            </li>
          ) : null}
          {unpaired ? (
            <li>
              Some variants did not get the same arrivals as the baseline,
              because their demand differs. Their comparison is less precise.
            </li>
          ) : null}
        </ul>
      </Section>

      <Section title="Identity">
        <Facts
          items={[
            ["Computed by", source],
            [
              "Replications",
              `${report.completedReplications} of ${report.requestedReplications}`,
            ],
            ["Seed", String(spec.seed)],
            ["Engine", report.engineVersion],
            ["Experiment digest", report.specDigest],
            ["Result digest", report.resultDigest],
          ]}
        />
      </Section>
    </>
  );
}
