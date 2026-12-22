import type { ReactNode } from "react";

import { buildQueueChartGeometry, type QueueHistory } from "../queue-history";
import { formatSimulatedTime } from "../selectors";

const SERIES = [
  { id: "ordering", label: "Ordering" },
  { id: "kitchen", label: "Kitchen · dashed" },
  { id: "pickup", label: "Pickup · dotted" },
] as const;

export function QueueHistoryChart({
  history,
}: {
  readonly history: QueueHistory;
}): ReactNode {
  const geometry = buildQueueChartGeometry(history);
  const current = history.points.at(-1)?.lengths ?? [];
  const isEmpty = history.throughSequence === 0;
  const summary = isEmpty
    ? "No events have been received yet."
    : `At ${formatSimulatedTime(history.latestAt)}, queues contain ${current[0]} ordering, ${current[1]} kitchen, and ${current[2]} pickup entries. Peaks so far are ${history.peaks.join(", ")}.`;

  return (
    <figure className="queue-chart" data-testid="queue-history-chart">
      <figcaption>
        <strong>Queue history</strong>
        <span>{summary}</span>
      </figcaption>
      {isEmpty ? (
        <p className="empty-state">History begins after initialisation.</p>
      ) : (
        <svg
          aria-label={`Queue length over simulated time. ${summary}`}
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
            {formatSimulatedTime(0)}
          </text>
          <text textAnchor="end" x={geometry.plotRight} y={geometry.height - 8}>
            {formatSimulatedTime(history.latestAt)}
          </text>
          {SERIES.map(({ id }, index) => (
            <polyline
              className={`queue-chart__line queue-chart__line--${id}`}
              data-series={id}
              key={id}
              points={geometry.series[index]}
            />
          ))}
        </svg>
      )}
      <ul className="queue-chart__legend" aria-label="Queue chart legend">
        {SERIES.map(({ id, label }, index) => (
          <li key={id}>
            <span className={`queue-chart__key queue-chart__key--${id}`} />
            {label} — current {current[index] ?? 0}, max{" "}
            <span data-testid={`${id}-queue-peak`}>
              {history.peaks[index] ?? 0}
            </span>
          </li>
        ))}
      </ul>
      <p className="projection-disclaimer">
        Rebuilt from every engine event, so peaks match the final summary.
      </p>
    </figure>
  );
}
