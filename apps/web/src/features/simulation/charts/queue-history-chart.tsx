import type { ReactNode } from "react";

import {
  buildQueueChartGeometry,
  maximumObservedQueues,
  type ProjectionSample,
} from "../projection-history";
import { formatSimulatedTime } from "../selectors";

export function QueueHistoryChart({
  history,
}: {
  readonly history: readonly ProjectionSample[];
}): ReactNode {
  const geometry = buildQueueChartGeometry(history);
  const latest = history.at(-1);
  const maximum = maximumObservedQueues(history);
  const summary =
    latest === undefined
      ? "No accepted Worker snapshots have been sampled yet."
      : `At ${formatSimulatedTime(latest.simulatedAt)}, queues contain ${latest.orderingQueue} ordering, ${latest.kitchenQueue} kitchen, and ${latest.pickupQueue} pickup entries. Maximum observed values are ${maximum.ordering}, ${maximum.kitchen}, and ${maximum.pickup}.`;

  return (
    <figure className="queue-chart" data-testid="queue-history-chart">
      <figcaption>
        <strong>Queue history</strong>
        <span>{summary}</span>
      </figcaption>
      {history.length === 0 ? (
        <p className="empty-state">History begins after initialisation.</p>
      ) : (
        <svg
          aria-label={`Bounded queue projection chart. ${summary}`}
          preserveAspectRatio="none"
          role="img"
          viewBox={`0 0 ${geometry.width} ${geometry.height}`}
        >
          <line
            className="queue-chart__axis"
            x1={geometry.plotLeft}
            x2={geometry.plotRight}
            y1={geometry.plotBottom}
            y2={geometry.plotBottom}
          />
          <line
            className="queue-chart__axis"
            x1={geometry.plotLeft}
            x2={geometry.plotLeft}
            y1={geometry.plotTop}
            y2={geometry.plotBottom}
          />
          <text x="4" y={geometry.plotTop + 4}>
            {geometry.maximumQueue}
          </text>
          <text x="27" y={geometry.plotBottom + 4}>
            0
          </text>
          <text x={geometry.plotLeft} y={geometry.height - 8}>
            {formatSimulatedTime(history[0]?.simulatedAt ?? 0)}
          </text>
          <text textAnchor="end" x={geometry.plotRight} y={geometry.height - 8}>
            {formatSimulatedTime(latest?.simulatedAt ?? 0)}
          </text>
          <polyline
            className="queue-chart__line queue-chart__line--ordering"
            data-series="ordering"
            points={geometry.orderingPoints}
          />
          <polyline
            className="queue-chart__line queue-chart__line--kitchen"
            data-series="kitchen"
            points={geometry.kitchenPoints}
          />
          <polyline
            className="queue-chart__line queue-chart__line--pickup"
            data-series="pickup"
            points={geometry.pickupPoints}
          />
        </svg>
      )}
      <ul className="queue-chart__legend" aria-label="Queue chart legend">
        <li>
          <span className="queue-chart__key queue-chart__key--ordering" />
          Ordering — current {latest?.orderingQueue ?? 0}, max{" "}
          {maximum.ordering}
        </li>
        <li>
          <span className="queue-chart__key queue-chart__key--kitchen" />
          Kitchen · dashed — current {latest?.kitchenQueue ?? 0}, max{" "}
          {maximum.kitchen}
        </li>
        <li>
          <span className="queue-chart__key queue-chart__key--pickup" />
          Pickup · dotted — current {latest?.pickupQueue ?? 0}, max{" "}
          {maximum.pickup}
        </li>
      </ul>
      <p className="projection-disclaimer">
        Bounded UI projection history ({history.length}/160 samples). It is
        neither persisted nor authoritative analytics.
      </p>
    </figure>
  );
}
