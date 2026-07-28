export const ENGINE_VERSION = "1.0.1";
export const EVENT_SCHEMA_VERSION = 1;
export const SCENARIO_SCHEMA_VERSION = 1;

export type KitchenStrategy = "FIFO" | "SEPT_AGING";
export type Complexity = "SIMPLE" | "STANDARD" | "COMPLEX";
export type CustomerState =
  | "SCHEDULED"
  | "ARRIVED"
  | "WAITING_TO_ORDER"
  | "ORDERING"
  | "WAITING_FOR_ORDER"
  | "PICKING_UP"
  | "COMPLETED"
  | "ABANDONED";
export type OrderState =
  | "CREATED"
  | "QUEUED_FOR_PREPARATION"
  | "PREPARING"
  | "READY"
  | "PICKING_UP"
  | "COMPLETED";
export type ResourceType =
  "ORDER_STATION" | "KITCHEN_WORKER" | "PICKUP_STATION";
export type ResourceState = "IDLE" | "BUSY";
export type SimulationStatus =
  "READY" | "RUNNING" | "PAUSED" | "COMPLETED" | "STOPPED" | "FAILED";
export type TerminationReason =
  "COMPLETED" | "MANUAL_STOP" | "EVENT_LIMIT" | "TIME_LIMIT" | "FAILED";

export interface Range {
  readonly min: number;
  readonly max: number;
}

export interface ComplexityDefinition {
  readonly probability: number;
  readonly estimatedWorkMs: number;
  readonly actualVariation: number;
  readonly orderTakingMs: Range;
}

export interface ScenarioConfig {
  readonly schemaVersion: 1;
  readonly name: string;
  readonly seed: string | number;
  readonly arrival: {
    readonly ratePerHour: number;
    readonly horizonMs: number;
    readonly maxCustomers: number;
  };
  readonly resources: {
    readonly orderStations: number;
    readonly kitchenWorkers: number;
    readonly pickupStations: number;
  };
  readonly complexity: Readonly<Record<Complexity, ComplexityDefinition>>;
  readonly patienceMs: Range;
  readonly pickupMs: Range;
  readonly kitchenStrategy: KitchenStrategy;
  readonly ageing: {
    readonly maxWaitMs: number;
  };
  readonly safety: {
    readonly maxEvents: number;
    readonly maxSimulatedTimeMs: number;
  };
}

export interface WorkloadCustomer {
  readonly customerId: string;
  readonly scheduledArrivalAt: number;
  readonly complexity: Complexity;
  readonly estimatedWorkMs: number;
  readonly actualWorkMs: number;
  readonly orderTakingMs: number;
  readonly pickupMs: number;
  readonly orderPatienceMs: number;
}

export interface WorkloadPlan {
  readonly schemaVersion: 1;
  readonly seed: number;
  readonly horizonMs: number;
  readonly customers: readonly WorkloadCustomer[];
  readonly digest: string;
}

export interface Customer {
  readonly customerId: string;
  readonly scheduledArrivalAt: number;
  arrivedAt: number | null;
  readonly orderPatienceMs: number;
  state: CustomerState;
  orderId: string | null;
  orderTakingStartedAt: number | null;
  completedAt: number | null;
}

export interface Order {
  readonly orderId: string;
  readonly customerId: string;
  readonly complexity: Complexity;
  readonly estimatedWorkMs: number;
  readonly actualWorkMs: number;
  readonly pickupMs: number;
  readonly createdAt: number;
  preparationStartedAt: number | null;
  readyAt: number | null;
  pickupStartedAt: number | null;
  completedAt: number | null;
  state: OrderState;
}

export interface Resource {
  readonly resourceId: string;
  readonly resourceType: ResourceType;
  state: ResourceState;
  currentEntityId: string | null;
  busySince: number | null;
  accumulatedBusyMs: number;
}

export type DomainEventType =
  | "SimulationInitialised"
  | "SimulationStarted"
  | "SimulationPaused"
  | "SimulationResumed"
  | "SimulationStopped"
  | "CustomerArrivalScheduled"
  | "CustomerArrived"
  | "CustomerJoinedOrderQueue"
  | "OrderTakingStarted"
  | "OrderAccepted"
  | "OrderJoinedKitchenQueue"
  | "PreparationStarted"
  | "PreparationCompleted"
  | "OrderJoinedPickupQueue"
  | "PickupStarted"
  | "OrderCompleted"
  | "CustomerAbandoned"
  | "ResourceBecameIdle"
  | "SimulationCompleted"
  | "SimulationBoundReached"
  | "SimulationFailed";

export interface DomainEvent<
  TType extends DomainEventType = DomainEventType,
  TPayload extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly eventId: string;
  readonly runId: string;
  readonly type: TType;
  readonly simulatedAt: number;
  readonly sequence: number;
  readonly schemaVersion: 1;
  readonly payload: Readonly<TPayload>;
}

export interface QueueMetric {
  readonly averageLength: number;
  readonly maximumLength: number;
  readonly nonEmptyRatio: number;
}

export interface WaitMetric {
  readonly meanMs: number;
  readonly maximumMs: number;
  readonly p95Ms: number;
  readonly observations: number;
}

export interface SimulationMetrics {
  readonly completedCustomers: number;
  readonly abandonedCustomers: number;
  readonly arrivedCustomers: number;
  readonly abandonmentRate: number;
  readonly throughputPerHour: number;
  readonly orderWait: WaitMetric;
  readonly kitchenWait: WaitMetric;
  readonly pickupWait: WaitMetric;
  readonly preparationDuration: WaitMetric;
  readonly leadTime: WaitMetric;
  readonly kitchenWaitByComplexity: Readonly<Record<Complexity, WaitMetric>>;
  readonly ordersOverAgeingThreshold: number;
  readonly queue: {
    readonly ordering: QueueMetric;
    readonly kitchen: QueueMetric;
    readonly pickup: QueueMetric;
  };
  readonly utilisation: Readonly<Record<ResourceType, number>>;
  readonly bottleneckCandidate: ResourceType | null;
}

export interface SimulationSnapshot {
  readonly runId: string;
  readonly status: SimulationStatus;
  readonly simulatedAt: number;
  readonly processedScheduledEvents: number;
  readonly pendingScheduledEvents: number;
  readonly queues: {
    readonly ordering: readonly string[];
    readonly kitchen: readonly string[];
    readonly pickup: readonly string[];
  };
  readonly customers: readonly Readonly<Customer>[];
  readonly orders: readonly Readonly<Order>[];
  readonly resources: readonly Readonly<Resource>[];
  readonly latestEventSequence: number;
  readonly stateDigest: string;
}

export interface SimulationSummary {
  readonly runId: string;
  readonly engineVersion: string;
  readonly status: SimulationStatus;
  readonly terminationReason: TerminationReason | null;
  readonly isComplete: boolean;
  readonly simulatedDurationMs: number;
  readonly strategy: KitchenStrategy;
  readonly workloadDigest: string;
  readonly eventDigest: string;
  readonly operationalEventDigest: string;
  readonly finalStateDigest: string;
  readonly processedScheduledEvents: number;
  readonly emittedEventCount: number;
  readonly metrics: SimulationMetrics;
}

export interface AdvanceResult {
  readonly processed: number;
  readonly status: SimulationStatus;
  readonly simulatedAt: number;
}

export interface Simulation {
  readonly runId: string;
  readonly config: ScenarioConfig;
  readonly workload: WorkloadPlan;
  readonly strategy: KitchenStrategy;
  start(): void;
  pause(): void;
  resume(): void;
  step(): AdvanceResult;
  advance(maxEvents?: number): AdvanceResult;
  runToCompletion(): SimulationSummary;
  stop(): void;
  reset(): void;
  getEvents(): readonly DomainEvent[];
  getSnapshot(): SimulationSnapshot;
  getSummary(): SimulationSummary;
}

export interface ComparisonResult {
  readonly workloadDigest: string;
  readonly fifo: SimulationSummary;
  readonly septAging: SimulationSummary;
}
