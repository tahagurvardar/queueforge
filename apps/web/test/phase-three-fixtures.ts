import {
  DEFAULT_SCENARIO,
  createSimulation,
  generateWorkload,
  validateScenario,
  type KitchenStrategy,
  type ScenarioConfig,
  type SimulationSummary,
} from "@queueforge/sim-core";

export function scenarioFixture(
  name = "Phase 3 test scenario",
  seed = "phase-3-test-seed",
  strategy: KitchenStrategy = "FIFO",
): ScenarioConfig {
  return validateScenario(
    {
      ...structuredClone(DEFAULT_SCENARIO),
      name,
      seed,
      kitchenStrategy: strategy,
      arrival: {
        ...DEFAULT_SCENARIO.arrival,
        ratePerHour: 12,
        horizonMs: 10 * 60_000,
        maxCustomers: 12,
      },
    },
    "public",
  );
}

export function completedSummary(
  config: ScenarioConfig,
  strategy: KitchenStrategy = config.kitchenStrategy,
): SimulationSummary {
  const workload = generateWorkload(config);
  return createSimulation(config, workload, strategy).runToCompletion();
}
