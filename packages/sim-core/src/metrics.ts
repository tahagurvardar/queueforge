import type {
  Complexity,
  DomainEvent,
  QueueMetric,
  ResourceType,
  ScenarioConfig,
  SimulationMetrics,
  WaitMetric,
} from "./types.js";

type QueueName = "ordering" | "kitchen" | "pickup";

interface QueueAccumulator {
  length: number;
  lastAt: number;
  area: number;
  nonEmptyArea: number;
  maximum: number;
}

function numberPayload(event: DomainEvent, key: string): number | null {
  const value = event.payload[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function stringPayload(event: DomainEvent, key: string): string | null {
  const value = event.payload[key];
  return typeof value === "string" ? value : null;
}

function waitMetric(values: readonly number[]): WaitMetric {
  if (values.length === 0) {
    return {
      meanMs: 0,
      maximumMs: 0,
      p95Ms: 0,
      observations: 0,
    };
  }
  const sorted = [...values].sort((left, right) => left - right);
  const total = sorted.reduce((sum, value) => sum + value, 0);
  const p95Index = Math.max(0, Math.ceil(sorted.length * 0.95) - 1);
  return {
    meanMs: total / sorted.length,
    maximumMs: sorted[sorted.length - 1] ?? 0,
    p95Ms: sorted[p95Index] ?? 0,
    observations: sorted.length,
  };
}

function queueMetric(
  accumulator: QueueAccumulator,
  elapsedMs: number,
): QueueMetric {
  if (elapsedMs <= 0) {
    return {
      averageLength: 0,
      maximumLength: accumulator.maximum,
      nonEmptyRatio: 0,
    };
  }
  return {
    averageLength: accumulator.area / elapsedMs,
    maximumLength: accumulator.maximum,
    nonEmptyRatio: accumulator.nonEmptyArea / elapsedMs,
  };
}

export function calculateMetrics(
  events: readonly DomainEvent[],
  config: ScenarioConfig,
  elapsedMs: number,
): SimulationMetrics {
  const orderWaits: number[] = [];
  const kitchenWaits: number[] = [];
  const pickupWaits: number[] = [];
  const preparationDurations: number[] = [];
  const leadTimes: number[] = [];
  const kitchenByComplexity: Record<Complexity, number[]> = {
    SIMPLE: [],
    STANDARD: [],
    COMPLEX: [],
  };
  const busyTime: Record<ResourceType, number> = {
    ORDER_STATION: 0,
    KITCHEN_WORKER: 0,
    PICKUP_STATION: 0,
  };
  const queueAccumulators: Record<QueueName, QueueAccumulator> = {
    ordering: { length: 0, lastAt: 0, area: 0, nonEmptyArea: 0, maximum: 0 },
    kitchen: { length: 0, lastAt: 0, area: 0, nonEmptyArea: 0, maximum: 0 },
    pickup: { length: 0, lastAt: 0, area: 0, nonEmptyArea: 0, maximum: 0 },
  };
  let arrivedCustomers = 0;
  let completedCustomers = 0;
  let abandonedCustomers = 0;

  for (const event of events) {
    if (event.type === "CustomerArrived") {
      arrivedCustomers += 1;
    } else if (event.type === "OrderTakingStarted") {
      const wait = numberPayload(event, "waitedMs");
      if (wait !== null) {
        orderWaits.push(wait);
      }
    } else if (event.type === "PreparationStarted") {
      const wait = numberPayload(event, "waitedMs");
      const complexity = stringPayload(event, "complexity");
      if (wait !== null) {
        kitchenWaits.push(wait);
        if (
          complexity === "SIMPLE" ||
          complexity === "STANDARD" ||
          complexity === "COMPLEX"
        ) {
          kitchenByComplexity[complexity].push(wait);
        }
      }
    } else if (event.type === "PreparationCompleted") {
      const duration = numberPayload(event, "durationMs");
      if (duration !== null) {
        preparationDurations.push(duration);
      }
    } else if (event.type === "PickupStarted") {
      const wait = numberPayload(event, "waitedMs");
      if (wait !== null) {
        pickupWaits.push(wait);
      }
    } else if (event.type === "OrderCompleted") {
      completedCustomers += 1;
      const leadTime = numberPayload(event, "leadTimeMs");
      if (leadTime !== null) {
        leadTimes.push(leadTime);
      }
    } else if (event.type === "CustomerAbandoned") {
      abandonedCustomers += 1;
    } else if (event.type === "ResourceBecameIdle") {
      const resourceType = stringPayload(event, "resourceType");
      const duration = numberPayload(event, "busyDurationMs");
      if (
        duration !== null &&
        (resourceType === "ORDER_STATION" ||
          resourceType === "KITCHEN_WORKER" ||
          resourceType === "PICKUP_STATION")
      ) {
        busyTime[resourceType] += duration;
      }
    }

    const queue = stringPayload(event, "queue");
    const queueLength = numberPayload(event, "queueLength");
    if (
      queueLength !== null &&
      (queue === "ordering" || queue === "kitchen" || queue === "pickup")
    ) {
      const accumulator = queueAccumulators[queue];
      const duration = event.simulatedAt - accumulator.lastAt;
      accumulator.area += accumulator.length * duration;
      if (accumulator.length > 0) {
        accumulator.nonEmptyArea += duration;
      }
      accumulator.length = queueLength;
      accumulator.maximum = Math.max(accumulator.maximum, queueLength);
      accumulator.lastAt = event.simulatedAt;
    }
  }

  for (const accumulator of Object.values(queueAccumulators)) {
    const duration = Math.max(0, elapsedMs - accumulator.lastAt);
    accumulator.area += accumulator.length * duration;
    if (accumulator.length > 0) {
      accumulator.nonEmptyArea += duration;
    }
  }

  const utilisation: Record<ResourceType, number> = {
    ORDER_STATION:
      elapsedMs > 0
        ? busyTime.ORDER_STATION / (config.resources.orderStations * elapsedMs)
        : 0,
    KITCHEN_WORKER:
      elapsedMs > 0
        ? busyTime.KITCHEN_WORKER /
          (config.resources.kitchenWorkers * elapsedMs)
        : 0,
    PICKUP_STATION:
      elapsedMs > 0
        ? busyTime.PICKUP_STATION /
          (config.resources.pickupStations * elapsedMs)
        : 0,
  };
  const queue = {
    ordering: queueMetric(queueAccumulators.ordering, elapsedMs),
    kitchen: queueMetric(queueAccumulators.kitchen, elapsedMs),
    pickup: queueMetric(queueAccumulators.pickup, elapsedMs),
  };
  const stageCandidates = [
    {
      resourceType: "ORDER_STATION" as const,
      wait: waitMetric(orderWaits).meanMs,
      utilisation: utilisation.ORDER_STATION,
      nonEmptyRatio: queue.ordering.nonEmptyRatio,
    },
    {
      resourceType: "KITCHEN_WORKER" as const,
      wait: waitMetric(kitchenWaits).meanMs,
      utilisation: utilisation.KITCHEN_WORKER,
      nonEmptyRatio: queue.kitchen.nonEmptyRatio,
    },
    {
      resourceType: "PICKUP_STATION" as const,
      wait: waitMetric(pickupWaits).meanMs,
      utilisation: utilisation.PICKUP_STATION,
      nonEmptyRatio: queue.pickup.nonEmptyRatio,
    },
  ].sort((left, right) => right.wait - left.wait);
  const highestWaitStage = stageCandidates[0];
  const bottleneckCandidate =
    highestWaitStage !== undefined &&
    highestWaitStage.utilisation > 0.8 &&
    highestWaitStage.nonEmptyRatio >= 0.1
      ? highestWaitStage.resourceType
      : null;

  return {
    completedCustomers,
    abandonedCustomers,
    arrivedCustomers,
    abandonmentRate:
      arrivedCustomers > 0 ? abandonedCustomers / arrivedCustomers : 0,
    throughputPerHour:
      elapsedMs > 0 ? completedCustomers / (elapsedMs / 3_600_000) : 0,
    orderWait: waitMetric(orderWaits),
    kitchenWait: waitMetric(kitchenWaits),
    pickupWait: waitMetric(pickupWaits),
    preparationDuration: waitMetric(preparationDurations),
    leadTime: waitMetric(leadTimes),
    kitchenWaitByComplexity: {
      SIMPLE: waitMetric(kitchenByComplexity.SIMPLE),
      STANDARD: waitMetric(kitchenByComplexity.STANDARD),
      COMPLEX: waitMetric(kitchenByComplexity.COMPLEX),
    },
    ordersOverAgeingThreshold: kitchenWaits.filter(
      (wait) => wait >= config.ageing.maxWaitMs,
    ).length,
    queue,
    utilisation,
    bottleneckCandidate,
  };
}
