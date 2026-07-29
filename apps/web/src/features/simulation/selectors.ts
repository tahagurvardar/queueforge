import type {
  CustomerState,
  DomainEvent,
  DomainEventType,
  ResourceType,
  SimulationSnapshot,
} from "@queueforge/sim-core";

export const QUEUE_PREVIEW_LIMIT = 5;

export type StageId = "ordering" | "kitchen" | "pickup";
export type EventFilter =
  "ALL" | "CUSTOMER" | "ORDERING" | "KITCHEN" | "PICKUP" | "LIFECYCLE";

export interface QueueEntityProjection {
  readonly entityId: string;
  readonly label: string;
  readonly detail: string | null;
  readonly waitingMs: number | null;
}

export interface ResourceProjection {
  readonly resourceId: string;
  readonly entityId: string | null;
  readonly state: "IDLE" | "BUSY";
  readonly busyMs: number | null;
  readonly detail: string | null;
}

export interface StageProjection {
  readonly id: StageId;
  readonly label: string;
  readonly queueCount: number;
  readonly busyCount: number;
  readonly idleCount: number;
  readonly totalResources: number;
  readonly assignments: readonly ResourceProjection[];
  readonly queuePreview: readonly QueueEntityProjection[];
  readonly hiddenQueueCount: number;
  readonly longestWaitMs: number | null;
}

const STAGES = [
  {
    id: "ordering",
    label: "Ordering",
    resourceType: "ORDER_STATION",
  },
  {
    id: "kitchen",
    label: "Kitchen",
    resourceType: "KITCHEN_WORKER",
  },
  {
    id: "pickup",
    label: "Pickup",
    resourceType: "PICKUP_STATION",
  },
] as const satisfies readonly {
  readonly id: StageId;
  readonly label: string;
  readonly resourceType: ResourceType;
}[];

function safeElapsed(now: number, startedAt: number | null): number | null {
  return startedAt === null ? null : Math.max(0, now - startedAt);
}

function queueEntry(
  snapshot: SimulationSnapshot,
  stage: StageId,
  entityId: string,
): QueueEntityProjection {
  if (stage === "ordering") {
    const customer = snapshot.customers.find(
      (candidate) => candidate.customerId === entityId,
    );
    return {
      entityId,
      label: "Customer",
      detail: null,
      waitingMs: safeElapsed(snapshot.simulatedAt, customer?.arrivedAt ?? null),
    };
  }
  const order = snapshot.orders.find(
    (candidate) => candidate.orderId === entityId,
  );
  if (stage === "kitchen") {
    return {
      entityId,
      label: "Order",
      detail:
        order === undefined
          ? null
          : `${order.complexity.toLowerCase()} · estimated ${formatDuration(order.estimatedWorkMs)}`,
      waitingMs: safeElapsed(snapshot.simulatedAt, order?.createdAt ?? null),
    };
  }
  return {
    entityId,
    label: "Order",
    detail: order === undefined ? null : order.complexity.toLowerCase(),
    waitingMs: safeElapsed(snapshot.simulatedAt, order?.readyAt ?? null),
  };
}

function resourceDetail(
  snapshot: SimulationSnapshot,
  resourceType: ResourceType,
  entityId: string | null,
): string | null {
  if (entityId === null || resourceType === "ORDER_STATION") {
    return null;
  }
  const order = snapshot.orders.find(
    (candidate) => candidate.orderId === entityId,
  );
  return order === undefined ? null : order.complexity.toLowerCase();
}

export function projectStages(
  snapshot: SimulationSnapshot,
): readonly StageProjection[] {
  return STAGES.map((stage) => {
    const resources = snapshot.resources.filter(
      (resource) => resource.resourceType === stage.resourceType,
    );
    const busyCount = resources.filter(
      (resource) => resource.state === "BUSY",
    ).length;
    const allQueueEntries = snapshot.queues[stage.id].map((entityId) =>
      queueEntry(snapshot, stage.id, entityId),
    );
    const waitValues = allQueueEntries
      .map((entry) => entry.waitingMs)
      .filter((value): value is number => value !== null);
    return {
      id: stage.id,
      label: stage.label,
      queueCount: allQueueEntries.length,
      busyCount,
      idleCount: resources.length - busyCount,
      totalResources: resources.length,
      assignments: resources.map((resource) => ({
        resourceId: resource.resourceId,
        entityId: resource.currentEntityId,
        state: resource.state,
        busyMs:
          resource.state === "BUSY"
            ? safeElapsed(snapshot.simulatedAt, resource.busySince)
            : null,
        detail: resourceDetail(
          snapshot,
          resource.resourceType,
          resource.currentEntityId,
        ),
      })),
      queuePreview: allQueueEntries.slice(0, QUEUE_PREVIEW_LIMIT),
      hiddenQueueCount: Math.max(
        0,
        allQueueEntries.length - QUEUE_PREVIEW_LIMIT,
      ),
      longestWaitMs: waitValues.length === 0 ? null : Math.max(...waitValues),
    };
  });
}

export function projectCustomerProgress(snapshot: SimulationSnapshot): {
  readonly completed: number;
  readonly abandoned: number;
  readonly total: number;
} {
  return {
    completed: snapshot.customers.filter(
      (customer) => customer.state === "COMPLETED",
    ).length,
    abandoned: snapshot.customers.filter(
      (customer) => customer.state === "ABANDONED",
    ).length,
    total: snapshot.customers.length,
  };
}

export type CustomerFlowCounts = Readonly<
  Record<
    | "scheduled"
    | "waitingToOrder"
    | "ordering"
    | "waitingForOrder"
    | "pickingUp"
    | "completed"
    | "abandoned",
    number
  >
>;

const CUSTOMER_FLOW_KEYS: Readonly<
  Partial<Record<CustomerState, keyof CustomerFlowCounts>>
> = {
  SCHEDULED: "scheduled",
  WAITING_TO_ORDER: "waitingToOrder",
  ORDERING: "ordering",
  WAITING_FOR_ORDER: "waitingForOrder",
  PICKING_UP: "pickingUp",
  COMPLETED: "completed",
  ABANDONED: "abandoned",
};

export function projectCustomerFlow(
  snapshot: SimulationSnapshot,
): CustomerFlowCounts {
  const counts: Record<keyof CustomerFlowCounts, number> = {
    scheduled: 0,
    waitingToOrder: 0,
    ordering: 0,
    waitingForOrder: 0,
    pickingUp: 0,
    completed: 0,
    abandoned: 0,
  };
  for (const customer of snapshot.customers) {
    const key = CUSTOMER_FLOW_KEYS[customer.state];
    if (key !== undefined) {
      counts[key] += 1;
    }
  }
  return Object.freeze(counts);
}

export function formatSimulatedTime(milliseconds: number): string {
  const totalSeconds = Math.floor(milliseconds / 1_000);
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

export function formatDuration(milliseconds: number): string {
  if (milliseconds === 0) {
    return "0s";
  }
  const minutes = milliseconds / 60_000;
  return minutes < 1
    ? `${Number((milliseconds / 1_000).toFixed(1))}s`
    : `${Number(minutes.toFixed(1))}m`;
}

const EVENT_LABELS: Readonly<Record<DomainEventType, string>> = {
  SimulationInitialised: "Simulation initialised",
  SimulationStarted: "Run started",
  SimulationPaused: "Run paused",
  SimulationResumed: "Run resumed",
  SimulationStopped: "Run stopped",
  CustomerArrivalScheduled: "Customer arrival scheduled",
  CustomerArrived: "Customer arrived",
  CustomerJoinedOrderQueue: "Customer joined ordering queue",
  OrderTakingStarted: "Order taking started",
  OrderAccepted: "Order accepted",
  OrderJoinedKitchenQueue: "Order joined kitchen queue",
  PreparationStarted: "Preparation started",
  PreparationCompleted: "Preparation completed",
  OrderJoinedPickupQueue: "Order joined pickup queue",
  PickupStarted: "Pickup started",
  OrderCompleted: "Order completed",
  CustomerAbandoned: "Customer abandoned queue",
  ResourceBecameIdle: "Resource became idle",
  SimulationCompleted: "Simulation completed",
  SimulationBoundReached: "Safety bound reached",
  SimulationFailed: "Simulation failed",
};

const EVENT_CATEGORIES: Readonly<
  Record<DomainEventType, Exclude<EventFilter, "ALL">>
> = {
  SimulationInitialised: "LIFECYCLE",
  SimulationStarted: "LIFECYCLE",
  SimulationPaused: "LIFECYCLE",
  SimulationResumed: "LIFECYCLE",
  SimulationStopped: "LIFECYCLE",
  SimulationCompleted: "LIFECYCLE",
  SimulationBoundReached: "LIFECYCLE",
  SimulationFailed: "LIFECYCLE",
  CustomerArrivalScheduled: "CUSTOMER",
  CustomerArrived: "CUSTOMER",
  CustomerAbandoned: "CUSTOMER",
  CustomerJoinedOrderQueue: "ORDERING",
  OrderTakingStarted: "ORDERING",
  OrderAccepted: "ORDERING",
  OrderJoinedKitchenQueue: "KITCHEN",
  PreparationStarted: "KITCHEN",
  PreparationCompleted: "KITCHEN",
  OrderJoinedPickupQueue: "PICKUP",
  PickupStarted: "PICKUP",
  OrderCompleted: "PICKUP",
  ResourceBecameIdle: "LIFECYCLE",
};

export function eventCategory(event: DomainEvent): Exclude<EventFilter, "ALL"> {
  return EVENT_CATEGORIES[event.type];
}

export function filterRecentEvents(
  events: readonly DomainEvent[],
  filter: EventFilter,
): readonly DomainEvent[] {
  return filter === "ALL"
    ? events
    : events.filter((event) => eventCategory(event) === filter);
}

function safePayloadDetail(event: DomainEvent): string | null {
  const detailKeys = [
    "complexity",
    "reason",
    "strategy",
    "resourceType",
  ] as const;
  for (const key of detailKeys) {
    const value = event.payload[key];
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      return `${key.replace(/([A-Z])/g, " $1").toLowerCase()}: ${String(value).slice(0, 80)}`;
    }
  }
  return null;
}

export function describeEvent(event: DomainEvent): {
  readonly label: string;
  readonly entityId: string | null;
  readonly detail: string | null;
} {
  const entityKeys = ["customerId", "orderId", "resourceId"] as const;
  const entityId =
    entityKeys
      .map((key) => event.payload[key])
      .find((value): value is string => typeof value === "string") ?? null;
  return {
    label: EVENT_LABELS[event.type],
    entityId,
    detail: safePayloadDetail(event),
  };
}
