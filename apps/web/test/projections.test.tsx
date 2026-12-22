import { render, screen } from "@testing-library/react";
import type {
  Customer,
  CustomerState,
  DomainEvent,
  Order,
  Resource,
  SimulationSnapshot,
} from "@queueforge/sim-core";
import { describe, expect, it } from "vitest";

import { QueueHistoryChart } from "../src/features/simulation/charts/queue-history-chart";
import {
  buildQueueChartGeometry,
  emptyQueueHistory,
  extendQueueHistory,
  type QueueHistory,
} from "../src/features/simulation/queue-history";
import {
  QUEUE_PREVIEW_LIMIT,
  describeEvent,
  eventCategory,
  filterRecentEvents,
  projectCustomerFlow,
  projectStages,
} from "../src/features/simulation/selectors";

function customer(
  customerId: string,
  state: CustomerState,
  overrides: Partial<Customer> = {},
): Customer {
  return {
    customerId,
    scheduledArrivalAt: 0,
    arrivedAt: 1_000,
    orderPatienceMs: 60_000,
    state,
    orderId: null,
    orderTakingStartedAt: null,
    completedAt: null,
    ...overrides,
  };
}

function order(orderId: string, overrides: Partial<Order> = {}): Order {
  return {
    orderId,
    customerId: "customer-0001",
    complexity: "SIMPLE",
    estimatedWorkMs: 120_000,
    actualWorkMs: 130_000,
    pickupMs: 15_000,
    createdAt: 2_000,
    preparationStartedAt: null,
    readyAt: null,
    pickupStartedAt: null,
    completedAt: null,
    state: "QUEUED_FOR_PREPARATION",
    ...overrides,
  };
}

function resource(
  resourceId: string,
  resourceType: Resource["resourceType"],
  overrides: Partial<Resource> = {},
): Resource {
  return {
    resourceId,
    resourceType,
    state: "IDLE",
    currentEntityId: null,
    busySince: null,
    accumulatedBusyMs: 0,
    ...overrides,
  };
}

function snapshot(): SimulationSnapshot {
  const kitchenIds = Array.from(
    { length: QUEUE_PREVIEW_LIMIT + 2 },
    (_, index) => `order-${index + 1}`,
  );
  return {
    runId: "qf-0000000000000001",
    status: "RUNNING",
    simulatedAt: 10_000,
    processedScheduledEvents: 10,
    pendingScheduledEvents: 20,
    queues: {
      ordering: ["customer-0001", "missing-customer"],
      kitchen: kitchenIds,
      pickup: ["order-ready", "missing-order"],
    },
    customers: [
      customer("customer-0001", "WAITING_TO_ORDER"),
      customer("customer-0002", "SCHEDULED"),
      customer("customer-0003", "ORDERING"),
      customer("customer-0004", "WAITING_FOR_ORDER"),
      customer("customer-0005", "PICKING_UP"),
      customer("customer-0006", "COMPLETED"),
      customer("customer-0007", "ABANDONED"),
    ],
    orders: [
      ...kitchenIds.map((orderId, index) =>
        order(orderId, {
          complexity: index % 2 === 0 ? "SIMPLE" : "COMPLEX",
        }),
      ),
      order("order-ready", {
        state: "READY",
        readyAt: 7_000,
      }),
    ],
    resources: [
      resource("order-station-1", "ORDER_STATION", {
        state: "BUSY",
        currentEntityId: "customer-0003",
        busySince: 8_000,
      }),
      resource("order-station-2", "ORDER_STATION"),
      resource("kitchen-worker-1", "KITCHEN_WORKER", {
        state: "BUSY",
        currentEntityId: "order-1",
        busySince: 5_000,
      }),
      resource("pickup-station-1", "PICKUP_STATION", {
        state: "BUSY",
        currentEntityId: "missing-order",
        busySince: 9_000,
      }),
    ],
    latestEventSequence: 30,
    stateDigest: "qf-0000000000000002",
  };
}

function event(
  sequence: number,
  type: DomainEvent["type"],
  payload: Record<string, unknown> = {},
): DomainEvent {
  return {
    eventId: `event-${sequence}`,
    runId: "qf-0000000000000001",
    type,
    simulatedAt: sequence * 1_000,
    sequence,
    schemaVersion: 1,
    payload,
  };
}

const EMPTY = emptyQueueHistory(["ordering", "kitchen", "pickup"]);

function queueEvent(sequence: number, queue: string, queueLength: number) {
  return event(sequence, "CustomerJoinedOrderQueue", { queue, queueLength });
}

describe("snapshot selectors", () => {
  it("projects capped queue previews, overflow, waits, and busy resources", () => {
    const stages = projectStages(snapshot());
    const ordering = stages[0];
    const kitchen = stages[1];
    const pickup = stages[2];

    expect(ordering?.queuePreview[0]).toMatchObject({
      entityId: "customer-0001",
      waitingMs: 9_000,
    });
    expect(kitchen?.queuePreview).toHaveLength(QUEUE_PREVIEW_LIMIT);
    expect(kitchen?.hiddenQueueCount).toBe(2);
    expect(kitchen?.queuePreview[0]?.detail).toContain("estimated 2m");
    expect(kitchen?.assignments[0]).toMatchObject({
      entityId: "order-1",
      busyMs: 5_000,
      detail: "simple",
    });
    expect(pickup?.queuePreview[0]?.waitingMs).toBe(3_000);
  });

  it("handles missing optional entity references without throwing", () => {
    const stages = projectStages(snapshot());
    expect(stages[0]?.queuePreview[1]).toMatchObject({
      entityId: "missing-customer",
      waitingMs: null,
    });
    expect(stages[2]?.assignments[0]?.detail).toBeNull();
  });

  it("counts only the documented actual customer states", () => {
    expect(projectCustomerFlow(snapshot())).toEqual({
      scheduled: 1,
      waitingToOrder: 1,
      ordering: 1,
      waitingForOrder: 1,
      pickingUp: 1,
      completed: 1,
      abandoned: 1,
    });
  });
});

describe("event filtering", () => {
  const events = [
    event(1, "SimulationStarted"),
    event(2, "CustomerArrived", { customerId: "customer-0001" }),
    event(3, "OrderTakingStarted", { customerId: "customer-0001" }),
    event(4, "PreparationStarted", {
      orderId: "order-1",
      complexity: "SIMPLE",
    }),
    event(5, "PickupStarted", { orderId: "order-1" }),
  ];

  it("supports every category without mutating source order", () => {
    const before = [...events];
    expect(filterRecentEvents(events, "ALL")).toEqual(events);
    expect(
      filterRecentEvents(events, "LIFECYCLE").map((item) => item.sequence),
    ).toEqual([1]);
    expect(
      filterRecentEvents(events, "CUSTOMER").map((item) => item.sequence),
    ).toEqual([2]);
    expect(
      filterRecentEvents(events, "ORDERING").map((item) => item.sequence),
    ).toEqual([3]);
    expect(
      filterRecentEvents(events, "KITCHEN").map((item) => item.sequence),
    ).toEqual([4]);
    expect(
      filterRecentEvents(events, "PICKUP").map((item) => item.sequence),
    ).toEqual([5]);
    expect(filterRecentEvents(events, "CUSTOMER")).not.toBe(events);
    expect(events).toEqual(before);
  });

  it("returns an empty category and safely describes malformed optional payload", () => {
    expect(filterRecentEvents(events, "CUSTOMER")).toHaveLength(1);
    expect(filterRecentEvents([events[0] as DomainEvent], "PICKUP")).toEqual(
      [],
    );
    expect(
      describeEvent(event(8, "PreparationStarted", { orderId: 42 })),
    ).toMatchObject({
      label: "Preparation started",
      entityId: null,
    });
  });

  it("assigns every domain event type to an explicit reachable filter", () => {
    const expectedCategories = {
      SimulationInitialised: "LIFECYCLE",
      SimulationStarted: "LIFECYCLE",
      SimulationPaused: "LIFECYCLE",
      SimulationResumed: "LIFECYCLE",
      SimulationStopped: "LIFECYCLE",
      CustomerArrivalScheduled: "CUSTOMER",
      CustomerArrived: "CUSTOMER",
      CustomerJoinedOrderQueue: "ORDERING",
      OrderTakingStarted: "ORDERING",
      OrderAccepted: "ORDERING",
      OrderJoinedKitchenQueue: "KITCHEN",
      PreparationStarted: "KITCHEN",
      PreparationCompleted: "KITCHEN",
      OrderJoinedPickupQueue: "PICKUP",
      PickupStarted: "PICKUP",
      OrderCompleted: "PICKUP",
      CustomerAbandoned: "CUSTOMER",
      ResourceBecameIdle: "LIFECYCLE",
      SimulationCompleted: "LIFECYCLE",
      SimulationBoundReached: "LIFECYCLE",
      SimulationFailed: "LIFECYCLE",
    } as const satisfies Readonly<
      Record<
        DomainEvent["type"],
        Exclude<ReturnType<typeof eventCategory>, "ALL">
      >
    >;

    for (const [type, category] of Object.entries(expectedCategories)) {
      expect(eventCategory(event(1, type as DomainEvent["type"]))).toBe(
        category,
      );
    }
  });
});

describe("event-derived queue history and chart", () => {
  it("tracks lengths and peaks, and applies every event once", () => {
    const events = [
      queueEvent(1, "ordering", 1),
      queueEvent(2, "kitchen", 4),
      queueEvent(3, "kitchen", 2),
      event(4, "SimulationPaused"),
    ];
    const history = extendQueueHistory(EMPTY, events);
    expect(history.peaks).toEqual([1, 4, 0]);
    expect(history.points.at(-1)?.lengths).toEqual([1, 2, 0]);
    expect(history.latestAt).toBe(4_000);
    expect(extendQueueHistory(history, events)).toBe(history);
  });

  it.each<[string, QueueHistory]>([
    ["no events", EMPTY],
    ["one event", extendQueueHistory(EMPTY, [queueEvent(1, "pickup", 1)])],
    [
      "large queues",
      extendQueueHistory(EMPTY, [queueEvent(1, "ordering", 50_000)]),
    ],
  ])("builds finite coordinates for %s", (_, history) => {
    const { series } = buildQueueChartGeometry(history);
    expect(series).toHaveLength(3);
    expect(series.join(" ")).not.toMatch(/NaN|Infinity/);
  });

  it("keeps a peak that shares a pixel column with thousands of events", () => {
    const history = extendQueueHistory(
      EMPTY,
      Array.from({ length: 20_000 }, (_, index) =>
        queueEvent(index + 1, "kitchen", index === 9_999 ? 7 : index % 2),
      ),
    );
    const geometry = buildQueueChartGeometry(history);
    const points = (geometry.series[1] ?? "").split(" ");
    expect(geometry.maximumQueue).toBe(7);
    expect(points.length).toBeLessThan(geometry.width * 4);
    expect(points.some((point) => point.endsWith(`,${geometry.plotTop}`))).toBe(
      true,
    );
  });

  it("renders an accessible textual summary", () => {
    render(
      <QueueHistoryChart
        history={extendQueueHistory(EMPTY, [queueEvent(1, "kitchen", 3)])}
      />,
    );
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain(
      "Peaks so far are 0, 3, 0",
    );
    expect(screen.getByTestId("kitchen-queue-peak").textContent).toBe("3");
  });
});
