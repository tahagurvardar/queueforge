import {
  DEFAULT_SCENARIO,
  digest,
  normalizeSeed,
  type Complexity,
  type ScenarioConfig,
  type WorkloadCustomer,
  type WorkloadPlan,
} from "../src/index.js";

export function makeScenario(
  overrides: {
    readonly name?: string;
    readonly seed?: string | number;
    readonly horizonMs?: number;
    readonly maxCustomers?: number;
    readonly orderStations?: number;
    readonly kitchenWorkers?: number;
    readonly pickupStations?: number;
    readonly strategy?: "FIFO" | "SEPT_AGING";
    readonly maxWaitMs?: number;
    readonly maxEvents?: number;
    readonly maxSimulatedTimeMs?: number;
  } = {},
): ScenarioConfig {
  return {
    ...structuredClone(DEFAULT_SCENARIO),
    name: overrides.name ?? "Test scenario",
    seed: overrides.seed ?? "test-seed",
    arrival: {
      ...DEFAULT_SCENARIO.arrival,
      ratePerHour: 60,
      horizonMs: overrides.horizonMs ?? 1_000,
      maxCustomers: overrides.maxCustomers ?? 10,
    },
    resources: {
      orderStations: overrides.orderStations ?? 1,
      kitchenWorkers: overrides.kitchenWorkers ?? 1,
      pickupStations: overrides.pickupStations ?? 1,
    },
    complexity: {
      SIMPLE: {
        probability: 0.4,
        estimatedWorkMs: 20,
        actualVariation: 0.1,
        orderTakingMs: { min: 5, max: 5 },
      },
      STANDARD: {
        probability: 0.4,
        estimatedWorkMs: 40,
        actualVariation: 0.1,
        orderTakingMs: { min: 5, max: 5 },
      },
      COMPLEX: {
        probability: 0.2,
        estimatedWorkMs: 80,
        actualVariation: 0.1,
        orderTakingMs: { min: 5, max: 5 },
      },
    },
    patienceMs: { min: 100, max: 100 },
    pickupMs: { min: 5, max: 5 },
    kitchenStrategy: overrides.strategy ?? "FIFO",
    ageing: { maxWaitMs: overrides.maxWaitMs ?? 50 },
    safety: {
      maxEvents: overrides.maxEvents ?? 1_000,
      maxSimulatedTimeMs:
        overrides.maxSimulatedTimeMs ??
        Math.max(10_000, overrides.horizonMs ?? 1_000),
    },
  };
}

export function workloadCustomer(
  index: number,
  arrivalAt: number,
  options: {
    readonly complexity?: Complexity;
    readonly estimatedWorkMs?: number;
    readonly actualWorkMs?: number;
    readonly orderTakingMs?: number;
    readonly pickupMs?: number;
    readonly patienceMs?: number;
  } = {},
): WorkloadCustomer {
  const complexity = options.complexity ?? "STANDARD";
  const estimatedDefaults: Record<Complexity, number> = {
    SIMPLE: 20,
    STANDARD: 40,
    COMPLEX: 80,
  };
  return {
    customerId: `customer-${index.toString().padStart(4, "0")}`,
    scheduledArrivalAt: arrivalAt,
    complexity,
    estimatedWorkMs: options.estimatedWorkMs ?? estimatedDefaults[complexity],
    actualWorkMs: options.actualWorkMs ?? estimatedDefaults[complexity],
    orderTakingMs: options.orderTakingMs ?? 5,
    pickupMs: options.pickupMs ?? 5,
    orderPatienceMs: options.patienceMs ?? 100,
  };
}

export function makeWorkload(
  config: ScenarioConfig,
  customers: readonly WorkloadCustomer[],
): WorkloadPlan {
  const content = {
    schemaVersion: 1 as const,
    seed: normalizeSeed(config.seed),
    horizonMs: config.arrival.horizonMs,
    customers,
  };
  return { ...content, digest: digest(content) };
}
