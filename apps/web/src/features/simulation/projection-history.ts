import type { SimulationSnapshot } from "@queueforge/sim-core";

export const PROJECTION_HISTORY_LIMIT = 160;

export interface ProjectionSample {
  readonly simulatedAt: number;
  readonly orderingQueue: number;
  readonly kitchenQueue: number;
  readonly pickupQueue: number;
  readonly completed: number;
  readonly abandoned: number;
  readonly latestEventSequence: number;
  readonly stateDigest: string;
}

export interface QueueChartGeometry {
  readonly width: number;
  readonly height: number;
  readonly plotLeft: number;
  readonly plotRight: number;
  readonly plotTop: number;
  readonly plotBottom: number;
  readonly maximumQueue: number;
  readonly orderingPoints: string;
  readonly kitchenPoints: string;
  readonly pickupPoints: string;
}

export function sampleProjection(
  snapshot: SimulationSnapshot,
): ProjectionSample {
  let completed = 0;
  let abandoned = 0;
  for (const customer of snapshot.customers) {
    if (customer.state === "COMPLETED") {
      completed += 1;
    } else if (customer.state === "ABANDONED") {
      abandoned += 1;
    }
  }
  return Object.freeze({
    simulatedAt: snapshot.simulatedAt,
    orderingQueue: snapshot.queues.ordering.length,
    kitchenQueue: snapshot.queues.kitchen.length,
    pickupQueue: snapshot.queues.pickup.length,
    completed,
    abandoned,
    latestEventSequence: snapshot.latestEventSequence,
    stateDigest: snapshot.stateDigest,
  });
}

function samplesMatch(
  left: ProjectionSample,
  right: ProjectionSample,
): boolean {
  return (
    left.simulatedAt === right.simulatedAt &&
    left.orderingQueue === right.orderingQueue &&
    left.kitchenQueue === right.kitchenQueue &&
    left.pickupQueue === right.pickupQueue &&
    left.completed === right.completed &&
    left.abandoned === right.abandoned &&
    left.latestEventSequence === right.latestEventSequence &&
    left.stateDigest === right.stateDigest
  );
}

export function appendProjectionSample(
  history: readonly ProjectionSample[],
  sample: ProjectionSample,
  limit = PROJECTION_HISTORY_LIMIT,
): readonly ProjectionSample[] {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error("Projection history limit must be a positive integer.");
  }
  const latest = history.at(-1);
  if (latest !== undefined) {
    if (
      sample.simulatedAt < latest.simulatedAt ||
      samplesMatch(latest, sample)
    ) {
      return history;
    }
  }
  return Object.freeze(
    [...history, Object.freeze({ ...sample })].slice(-limit),
  );
}

function finiteCoordinate(value: number): string {
  if (!Number.isFinite(value)) {
    return "0";
  }
  return Number(value.toFixed(2)).toString();
}

export function buildQueueChartGeometry(
  history: readonly ProjectionSample[],
): QueueChartGeometry {
  const width = 720;
  const height = 260;
  const plotLeft = 48;
  const plotRight = width - 16;
  const plotTop = 16;
  const plotBottom = height - 38;
  let maximumQueue = 0;
  for (const sample of history) {
    maximumQueue = Math.max(
      maximumQueue,
      sample.orderingQueue,
      sample.kitchenQueue,
      sample.pickupQueue,
    );
  }
  const yMaximum = Math.max(maximumQueue, 1);
  const firstTime = history[0]?.simulatedAt ?? 0;
  const lastTime = history.at(-1)?.simulatedAt ?? firstTime;
  const timeRange = Math.max(lastTime - firstTime, 1);

  const pointsFor = (readValue: (sample: ProjectionSample) => number): string =>
    history
      .map((sample) => {
        const x =
          history.length === 1
            ? (plotLeft + plotRight) / 2
            : plotLeft +
              ((sample.simulatedAt - firstTime) / timeRange) *
                (plotRight - plotLeft);
        const y =
          plotBottom - (readValue(sample) / yMaximum) * (plotBottom - plotTop);
        return `${finiteCoordinate(x)},${finiteCoordinate(y)}`;
      })
      .join(" ");

  return {
    width,
    height,
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
    maximumQueue,
    orderingPoints: pointsFor((sample) => sample.orderingQueue),
    kitchenPoints: pointsFor((sample) => sample.kitchenQueue),
    pickupPoints: pointsFor((sample) => sample.pickupQueue),
  };
}

export function maximumObservedQueues(history: readonly ProjectionSample[]): {
  readonly ordering: number;
  readonly kitchen: number;
  readonly pickup: number;
} {
  const maximum = { ordering: 0, kitchen: 0, pickup: 0 };
  for (const sample of history) {
    maximum.ordering = Math.max(maximum.ordering, sample.orderingQueue);
    maximum.kitchen = Math.max(maximum.kitchen, sample.kitchenQueue);
    maximum.pickup = Math.max(maximum.pickup, sample.pickupQueue);
  }
  return maximum;
}
