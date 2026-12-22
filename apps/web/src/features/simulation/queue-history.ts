/**
 * Exact queue lengths over simulated time, rebuilt from the event stream.
 * Snapshots arrive once per playback batch and miss everything in between, so
 * they cannot provide peaks that agree with the authoritative summary.
 */

export interface QueuePoint {
  readonly at: number;
  readonly lengths: readonly number[];
}

export interface QueueHistory {
  readonly queues: readonly string[];
  readonly points: readonly QueuePoint[];
  readonly peaks: readonly number[];
  readonly latestAt: number;
  readonly throughSequence: number;
}

interface QueueEvent {
  readonly sequence: number;
  readonly simulatedAt: number;
  readonly payload: Readonly<Record<string, unknown>>;
}

export function emptyQueueHistory(queues: readonly string[]): QueueHistory {
  const lengths = queues.map(() => 0);
  return {
    queues,
    points: [{ at: 0, lengths }],
    peaks: lengths,
    latestAt: 0,
    throughSequence: 0,
  };
}

/** Events must be ordered by sequence. Already applied events are ignored. */
export function extendQueueHistory(
  history: QueueHistory,
  events: readonly QueueEvent[],
): QueueHistory {
  const points: QueuePoint[] = [];
  const peaks = [...history.peaks];
  let lengths = history.points.at(-1)?.lengths ?? [];
  let { latestAt, throughSequence } = history;
  for (const event of events) {
    if (event.sequence <= throughSequence) {
      continue;
    }
    throughSequence = event.sequence;
    latestAt = event.simulatedAt;
    const queue = history.queues.indexOf(String(event.payload.queue));
    const length = event.payload.queueLength;
    if (queue < 0 || typeof length !== "number") {
      continue;
    }
    lengths = lengths.map((current, index) =>
      index === queue ? length : current,
    );
    peaks[queue] = Math.max(peaks[queue] ?? 0, length);
    points.push({ at: event.simulatedAt, lengths });
  }
  return throughSequence === history.throughSequence
    ? history
    : {
        queues: history.queues,
        points:
          points.length === 0 ? history.points : [...history.points, ...points],
        peaks,
        latestAt,
        throughSequence,
      };
}

export interface QueueChartGeometry {
  readonly width: number;
  readonly height: number;
  readonly plotLeft: number;
  readonly plotRight: number;
  readonly plotTop: number;
  readonly plotBottom: number;
  readonly maximumQueue: number;
  readonly series: readonly string[];
}

/**
 * Builds one step line per queue. Points sharing a pixel column collapse to the
 * column's peak and final value, which bounds the output and never hides a peak.
 */
export function buildQueueChartGeometry(
  history: QueueHistory,
): QueueChartGeometry {
  const width = 720;
  const height = 260;
  const plotLeft = 48;
  const plotRight = width - 16;
  const plotTop = 16;
  const plotBottom = height - 38;
  const maximumQueue = Math.max(0, ...history.peaks);
  const yMaximum = Math.max(maximumQueue, 1);
  const duration = Math.max(history.latestAt, 1);
  const column = (at: number): number =>
    Math.round(plotLeft + (at / duration) * (plotRight - plotLeft));
  const row = (length: number): number =>
    Number(
      (plotBottom - (length / yMaximum) * (plotBottom - plotTop)).toFixed(2),
    );

  const series = history.queues.map((_, queue) => {
    const output: string[] = [];
    let previous = 0;
    let index = 0;
    while (index < history.points.length) {
      const x = column(history.points[index]?.at ?? 0);
      let peak = 0;
      let last = previous;
      while (
        index < history.points.length &&
        column(history.points[index]?.at ?? 0) === x
      ) {
        last = history.points[index]?.lengths[queue] ?? 0;
        peak = Math.max(peak, last);
        index += 1;
      }
      output.push(`${x},${row(previous)}`);
      if (peak > previous && peak > last) {
        output.push(`${x},${row(peak)}`);
      }
      output.push(`${x},${row(last)}`);
      previous = last;
    }
    output.push(`${column(history.latestAt)},${row(previous)}`);
    return output.join(" ");
  });

  return {
    width,
    height,
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
    maximumQueue,
    series,
  };
}
