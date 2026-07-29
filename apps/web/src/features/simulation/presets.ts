import {
  DEFAULT_SCENARIO,
  validateScenario,
  type ScenarioConfig,
} from "@queueforge/sim-core";

export type PresetId = "steady-lunch" | "lunch-rush" | "understaffed-kitchen";

export interface SimulationPreset {
  readonly id: PresetId;
  readonly name: string;
  readonly description: string;
  readonly config: ScenarioConfig;
}

function createScenario(
  overrides: Partial<ScenarioConfig> & Pick<ScenarioConfig, "name" | "seed">,
): ScenarioConfig {
  const base = structuredClone(DEFAULT_SCENARIO);
  return validateScenario(
    {
      ...base,
      ...overrides,
      arrival: {
        ...base.arrival,
        ...overrides.arrival,
      },
      resources: {
        ...base.resources,
        ...overrides.resources,
      },
      complexity: {
        ...base.complexity,
        ...overrides.complexity,
      },
      patienceMs: {
        ...base.patienceMs,
        ...overrides.patienceMs,
      },
      pickupMs: {
        ...base.pickupMs,
        ...overrides.pickupMs,
      },
      ageing: {
        ...base.ageing,
        ...overrides.ageing,
      },
      safety: {
        ...base.safety,
        ...overrides.safety,
      },
    },
    "public",
  );
}

export const SIMULATION_PRESETS: readonly SimulationPreset[] = Object.freeze([
  Object.freeze({
    id: "steady-lunch",
    name: "Steady Lunch",
    description:
      "A balanced synthetic service period with enough capacity to keep each stage moving.",
    config: createScenario({
      name: "Steady Lunch",
      seed: "queueforge-phase-2a-steady-lunch",
    }),
  }),
  Object.freeze({
    id: "lunch-rush",
    name: "Lunch Rush",
    description:
      "A denser synthetic arrival pattern using SEPT-with-ageing in the kitchen.",
    config: createScenario({
      name: "Lunch Rush",
      seed: "queueforge-phase-2a-lunch-rush",
      arrival: {
        ratePerHour: 48,
        horizonMs: 60 * 60_000,
        maxCustomers: 120,
      },
      resources: {
        orderStations: 2,
        kitchenWorkers: 2,
        pickupStations: 1,
      },
      kitchenStrategy: "SEPT_AGING",
    }),
  }),
  Object.freeze({
    id: "understaffed-kitchen",
    name: "Understaffed Kitchen",
    description:
      "A bounded synthetic workload with one kitchen worker so the preparation queue becomes visible.",
    config: createScenario({
      name: "Understaffed Kitchen",
      seed: "queueforge-phase-2a-understaffed-kitchen",
      arrival: {
        ratePerHour: 36,
        horizonMs: 60 * 60_000,
        maxCustomers: 100,
      },
      resources: {
        orderStations: 2,
        kitchenWorkers: 1,
        pickupStations: 1,
      },
      kitchenStrategy: "FIFO",
    }),
  }),
]);

export function getPreset(presetId: PresetId): SimulationPreset {
  const preset = SIMULATION_PRESETS.find(
    (candidate) => candidate.id === presetId,
  );
  if (preset === undefined) {
    throw new Error(`Unknown simulation preset: ${presetId}`);
  }
  return preset;
}
