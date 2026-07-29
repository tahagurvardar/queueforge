import type { ReactNode } from "react";
import type {
  Complexity,
  QueueMetric,
  ResourceType,
  SimulationSummary,
  WaitMetric,
} from "@queueforge/sim-core";

import { Panel } from "@/components/ui";

import { formatDuration } from "../selectors";

function formatPercentage(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function WaitRow({
  label,
  metric,
}: {
  readonly label: string;
  readonly metric: WaitMetric;
}): ReactNode {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        mean {formatDuration(metric.meanMs)} · max{" "}
        {formatDuration(metric.maximumMs)} · p95 {formatDuration(metric.p95Ms)}
        <small>{metric.observations} observations</small>
      </dd>
    </div>
  );
}

function QueueRow({
  label,
  metric,
}: {
  readonly label: string;
  readonly metric: QueueMetric;
}): ReactNode {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        average {metric.averageLength.toFixed(2)} · max {metric.maximumLength} ·
        non-empty {formatPercentage(metric.nonEmptyRatio)}
      </dd>
    </div>
  );
}

const RESOURCE_LABELS: Readonly<Record<ResourceType, string>> = {
  ORDER_STATION: "Ordering",
  KITCHEN_WORKER: "Kitchen",
  PICKUP_STATION: "Pickup",
};

const COMPLEXITIES: readonly Complexity[] = ["SIMPLE", "STANDARD", "COMPLEX"];

export function TerminalSummary({
  summary,
}: {
  readonly summary: SimulationSummary;
}): ReactNode {
  const metrics = summary.metrics;
  return (
    <Panel
      className="summary-panel"
      eyebrow={
        summary.isComplete
          ? "Authoritative complete output"
          : "Authoritative partial output"
      }
      title={summary.isComplete ? "Completion summary" : "Partial run summary"}
    >
      <div className="metric-grid">
        <div>
          <span>State</span>
          <strong>{summary.isComplete ? "Complete" : "Partial"}</strong>
        </div>
        <div>
          <span>Termination</span>
          <strong>
            {summary.terminationReason?.replaceAll("_", " ").toLowerCase() ??
              "none"}
          </strong>
        </div>
        <div>
          <span>Completed</span>
          <strong>{metrics.completedCustomers}</strong>
        </div>
        <div>
          <span>Abandoned</span>
          <strong>{metrics.abandonedCustomers}</strong>
        </div>
        <div>
          <span>Abandonment rate</span>
          <strong>{formatPercentage(metrics.abandonmentRate)}</strong>
        </div>
        <div>
          <span>Throughput</span>
          <strong>{metrics.throughputPerHour.toFixed(1)}/hr</strong>
        </div>
      </div>

      <div className="terminal-grid">
        <section>
          <h3>Waits and durations</h3>
          <dl className="summary-list">
            <WaitRow label="Order wait" metric={metrics.orderWait} />
            <WaitRow label="Kitchen wait" metric={metrics.kitchenWait} />
            <WaitRow label="Pickup wait" metric={metrics.pickupWait} />
            <WaitRow
              label="Preparation duration"
              metric={metrics.preparationDuration}
            />
            <WaitRow label="Lead time" metric={metrics.leadTime} />
          </dl>
        </section>
        <section>
          <h3>Resource utilisation</h3>
          <dl className="summary-list">
            {(Object.keys(RESOURCE_LABELS) as ResourceType[]).map(
              (resourceType) => (
                <div key={resourceType}>
                  <dt>{RESOURCE_LABELS[resourceType]}</dt>
                  <dd>{formatPercentage(metrics.utilisation[resourceType])}</dd>
                </div>
              ),
            )}
          </dl>
          <h3>Queue behaviour</h3>
          <dl className="summary-list">
            <QueueRow label="Ordering queue" metric={metrics.queue.ordering} />
            <QueueRow label="Kitchen queue" metric={metrics.queue.kitchen} />
            <QueueRow label="Pickup queue" metric={metrics.queue.pickup} />
          </dl>
        </section>
        <section>
          <h3>Kitchen detail</h3>
          <dl className="summary-list">
            {COMPLEXITIES.map((complexity) => (
              <WaitRow
                key={complexity}
                label={`${complexity[0]}${complexity.slice(1).toLowerCase()} kitchen wait`}
                metric={metrics.kitchenWaitByComplexity[complexity]}
              />
            ))}
            <div>
              <dt>Ageing threshold count</dt>
              <dd>{metrics.ordersOverAgeingThreshold}</dd>
            </div>
            <div>
              <dt>Bottleneck candidate</dt>
              <dd>
                {metrics.bottleneckCandidate === null
                  ? "No candidate"
                  : RESOURCE_LABELS[metrics.bottleneckCandidate]}
              </dd>
            </div>
          </dl>
          <p className="heuristic-note">
            Bottleneck identification is a transparent simulation heuristic, not
            a real-world operational diagnosis.
          </p>
        </section>
      </div>

      <dl className="digest-list">
        <div>
          <dt>Workload digest</dt>
          <dd data-testid="summary-workload-digest">
            {summary.workloadDigest}
          </dd>
        </div>
        <div>
          <dt>Operational-event digest</dt>
          <dd data-testid="operational-digest">
            {summary.operationalEventDigest}
          </dd>
        </div>
        <div>
          <dt>Final-state digest</dt>
          <dd data-testid="final-state-digest">{summary.finalStateDigest}</dd>
        </div>
      </dl>
    </Panel>
  );
}
