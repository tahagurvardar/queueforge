import type {
  DomainEvent,
  ResourceType,
  SimulationSnapshot,
} from "@queueforge/sim-core";

export interface StageProjection {
  readonly id: "ordering" | "kitchen" | "pickup";
  readonly label: string;
  readonly queueCount: number;
  readonly busyCount: number;
  readonly idleCount: number;
  readonly totalResources: number;
  readonly assignments: readonly {
    readonly resourceId: string;
    readonly entityId: string | null;
    readonly state: "IDLE" | "BUSY";
  }[];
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
  readonly id: StageProjection["id"];
  readonly label: string;
  readonly resourceType: ResourceType;
}[];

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
    return {
      id: stage.id,
      label: stage.label,
      queueCount: snapshot.queues[stage.id].length,
      busyCount,
      idleCount: resources.length - busyCount,
      totalResources: resources.length,
      assignments: resources.map((resource) => ({
        resourceId: resource.resourceId,
        entityId: resource.currentEntityId,
        state: resource.state,
      })),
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

export function formatSimulatedTime(milliseconds: number): string {
  const totalSeconds = Math.floor(milliseconds / 1_000);
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

const EVENT_LABELS: Readonly<Record<string, string>> = {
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

export function describeEvent(event: DomainEvent): {
  readonly label: string;
  readonly entityId: string | null;
} {
  const entityKeys = ["customerId", "orderId", "resourceId"] as const;
  const entityId =
    entityKeys
      .map((key) => event.payload[key])
      .find((value): value is string => typeof value === "string") ?? null;
  return {
    label: EVENT_LABELS[event.type] ?? event.type,
    entityId,
  };
}
