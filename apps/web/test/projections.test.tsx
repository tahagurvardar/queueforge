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
  PROJECTION_HISTORY_LIMIT,
  appendProjectionSample,
  buildQueueChartGeometry,
  type ProjectionSample,
} from "../src/features/simulation/projection-history";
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

function sample(simulatedAt: number, orderingQueue = 0): ProjectionSample {
  return {
    simulatedAt,
    orderingQueue,
    kitchenQueue: orderingQueue + 1,
    pickupQueue: orderingQueue + 2,
    completed: 0,
    abandoned: 0,
    latestEventSequence: simulatedAt,
    stateDigest: `qf-${String(simulatedAt).padStart(16, "0")}`,
  };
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

describe("bounded projection history and chart", () => {
  it("suppresses duplicates and older times, preserves monotonic order, and trims", () => {
    let history: readonly ProjectionSample[] = [];
    history = appendProjectionSample(history, sample(1));
    const unchanged = appendProjectionSample(history, sample(1));
    expect(unchanged).toBe(history);
    expect(appendProjectionSample(history, sample(0))).toBe(history);
    history = appendProjectionSample(history, sample(2), 2);
    history = appendProjectionSample(history, sample(3), 2);
    expect(history.map((item) => item.simulatedAt)).toEqual([2, 3]);
  });

  it("retains legitimate same-time changes and caps the real history at 160 newest samples", () => {
    const first = sample(1);
    const sameTimeChange = {
      ...sample(1),
      kitchenQueue: 9,
      latestEventSequence: 2,
      stateDigest: "qf-0000000000000002",
    };
    let history = appendProjectionSample([first], sameTimeChange);
    expect(history).toHaveLength(2);

    history = [];
    for (let index = 0; index < PROJECTION_HISTORY_LIMIT + 5; index += 1) {
      history = appendProjectionSample(history, sample(index));
    }
    expect(history).toHaveLength(PROJECTION_HISTORY_LIMIT);
    expect(history[0]?.simulatedAt).toBe(5);
    expect(history.at(-1)?.simulatedAt).toBe(PROJECTION_HISTORY_LIMIT + 4);
  });

  it.each([
    ["zero", []],
    ["one", [sample(0)]],
    [
      "all-zero",
      [
        { ...sample(0), kitchenQueue: 0, pickupQueue: 0 },
        { ...sample(10), kitchenQueue: 0, pickupQueue: 0 },
      ],
    ],
    ["large", [sample(0, 10_000), sample(10, 50_000)]],
  ] as const)("builds finite SVG coordinates for %s points", (_, history) => {
    const geometry = buildQueueChartGeometry(history);
    const coordinates = [
      geometry.orderingPoints,
      geometry.kitchenPoints,
      geometry.pickupPoints,
    ].join(" ");
    expect(coordinates).not.toMatch(/NaN|Infinity/);
  });

  it("renders an accessible textual summary and finite chart series", () => {
    const history = [sample(0), sample(10, 4)];
    const { container } = render(<QueueHistoryChart history={history} />);

    expect(screen.getByRole("img").getAttribute("aria-label")).toContain(
      "Maximum observed",
    );
    expect(screen.getByText(/Bounded UI projection history/)).toBeTruthy();
    for (const polyline of container.querySelectorAll("polyline")) {
      expect(polyline.getAttribute("points")).not.toMatch(/NaN|Infinity/);
    }
  });

  it("builds finite chart geometry for identical timestamps at the history cap", () => {
    const history = Array.from(
      { length: PROJECTION_HISTORY_LIMIT },
      (_, index) => ({
        ...sample(100, index),
        latestEventSequence: index,
        stateDigest: `qf-${index.toString(16).padStart(16, "0")}`,
      }),
    );
    const geometry = buildQueueChartGeometry(history);

    expect(
      [
        geometry.orderingPoints,
        geometry.kitchenPoints,
        geometry.pickupPoints,
      ].join(" "),
    ).not.toMatch(/NaN|Infinity/);
  });
});
