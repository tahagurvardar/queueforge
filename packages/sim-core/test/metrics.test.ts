import { describe, expect, it } from "vitest";
import {
  calculateMetrics,
  type DomainEvent,
  type DomainEventType,
} from "../src/index.js";
import { makeScenario } from "./fixtures.js";

function event(
  sequence: number,
  type: DomainEventType,
  simulatedAt: number,
  payload: Record<string, unknown>,
): DomainEvent {
  return {
    eventId: `event-${sequence}`,
    runId: "run",
    type,
    simulatedAt,
    sequence,
    schemaVersion: 1,
    payload,
  };
}

describe("event-derived metrics", () => {
  it("matches a hand-calculated fixture", () => {
    const config = makeScenario({ maxWaitMs: 5 });
    const events: DomainEvent[] = [
      event(1, "CustomerArrived", 0, { customerId: "c1" }),
      event(2, "CustomerJoinedOrderQueue", 0, {
        queue: "ordering",
        queueLength: 1,
      }),
      event(3, "OrderTakingStarted", 10, {
        waitedMs: 10,
        queue: "ordering",
        queueLength: 0,
      }),
      event(4, "ResourceBecameIdle", 20, {
        resourceType: "ORDER_STATION",
        busyDurationMs: 10,
      }),
      event(5, "OrderJoinedKitchenQueue", 20, {
        queue: "kitchen",
        queueLength: 1,
      }),
      event(6, "PreparationStarted", 25, {
        waitedMs: 5,
        complexity: "STANDARD",
        queue: "kitchen",
        queueLength: 0,
      }),
      event(7, "PreparationCompleted", 35, { durationMs: 10 }),
      event(8, "ResourceBecameIdle", 35, {
        resourceType: "KITCHEN_WORKER",
        busyDurationMs: 10,
      }),
      event(9, "OrderJoinedPickupQueue", 35, {
        queue: "pickup",
        queueLength: 1,
      }),
      event(10, "PickupStarted", 40, {
        waitedMs: 5,
        queue: "pickup",
        queueLength: 0,
      }),
      event(11, "ResourceBecameIdle", 50, {
        resourceType: "PICKUP_STATION",
        busyDurationMs: 10,
      }),
      event(12, "OrderCompleted", 50, { leadTimeMs: 50 }),
    ];

    const metrics = calculateMetrics(events, config, 50);
    expect(metrics.completedCustomers).toBe(1);
    expect(metrics.arrivedCustomers).toBe(1);
    expect(metrics.abandonmentRate).toBe(0);
    expect(metrics.throughputPerHour).toBe(72_000);
    expect(metrics.orderWait).toEqual({
      meanMs: 10,
      maximumMs: 10,
      p95Ms: 10,
      observations: 1,
    });
    expect(metrics.kitchenWait.meanMs).toBe(5);
    expect(metrics.kitchenWaitByComplexity.STANDARD.meanMs).toBe(5);
    expect(metrics.ordersOverAgeingThreshold).toBe(1);
    expect(metrics.queue.ordering).toEqual({
      averageLength: 0.2,
      maximumLength: 1,
      nonEmptyRatio: 0.2,
    });
    expect(metrics.queue.kitchen.averageLength).toBe(0.1);
    expect(metrics.queue.pickup.averageLength).toBe(0.1);
    expect(metrics.utilisation).toEqual({
      ORDER_STATION: 0.2,
      KITCHEN_WORKER: 0.2,
      PICKUP_STATION: 0.2,
    });
    expect(metrics.bottleneckCandidate).toBeNull();
  });

  it("calculates nearest-rank p95 and complexity fairness independently", () => {
    const config = makeScenario();
    const waits = [1, 2, 3, 4, 100];
    const events = waits.map((wait, index) =>
      event(index + 1, "PreparationStarted", index, {
        waitedMs: wait,
        complexity: index === 4 ? "COMPLEX" : "SIMPLE",
      }),
    );
    const metrics = calculateMetrics(events, config, 100);
    expect(metrics.kitchenWait.meanMs).toBe(22);
    expect(metrics.kitchenWait.p95Ms).toBe(100);
    expect(metrics.kitchenWaitByComplexity.COMPLEX.maximumMs).toBe(100);
  });

  it("never emits non-finite values for an empty zero-duration result", () => {
    const metrics = calculateMetrics([], makeScenario(), 0);
    const numbers: number[] = [];
    const collect = (value: unknown): void => {
      if (typeof value === "number") {
        numbers.push(value);
      } else if (value !== null && typeof value === "object") {
        Object.values(value).forEach(collect);
      }
    };
    collect(metrics);
    expect(numbers.every(Number.isFinite)).toBe(true);
  });
});
