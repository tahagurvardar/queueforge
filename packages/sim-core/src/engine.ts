import { digest } from "./digest.js";
import {
  InvariantError,
  InvalidCommandError,
  QueueForgeError,
} from "./errors.js";
import { calculateMetrics } from "./metrics.js";
import { PriorityQueue } from "./priority-queue.js";
import { transitionCustomer, transitionOrder } from "./state-machines.js";
import { selectKitchenOrder, type QueuedOrder } from "./strategies.js";
import {
  ENGINE_VERSION,
  EVENT_SCHEMA_VERSION,
  type AdvanceResult,
  type Customer,
  type DomainEvent,
  type DomainEventType,
  type KitchenStrategy,
  type Order,
  type Resource,
  type ResourceType,
  type ScenarioConfig,
  type Simulation,
  type SimulationSnapshot,
  type SimulationStatus,
  type SimulationSummary,
  type TerminationReason,
  type WorkloadCustomer,
  type WorkloadPlan,
} from "./types.js";
import { validateScenario, validateWorkload } from "./validation.js";
import { generateWorkload } from "./workload.js";

type ScheduledEventType =
  | "ARRIVAL"
  | "PATIENCE_EXPIRED"
  | "ORDER_TAKING_COMPLETED"
  | "PREPARATION_COMPLETED"
  | "PICKUP_COMPLETED";

interface ScheduledEvent {
  readonly type: ScheduledEventType;
  readonly at: number;
  readonly precedence: number;
  readonly sequence: number;
  readonly entityId: string;
  readonly resourceId?: string;
}

/** Workload position, shared by a customer and that customer's order. */
interface Positioned {
  readonly position: number;
}

interface QueuedCustomer extends Positioned {
  readonly customerId: string;
  readonly enqueuedAt: number;
  readonly sequence: number;
}

interface QueuedKitchenOrder extends QueuedOrder, Positioned {}

interface QueuedPickup extends Positioned {
  readonly orderId: string;
  readonly enqueuedAt: number;
  readonly sequence: number;
}

const SCHEDULED_PRECEDENCE: Readonly<Record<ScheduledEventType, number>> = {
  ORDER_TAKING_COMPLETED: 10,
  PREPARATION_COMPLETED: 10,
  PICKUP_COMPLETED: 10,
  ARRIVAL: 20,
  PATIENCE_EXPIRED: 30,
};

const NON_OPERATIONAL_EVENTS = new Set<DomainEventType>([
  "SimulationStarted",
  "SimulationPaused",
  "SimulationResumed",
]);

function compareScheduled(left: ScheduledEvent, right: ScheduledEvent): number {
  return (
    left.at - right.at ||
    left.precedence - right.precedence ||
    left.sequence - right.sequence
  );
}

function createResources(
  resourceType: ResourceType,
  count: number,
): Resource[] {
  const prefix: Record<ResourceType, string> = {
    ORDER_STATION: "order-station",
    KITCHEN_WORKER: "kitchen-worker",
    PICKUP_STATION: "pickup-station",
  };
  return Array.from({ length: count }, (_, index) => ({
    resourceId: `${prefix[resourceType]}-${index + 1}`,
    resourceType,
    state: "IDLE" as const,
    currentEntityId: null,
    busySince: null,
    accumulatedBusyMs: 0,
  }));
}

function copyCustomer(customer: Customer): Readonly<Customer> {
  return Object.freeze({ ...customer });
}

function copyOrder(order: Order): Readonly<Order> {
  return Object.freeze({ ...order });
}

function copyResource(resource: Resource): Readonly<Resource> {
  return Object.freeze({ ...resource });
}

class DeterministicSimulation implements Simulation {
  public readonly runId: string;
  public readonly config: ScenarioConfig;
  public readonly workload: WorkloadPlan;
  public readonly strategy: KitchenStrategy;

  private status: SimulationStatus = "READY";
  private terminationReason: TerminationReason | null = null;
  private simulatedAt = 0;
  private processedScheduledEvents = 0;
  private scheduledSequence = 0;
  private queueSequence = 0;
  private eventSequence = 0;
  private readonly scheduler = new PriorityQueue<ScheduledEvent>(
    compareScheduled,
  );
  private readonly events: DomainEvent[] = [];
  private readonly customers = new Map<string, Customer>();
  private readonly orders = new Map<string, Order>();
  private resources: Resource[] = [];
  private readonly orderingQueue: QueuedCustomer[] = [];
  private readonly kitchenQueue: QueuedKitchenOrder[] = [];
  private readonly pickupQueue: QueuedPickup[] = [];
  private readonly workloadByCustomer = new Map<string, WorkloadCustomer>();
  private readonly positions = new Map<string, number>();
  // Entities by workload position, plus the invariant pass that last saw each
  // position in a queue. They make membership checks constant-time.
  private customersByPosition: Customer[] = [];
  private ordersByPosition: (Order | undefined)[] = [];
  private invariantPass = 0;
  private orderingSeen = new Uint32Array(0);
  private kitchenSeen = new Uint32Array(0);
  private pickupSeen = new Uint32Array(0);

  public constructor(
    inputConfig: ScenarioConfig,
    inputWorkload: WorkloadPlan,
    strategy: KitchenStrategy,
  ) {
    this.config = validateScenario(inputConfig);
    this.workload = validateWorkload(inputWorkload, this.config);
    if (strategy !== "FIFO" && strategy !== "SEPT_AGING") {
      throw new QueueForgeError(
        "INVALID_CONFIGURATION",
        `Unsupported kitchen strategy: ${String(strategy)}.`,
      );
    }
    this.strategy = strategy;
    this.runId = digest({
      engineVersion: ENGINE_VERSION,
      config: this.config,
      workloadDigest: this.workload.digest,
      strategy,
    });
    this.initialise();
  }

  public start(): void {
    this.requireStatus("START", ["READY"]);
    this.status = "RUNNING";
    this.emit("SimulationStarted", { strategy: this.strategy });
  }

  public pause(): void {
    this.requireStatus("PAUSE", ["RUNNING"]);
    this.status = "PAUSED";
    this.emit("SimulationPaused", {});
  }

  public resume(): void {
    this.requireStatus("RESUME", ["PAUSED"]);
    this.status = "RUNNING";
    this.emit("SimulationResumed", {});
  }

  public step(): AdvanceResult {
    this.requireStatus("STEP", ["PAUSED"]);
    const processed = this.processOne();
    return {
      processed,
      status: this.status,
      simulatedAt: this.simulatedAt,
    };
  }

  public advance(maxEvents = 100): AdvanceResult {
    this.requireStatus("ADVANCE", ["RUNNING"]);
    if (!Number.isInteger(maxEvents) || maxEvents < 1 || maxEvents > 10_000) {
      throw new QueueForgeError(
        "INVALID_COMMAND",
        "advance(maxEvents) requires an integer between 1 and 10,000.",
      );
    }
    let processed = 0;
    while (this.status === "RUNNING" && processed < maxEvents) {
      const change = this.processOne();
      processed += change;
      if (change === 0) {
        break;
      }
    }
    return {
      processed,
      status: this.status,
      simulatedAt: this.simulatedAt,
    };
  }

  public runToCompletion(): SimulationSummary {
    if (this.status === "READY") {
      this.start();
    } else if (this.status === "PAUSED") {
      this.resume();
    } else if (this.status !== "RUNNING") {
      return this.getSummary();
    }
    while (this.status === "RUNNING") {
      this.advance(1_000);
    }
    return this.getSummary();
  }

  public stop(): void {
    this.requireStatus("STOP", ["RUNNING", "PAUSED"]);
    this.releaseAllResources();
    this.status = "STOPPED";
    this.terminationReason = "MANUAL_STOP";
    this.emit("SimulationStopped", { reason: "MANUAL_STOP" });
  }

  public reset(): void {
    this.initialise();
  }

  public getEvents(): readonly DomainEvent[] {
    return Object.freeze([...this.events]);
  }

  public getSnapshot(): SimulationSnapshot {
    const base = {
      runId: this.runId,
      status: this.status,
      simulatedAt: this.simulatedAt,
      processedScheduledEvents: this.processedScheduledEvents,
      pendingScheduledEvents: this.scheduler.size,
      queues: {
        ordering: this.orderingQueue.map((entry) => entry.customerId),
        kitchen: this.kitchenQueue.map((entry) => entry.orderId),
        pickup: this.pickupQueue.map((entry) => entry.orderId),
      },
      customers: [...this.customers.values()].map(copyCustomer),
      orders: [...this.orders.values()].map(copyOrder),
      resources: this.resources.map(copyResource),
      latestEventSequence: this.eventSequence,
    };
    return Object.freeze({
      ...base,
      queues: Object.freeze({
        ordering: Object.freeze(base.queues.ordering),
        kitchen: Object.freeze(base.queues.kitchen),
        pickup: Object.freeze(base.queues.pickup),
      }),
      customers: Object.freeze(base.customers),
      orders: Object.freeze(base.orders),
      resources: Object.freeze(base.resources),
      stateDigest: digest(base),
    });
  }

  public getSummary(): SimulationSummary {
    const snapshot = this.getSnapshot();
    return Object.freeze({
      runId: this.runId,
      engineVersion: ENGINE_VERSION,
      status: this.status,
      terminationReason: this.terminationReason,
      isComplete: this.status === "COMPLETED",
      simulatedDurationMs: this.simulatedAt,
      strategy: this.strategy,
      workloadDigest: this.workload.digest,
      eventDigest: digest(this.events),
      operationalEventDigest: digest(
        this.events
          .filter((event) => !NON_OPERATIONAL_EVENTS.has(event.type))
          .map((event) => ({
            type: event.type,
            simulatedAt: event.simulatedAt,
            schemaVersion: event.schemaVersion,
            payload: event.payload,
          })),
      ),
      finalStateDigest: digest({
        runId: snapshot.runId,
        status: snapshot.status,
        simulatedAt: snapshot.simulatedAt,
        queues: snapshot.queues,
        customers: snapshot.customers,
        orders: snapshot.orders,
        resources: snapshot.resources,
      }),
      processedScheduledEvents: this.processedScheduledEvents,
      emittedEventCount: this.events.length,
      metrics: calculateMetrics(this.events, this.config, this.simulatedAt),
    });
  }

  private initialise(): void {
    this.status = "READY";
    this.terminationReason = null;
    this.simulatedAt = 0;
    this.processedScheduledEvents = 0;
    this.scheduledSequence = 0;
    this.queueSequence = 0;
    this.eventSequence = 0;
    this.scheduler.clear();
    this.events.length = 0;
    this.customers.clear();
    this.orders.clear();
    this.orderingQueue.length = 0;
    this.kitchenQueue.length = 0;
    this.pickupQueue.length = 0;
    this.workloadByCustomer.clear();
    this.positions.clear();
    this.customersByPosition = [];
    this.ordersByPosition = [];
    this.invariantPass = 0;
    const population = this.workload.customers.length;
    this.orderingSeen = new Uint32Array(population);
    this.kitchenSeen = new Uint32Array(population);
    this.pickupSeen = new Uint32Array(population);
    this.resources = [
      ...createResources("ORDER_STATION", this.config.resources.orderStations),
      ...createResources(
        "KITCHEN_WORKER",
        this.config.resources.kitchenWorkers,
      ),
      ...createResources(
        "PICKUP_STATION",
        this.config.resources.pickupStations,
      ),
    ];

    this.emit("SimulationInitialised", {
      engineVersion: ENGINE_VERSION,
      workloadDigest: this.workload.digest,
    });
    for (const workloadCustomer of this.workload.customers) {
      this.workloadByCustomer.set(
        workloadCustomer.customerId,
        workloadCustomer,
      );
      const customer: Customer = {
        customerId: workloadCustomer.customerId,
        scheduledArrivalAt: workloadCustomer.scheduledArrivalAt,
        arrivedAt: null,
        orderPatienceMs: workloadCustomer.orderPatienceMs,
        state: "SCHEDULED",
        orderId: null,
        orderTakingStartedAt: null,
        completedAt: null,
      };
      this.customers.set(customer.customerId, customer);
      this.positions.set(customer.customerId, this.customersByPosition.length);
      this.customersByPosition.push(customer);
      this.schedule(
        "ARRIVAL",
        workloadCustomer.scheduledArrivalAt,
        workloadCustomer.customerId,
      );
      this.emit("CustomerArrivalScheduled", {
        customerId: workloadCustomer.customerId,
        scheduledArrivalAt: workloadCustomer.scheduledArrivalAt,
      });
    }
  }

  private processOne(): number {
    if (this.canCompleteNormally()) {
      this.complete();
      return 0;
    }
    if (this.processedScheduledEvents >= this.config.safety.maxEvents) {
      this.reachBound("EVENT_LIMIT");
      return 0;
    }

    const next = this.scheduler.peek();
    if (next === undefined) {
      this.fail(new InvariantError("No future event can advance the run."));
      return 0;
    }
    if (next.at > this.config.safety.maxSimulatedTimeMs) {
      this.simulatedAt = this.config.safety.maxSimulatedTimeMs;
      this.reachBound("TIME_LIMIT");
      return 0;
    }

    const event = this.scheduler.pop();
    if (event === undefined) {
      this.fail(new InvariantError("The scheduler returned no event."));
      return 0;
    }
    if (event.at < this.simulatedAt) {
      const error = new InvariantError(
        `Scheduled time moved backwards from ${this.simulatedAt} to ${event.at}.`,
      );
      this.fail(error);
      throw error;
    }

    this.simulatedAt = event.at;
    this.processedScheduledEvents += 1;
    try {
      this.handleScheduledEvent(event);
      this.dispatchAll();
      this.assertInvariants();
      if (this.canCompleteNormally()) {
        this.complete();
      }
    } catch (error) {
      const domainError =
        error instanceof Error
          ? error
          : new InvariantError("An unknown engine failure occurred.");
      this.fail(domainError);
      throw domainError;
    }
    return 1;
  }

  private handleScheduledEvent(event: ScheduledEvent): void {
    switch (event.type) {
      case "ARRIVAL":
        this.handleArrival(event.entityId);
        return;
      case "PATIENCE_EXPIRED":
        this.handlePatienceExpired(event.entityId);
        return;
      case "ORDER_TAKING_COMPLETED":
        this.handleOrderTakingCompleted(event.entityId, event.resourceId);
        return;
      case "PREPARATION_COMPLETED":
        this.handlePreparationCompleted(event.entityId, event.resourceId);
        return;
      case "PICKUP_COMPLETED":
        this.handlePickupCompleted(event.entityId, event.resourceId);
        return;
    }
  }

  private handleArrival(customerId: string): void {
    const customer = this.customers.get(customerId);
    if (customer === undefined || customer.state !== "SCHEDULED") {
      return;
    }
    transitionCustomer(customer, "ARRIVED");
    customer.arrivedAt = this.simulatedAt;
    this.emit("CustomerArrived", { customerId });
    transitionCustomer(customer, "WAITING_TO_ORDER");
    this.orderingQueue.push({
      position: this.requirePosition(customerId),
      customerId,
      enqueuedAt: this.simulatedAt,
      sequence: this.nextQueueSequence(),
    });
    this.emit("CustomerJoinedOrderQueue", {
      customerId,
      queue: "ordering",
      queueLength: this.orderingQueue.length,
    });
    this.schedule(
      "PATIENCE_EXPIRED",
      this.simulatedAt + customer.orderPatienceMs,
      customerId,
    );
  }

  private handlePatienceExpired(customerId: string): void {
    const customer = this.customers.get(customerId);
    if (customer === undefined || customer.state !== "WAITING_TO_ORDER") {
      return;
    }
    const queueIndex = this.orderingQueue.findIndex(
      (entry) => entry.customerId === customerId,
    );
    if (queueIndex < 0) {
      throw new InvariantError(
        `${customerId} is waiting but absent from the ordering queue.`,
      );
    }
    this.orderingQueue.splice(queueIndex, 1);
    transitionCustomer(customer, "ABANDONED");
    this.emit("CustomerAbandoned", {
      customerId,
      waitedMs:
        this.simulatedAt - (customer.arrivedAt ?? customer.scheduledArrivalAt),
      queue: "ordering",
      queueLength: this.orderingQueue.length,
    });
  }

  private handleOrderTakingCompleted(
    customerId: string,
    resourceId: string | undefined,
  ): void {
    const customer = this.customers.get(customerId);
    const resource = this.findResource(resourceId);
    if (
      customer === undefined ||
      customer.state !== "ORDERING" ||
      resource?.currentEntityId !== customerId
    ) {
      return;
    }
    this.releaseResource(resource);
    transitionCustomer(customer, "WAITING_FOR_ORDER");
    const workloadCustomer = this.requireWorkloadCustomer(customerId);
    const orderId = `order-${customerId.slice("customer-".length)}`;
    const order: Order = {
      orderId,
      customerId,
      complexity: workloadCustomer.complexity,
      estimatedWorkMs: workloadCustomer.estimatedWorkMs,
      actualWorkMs: workloadCustomer.actualWorkMs,
      pickupMs: workloadCustomer.pickupMs,
      createdAt: this.simulatedAt,
      preparationStartedAt: null,
      readyAt: null,
      pickupStartedAt: null,
      completedAt: null,
      state: "CREATED",
    };
    customer.orderId = orderId;
    this.orders.set(orderId, order);
    const position = this.requirePosition(customerId);
    this.ordersByPosition[position] = order;
    this.emit("OrderAccepted", {
      customerId,
      orderId,
      complexity: order.complexity,
    });
    transitionOrder(order, "QUEUED_FOR_PREPARATION");
    this.kitchenQueue.push({
      position,
      orderId,
      enqueuedAt: this.simulatedAt,
      sequence: this.nextQueueSequence(),
    });
    this.emit("OrderJoinedKitchenQueue", {
      customerId,
      orderId,
      complexity: order.complexity,
      queue: "kitchen",
      queueLength: this.kitchenQueue.length,
    });
  }

  private handlePreparationCompleted(
    orderId: string,
    resourceId: string | undefined,
  ): void {
    const order = this.orders.get(orderId);
    const resource = this.findResource(resourceId);
    if (
      order === undefined ||
      order.state !== "PREPARING" ||
      resource?.currentEntityId !== orderId
    ) {
      return;
    }
    this.releaseResource(resource);
    transitionOrder(order, "READY");
    order.readyAt = this.simulatedAt;
    this.emit("PreparationCompleted", {
      customerId: order.customerId,
      orderId,
      complexity: order.complexity,
      durationMs:
        this.simulatedAt - (order.preparationStartedAt ?? this.simulatedAt),
    });
    this.pickupQueue.push({
      position: this.requirePosition(order.customerId),
      orderId,
      enqueuedAt: this.simulatedAt,
      sequence: this.nextQueueSequence(),
    });
    this.emit("OrderJoinedPickupQueue", {
      customerId: order.customerId,
      orderId,
      queue: "pickup",
      queueLength: this.pickupQueue.length,
    });
  }

  private handlePickupCompleted(
    orderId: string,
    resourceId: string | undefined,
  ): void {
    const order = this.orders.get(orderId);
    const resource = this.findResource(resourceId);
    if (
      order === undefined ||
      order.state !== "PICKING_UP" ||
      resource?.currentEntityId !== orderId
    ) {
      return;
    }
    const customer = this.customers.get(order.customerId);
    if (customer === undefined || customer.state !== "PICKING_UP") {
      throw new InvariantError(
        `${order.customerId} is not picking up ${orderId}.`,
      );
    }
    this.releaseResource(resource);
    transitionOrder(order, "COMPLETED");
    transitionCustomer(customer, "COMPLETED");
    order.completedAt = this.simulatedAt;
    customer.completedAt = this.simulatedAt;
    this.emit("OrderCompleted", {
      customerId: customer.customerId,
      orderId,
      complexity: order.complexity,
      leadTimeMs:
        this.simulatedAt - (customer.arrivedAt ?? customer.scheduledArrivalAt),
    });
  }

  private dispatchAll(): void {
    this.dispatchOrdering();
    this.dispatchKitchen();
    this.dispatchPickup();
  }

  private dispatchOrdering(): void {
    for (const resource of this.idleResources("ORDER_STATION")) {
      const entry = this.orderingQueue.shift();
      if (entry === undefined) {
        return;
      }
      const customer = this.customers.get(entry.customerId);
      if (customer === undefined || customer.state !== "WAITING_TO_ORDER") {
        throw new InvariantError(
          `${entry.customerId} cannot start ordering from its current state.`,
        );
      }
      const workloadCustomer = this.requireWorkloadCustomer(entry.customerId);
      transitionCustomer(customer, "ORDERING");
      customer.orderTakingStartedAt = this.simulatedAt;
      this.occupyResource(resource, entry.customerId);
      this.emit("OrderTakingStarted", {
        customerId: entry.customerId,
        resourceId: resource.resourceId,
        waitedMs: this.simulatedAt - entry.enqueuedAt,
        queue: "ordering",
        queueLength: this.orderingQueue.length,
      });
      this.schedule(
        "ORDER_TAKING_COMPLETED",
        this.simulatedAt + workloadCustomer.orderTakingMs,
        entry.customerId,
        resource.resourceId,
      );
    }
  }

  private dispatchKitchen(): void {
    for (const resource of this.idleResources("KITCHEN_WORKER")) {
      const selectedIndex = selectKitchenOrder(
        this.kitchenQueue,
        this.orders,
        this.strategy,
        this.simulatedAt,
        this.config.ageing.maxWaitMs,
      );
      if (selectedIndex < 0) {
        return;
      }
      const selectedEntries = this.kitchenQueue.splice(selectedIndex, 1);
      const entry = selectedEntries[0];
      if (entry === undefined) {
        throw new InvariantError("Kitchen selection returned no order.");
      }
      const order = this.orders.get(entry.orderId);
      if (order === undefined || order.state !== "QUEUED_FOR_PREPARATION") {
        throw new InvariantError(
          `${entry.orderId} cannot start preparation from its current state.`,
        );
      }
      transitionOrder(order, "PREPARING");
      order.preparationStartedAt = this.simulatedAt;
      this.occupyResource(resource, entry.orderId);
      this.emit("PreparationStarted", {
        customerId: order.customerId,
        orderId: order.orderId,
        resourceId: resource.resourceId,
        complexity: order.complexity,
        estimatedWorkMs: order.estimatedWorkMs,
        waitedMs: this.simulatedAt - entry.enqueuedAt,
        queue: "kitchen",
        queueLength: this.kitchenQueue.length,
      });
      this.schedule(
        "PREPARATION_COMPLETED",
        this.simulatedAt + order.actualWorkMs,
        order.orderId,
        resource.resourceId,
      );
    }
  }

  private dispatchPickup(): void {
    for (const resource of this.idleResources("PICKUP_STATION")) {
      const entry = this.pickupQueue.shift();
      if (entry === undefined) {
        return;
      }
      const order = this.orders.get(entry.orderId);
      if (order === undefined || order.state !== "READY") {
        throw new InvariantError(
          `${entry.orderId} cannot start pickup from its current state.`,
        );
      }
      const customer = this.customers.get(order.customerId);
      if (customer === undefined || customer.state !== "WAITING_FOR_ORDER") {
        throw new InvariantError(
          `${order.customerId} cannot start pickup from its current state.`,
        );
      }
      transitionOrder(order, "PICKING_UP");
      transitionCustomer(customer, "PICKING_UP");
      order.pickupStartedAt = this.simulatedAt;
      this.occupyResource(resource, order.orderId);
      this.emit("PickupStarted", {
        customerId: order.customerId,
        orderId: order.orderId,
        resourceId: resource.resourceId,
        waitedMs: this.simulatedAt - entry.enqueuedAt,
        queue: "pickup",
        queueLength: this.pickupQueue.length,
      });
      this.schedule(
        "PICKUP_COMPLETED",
        this.simulatedAt + order.pickupMs,
        order.orderId,
        resource.resourceId,
      );
    }
  }

  private schedule(
    type: ScheduledEventType,
    at: number,
    entityId: string,
    resourceId?: string,
  ): void {
    if (!Number.isSafeInteger(at) || at < this.simulatedAt) {
      throw new InvariantError(`Cannot schedule ${type} at ${at}.`);
    }
    this.scheduledSequence += 1;
    this.scheduler.push({
      type,
      at,
      precedence: SCHEDULED_PRECEDENCE[type],
      sequence: this.scheduledSequence,
      entityId,
      ...(resourceId === undefined ? {} : { resourceId }),
    });
  }

  private nextQueueSequence(): number {
    this.queueSequence += 1;
    return this.queueSequence;
  }

  private emit(
    type: DomainEventType,
    payload: Record<string, unknown>,
    simulatedAt = this.simulatedAt,
  ): void {
    if (
      this.events.length > 0 &&
      simulatedAt < (this.events[this.events.length - 1]?.simulatedAt ?? 0)
    ) {
      throw new InvariantError(
        `Domain event ${type} would move time backwards.`,
      );
    }
    this.eventSequence += 1;
    this.events.push(
      Object.freeze({
        eventId: `event-${this.eventSequence.toString().padStart(8, "0")}`,
        runId: this.runId,
        type,
        simulatedAt,
        sequence: this.eventSequence,
        schemaVersion: EVENT_SCHEMA_VERSION,
        payload: Object.freeze({ ...payload }),
      }),
    );
  }

  private occupyResource(resource: Resource, entityId: string): void {
    if (resource.state !== "IDLE") {
      throw new InvariantError(`${resource.resourceId} is already busy.`);
    }
    resource.state = "BUSY";
    resource.currentEntityId = entityId;
    resource.busySince = this.simulatedAt;
  }

  private releaseResource(resource: Resource): void {
    if (
      resource.state !== "BUSY" ||
      resource.busySince === null ||
      resource.currentEntityId === null
    ) {
      throw new InvariantError(`${resource.resourceId} is not busy.`);
    }
    const busyDurationMs = this.simulatedAt - resource.busySince;
    const completedEntityId = resource.currentEntityId;
    resource.accumulatedBusyMs += busyDurationMs;
    resource.state = "IDLE";
    resource.currentEntityId = null;
    resource.busySince = null;
    this.emit("ResourceBecameIdle", {
      resourceId: resource.resourceId,
      resourceType: resource.resourceType,
      completedEntityId,
      busyDurationMs,
    });
  }

  private releaseAllResources(): void {
    for (const resource of this.resources) {
      if (resource.state === "BUSY") {
        this.releaseResource(resource);
      }
    }
  }

  private idleResources(resourceType: ResourceType): Resource[] {
    return this.resources.filter(
      (resource) =>
        resource.resourceType === resourceType && resource.state === "IDLE",
    );
  }

  private findResource(resourceId: string | undefined): Resource | undefined {
    return resourceId === undefined
      ? undefined
      : this.resources.find((resource) => resource.resourceId === resourceId);
  }

  private requireWorkloadCustomer(customerId: string): WorkloadCustomer {
    const customer = this.workloadByCustomer.get(customerId);
    if (customer === undefined) {
      throw new InvariantError(`No workload entry exists for ${customerId}.`);
    }
    return customer;
  }

  private requirePosition(customerId: string): number {
    const position = this.positions.get(customerId);
    if (position === undefined) {
      throw new InvariantError(`No workload entry exists for ${customerId}.`);
    }
    return position;
  }

  private canCompleteNormally(): boolean {
    // Cheapest conditions first: the customer scan only runs on an idle system.
    return (
      this.orderingQueue.length === 0 &&
      this.kitchenQueue.length === 0 &&
      this.pickupQueue.length === 0 &&
      this.resources.every((resource) => resource.state === "IDLE") &&
      this.customersByPosition.every(
        (customer) =>
          customer.state === "COMPLETED" || customer.state === "ABANDONED",
      )
    );
  }

  private complete(): void {
    this.status = "COMPLETED";
    this.terminationReason = "COMPLETED";
    this.emit("SimulationCompleted", {
      completedCustomers: [...this.customers.values()].filter(
        (customer) => customer.state === "COMPLETED",
      ).length,
      abandonedCustomers: [...this.customers.values()].filter(
        (customer) => customer.state === "ABANDONED",
      ).length,
    });
  }

  private reachBound(reason: "EVENT_LIMIT" | "TIME_LIMIT"): void {
    this.releaseAllResources();
    this.status = "STOPPED";
    this.terminationReason = reason;
    this.emit("SimulationBoundReached", {
      reason,
      processedScheduledEvents: this.processedScheduledEvents,
    });
  }

  private fail(error: Error): void {
    if (this.status === "FAILED") {
      return;
    }
    // Set first: the run must end as FAILED even when its state is too damaged
    // for the resources to be released.
    this.status = "FAILED";
    this.terminationReason = "FAILED";
    try {
      this.releaseAllResources();
    } catch {
      // The original error is the one worth reporting.
    }
    this.emit("SimulationFailed", {
      code:
        error instanceof QueueForgeError ? error.code : "INVARIANT_VIOLATION",
      message: error.message,
    });
  }

  /**
   * Checks the complete state after every event. Each queue entry stamps its
   * workload position with the current pass, so uniqueness and membership need
   * one linear walk instead of one queue scan per entity.
   */
  private assertInvariants(): void {
    this.invariantPass += 1;
    const pass = this.invariantPass;

    for (const resource of this.resources) {
      const isConsistentlyBusy =
        resource.state === "BUSY" &&
        resource.currentEntityId !== null &&
        resource.busySince !== null;
      const isConsistentlyIdle =
        resource.state === "IDLE" &&
        resource.currentEntityId === null &&
        resource.busySince === null;
      if (!isConsistentlyBusy && !isConsistentlyIdle) {
        throw new InvariantError(
          `${resource.resourceId} has inconsistent busy state.`,
        );
      }
      if (resource.state === "BUSY") {
        this.assertBusyResourceEntity(resource);
      }
    }

    for (const entry of this.orderingQueue) {
      const customer = this.customersByPosition[entry.position];
      this.stampQueueEntry(this.orderingSeen, entry.position, "ordering");
      if (
        customer?.customerId !== entry.customerId ||
        customer.state !== "WAITING_TO_ORDER"
      ) {
        throw new InvariantError(
          `${entry.customerId} is stale in the ordering queue.`,
        );
      }
    }
    for (const entry of this.kitchenQueue) {
      const order = this.ordersByPosition[entry.position];
      this.stampQueueEntry(this.kitchenSeen, entry.position, "kitchen");
      if (
        order?.orderId !== entry.orderId ||
        order.state !== "QUEUED_FOR_PREPARATION"
      ) {
        throw new InvariantError(
          `${entry.orderId} is stale in the kitchen queue.`,
        );
      }
    }
    for (const entry of this.pickupQueue) {
      const order = this.ordersByPosition[entry.position];
      this.stampQueueEntry(this.pickupSeen, entry.position, "pickup");
      if (order?.orderId !== entry.orderId || order.state !== "READY") {
        throw new InvariantError(
          `${entry.orderId} is stale in the pickup queue.`,
        );
      }
    }

    for (
      let position = 0;
      position < this.customersByPosition.length;
      position += 1
    ) {
      const customer = this.customersByPosition[position];
      if (customer === undefined) {
        throw new InvariantError(`Workload position ${position} is empty.`);
      }
      const isOrderingQueued = this.orderingSeen[position] === pass;
      if ((customer.state === "WAITING_TO_ORDER") !== isOrderingQueued) {
        throw new InvariantError(
          `${customer.customerId} has an inconsistent ordering-queue location.`,
        );
      }
      if (
        customer.state === "ORDERING" &&
        this.countBusyResources("ORDER_STATION", customer.customerId) !== 1
      ) {
        throw new InvariantError(
          `${customer.customerId} is ordering without exactly one station.`,
        );
      }
      const order = this.ordersByPosition[position];
      if (order === undefined) {
        continue;
      }
      if (
        (order.state === "QUEUED_FOR_PREPARATION") !==
          (this.kitchenSeen[position] === pass) ||
        (order.state === "READY") !== (this.pickupSeen[position] === pass)
      ) {
        throw new InvariantError(
          `${order.orderId} has an inconsistent queue location.`,
        );
      }
      if (
        order.state === "PREPARING" &&
        this.countBusyResources("KITCHEN_WORKER", order.orderId) !== 1
      ) {
        throw new InvariantError(
          `${order.orderId} is preparing without exactly one worker.`,
        );
      }
      if (
        order.state === "PICKING_UP" &&
        this.countBusyResources("PICKUP_STATION", order.orderId) !== 1
      ) {
        throw new InvariantError(
          `${order.orderId} is picking up without exactly one station.`,
        );
      }
    }
  }

  private stampQueueEntry(
    seen: Uint32Array,
    position: number,
    queueName: string,
  ): void {
    if (seen[position] === this.invariantPass) {
      throw new InvariantError(`${queueName} queue contains a duplicate.`);
    }
    seen[position] = this.invariantPass;
  }

  private assertBusyResourceEntity(resource: Resource): void {
    const entityId = resource.currentEntityId;
    const valid =
      entityId !== null &&
      ((resource.resourceType === "ORDER_STATION" &&
        this.customers.get(entityId)?.state === "ORDERING") ||
        (resource.resourceType === "KITCHEN_WORKER" &&
          this.orders.get(entityId)?.state === "PREPARING") ||
        (resource.resourceType === "PICKUP_STATION" &&
          this.orders.get(entityId)?.state === "PICKING_UP"));
    if (!valid) {
      throw new InvariantError(
        `${resource.resourceId} is assigned to an invalid entity.`,
      );
    }
  }

  private countBusyResources(
    resourceType: ResourceType,
    entityId: string,
  ): number {
    let count = 0;
    for (const resource of this.resources) {
      if (
        resource.resourceType === resourceType &&
        resource.state === "BUSY" &&
        resource.currentEntityId === entityId
      ) {
        count += 1;
      }
    }
    return count;
  }

  private requireStatus(
    command: string,
    allowed: readonly SimulationStatus[],
  ): void {
    if (!allowed.includes(this.status)) {
      throw new InvalidCommandError(command, this.status);
    }
  }
}

export function createSimulation(
  config: ScenarioConfig,
  workloadPlan: WorkloadPlan = generateWorkload(config),
  strategy: KitchenStrategy = config.kitchenStrategy,
): Simulation {
  return new DeterministicSimulation(config, workloadPlan, strategy);
}
