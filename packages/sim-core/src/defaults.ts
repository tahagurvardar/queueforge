import { SCENARIO_SCHEMA_VERSION, type ScenarioConfig } from "./types.js";

export const PUBLIC_LIMITS = Object.freeze({
  maxHorizonMs: 480 * 60_000,
  maxCustomers: 300,
  maxResourcesPerStage: 8,
  maxEvents: 20_000,
  maxSimulatedTimeMs: 480 * 60_000 + 4 * 60 * 60_000,
});

export const LOCAL_LIMITS = Object.freeze({
  maxHorizonMs: 1_440 * 60_000,
  maxCustomers: 2_000,
  maxResourcesPerStage: 20,
  maxEvents: 100_000,
  maxSimulatedTimeMs: 2_880 * 60_000,
});

export const DEFAULT_SCENARIO: ScenarioConfig = Object.freeze({
  schemaVersion: SCENARIO_SCHEMA_VERSION,
  name: "Steady lunch",
  seed: "queueforge-demo",
  arrival: Object.freeze({
    ratePerHour: 18,
    horizonMs: 60 * 60_000,
    maxCustomers: 100,
  }),
  resources: Object.freeze({
    orderStations: 2,
    kitchenWorkers: 3,
    pickupStations: 1,
  }),
  complexity: Object.freeze({
    SIMPLE: Object.freeze({
      probability: 0.4,
      estimatedWorkMs: 120_000,
      actualVariation: 0.2,
      orderTakingMs: Object.freeze({ min: 25_000, max: 45_000 }),
    }),
    STANDARD: Object.freeze({
      probability: 0.4,
      estimatedWorkMs: 240_000,
      actualVariation: 0.2,
      orderTakingMs: Object.freeze({ min: 35_000, max: 60_000 }),
    }),
    COMPLEX: Object.freeze({
      probability: 0.2,
      estimatedWorkMs: 420_000,
      actualVariation: 0.2,
      orderTakingMs: Object.freeze({ min: 50_000, max: 90_000 }),
    }),
  }),
  patienceMs: Object.freeze({ min: 120_000, max: 360_000 }),
  pickupMs: Object.freeze({ min: 15_000, max: 35_000 }),
  kitchenStrategy: "FIFO",
  ageing: Object.freeze({ maxWaitMs: 12 * 60_000 }),
  safety: Object.freeze({
    maxEvents: PUBLIC_LIMITS.maxEvents,
    maxSimulatedTimeMs: PUBLIC_LIMITS.maxSimulatedTimeMs,
  }),
});
