"use client";

import type {
  Distribution,
  SerialResult,
  SerialScenario,
} from "@queueforge/sim-core";
import type { ReactNode } from "react";

import { numberCell, State, Table } from "@/components/kit";
import {
  formatDuration,
  formatNumber,
  formatPercent,
  MISSING,
  plural,
} from "@/lib/format";

import { STOP_REASONS } from "./labels";
import styles from "./results.module.css";

const time = (value: number | null): string =>
  value === null ? MISSING : formatDuration(value);

function Metric({
  name,
  value,
  children,
}: {
  readonly name: string;
  readonly value: string;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <details className={styles.metric}>
      <summary>
        <span>{name}</span>
        <strong>{value}</strong>
      </summary>
      <div>{children}</div>
    </details>
  );
}

function Spread({
  distribution,
  noun,
}: {
  readonly distribution: Distribution;
  readonly noun: string;
}): ReactNode {
  const { observations, censored, median, p95, p99, minimum, maximum } =
    distribution;
  return (
    <>
      <dl className={styles.spread}>
        {(
          [
            ["Shortest", minimum],
            ["Median", median],
            ["P95", p95],
            ["P99", p99],
            ["Longest", maximum],
          ] as const
        ).map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{time(value)}</dd>
          </div>
        ))}
      </dl>
      <p>
        From {plural(observations, noun)}.
        {p95 === null ? " P95 needs at least 20 values." : ""}
        {p95 !== null && p99 === null ? " P99 needs at least 100 values." : ""}
        {censored > 0
          ? ` ${plural(censored, "unfinished one is", "unfinished ones are")} not included, so the real figures are higher.`
          : ""}
      </p>
    </>
  );
}

/** Results of a whole run. They do not depend on the playback position. */
export function Results({
  scenario,
  result,
}: {
  readonly scenario: SerialScenario;
  readonly result: SerialResult;
}): ReactNode {
  const { metrics } = result;
  const bottleneck = scenario.stages.find(
    ({ id }) => id === metrics.bottleneckStageId,
  );
  return (
    <div className={styles.results}>
      <p className={styles.status}>
        <State tone={result.stopReason === "COMPLETED" ? "good" : "waiting"}>
          {result.stopReason === null
            ? "Still running"
            : STOP_REASONS[result.stopReason]}
        </State>
        <span>after {formatDuration(result.simulatedMs)}</span>
      </p>
      <Metric name="Mean lead time" value={time(metrics.leadTime.mean)}>
        <p>From arrival until the last stage is done.</p>
        <Spread distribution={metrics.leadTime} noun="finished item" />
      </Metric>
      <Metric
        name="Throughput"
        value={`${formatNumber(metrics.throughputPerHour)} per hour`}
      >
        <p>
          {metrics.completed.toLocaleString("en-US")} finished, divided by the
          whole simulated time, including the time after the last arrival.
        </p>
      </Metric>
      {scenario.patienceMs === null ? null : (
        <Metric
          name="Left without service"
          value={formatPercent(metrics.abandonmentRate)}
        >
          <p>
            {metrics.abandoned.toLocaleString("en-US")} of{" "}
            {metrics.arrived.toLocaleString("en-US")} arrivals gave up while
            waiting for {scenario.stages[0]?.name.toLowerCase()}.
          </p>
        </Metric>
      )}
      <Metric
        name="Average in system"
        value={formatNumber(metrics.averageInSystem)}
      >
        <p>Average number waiting or in service at any moment.</p>
      </Metric>
      <Metric name="Most waiting" value={bottleneck?.name ?? "None"}>
        <p>
          The stage where waiting adds up to the most time. This is a hint where
          to look, not proof that more capacity there helps. Test that with an
          experiment.
        </p>
      </Metric>
      <Table label="Results by stage">
        <thead>
          <tr>
            <th scope="col">Stage</th>
            <th className={numberCell} scope="col">
              Working
            </th>
            <th className={numberCell} scope="col">
              Mean wait
            </th>
            <th className={numberCell} scope="col">
              Longest wait
            </th>
          </tr>
        </thead>
        <tbody>
          {metrics.stages.map((stage, index) => (
            <tr key={stage.stageId}>
              <th scope="row">{scenario.stages[index]?.name}</th>
              <td className={numberCell}>
                {formatPercent(stage.utilisation, 0)}
              </td>
              <td className={numberCell}>{time(stage.wait.mean)}</td>
              <td className={numberCell}>{time(stage.wait.maximum)}</td>
            </tr>
          ))}
        </tbody>
      </Table>
      <details className={styles.metric}>
        <summary>
          <span>Run identity</span>
          <strong>{result.eventDigest}</strong>
        </summary>
        <div>
          <p>
            The same scenario and seed always give this event digest, in every
            browser and on the server. It covers{" "}
            {result.emittedEvents.toLocaleString("en-US")} events.
          </p>
          <dl className={styles.spread}>
            <div>
              <dt>Demand digest</dt>
              <dd>{result.workloadDigest}</dd>
            </div>
            <div>
              <dt>Engine</dt>
              <dd>{result.engineVersion}</dd>
            </div>
          </dl>
        </div>
      </details>
    </div>
  );
}
