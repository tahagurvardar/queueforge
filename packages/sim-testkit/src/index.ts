import {
  createSimulation,
  digest,
  generateWorkload,
  normalizeSeed,
  type KitchenStrategy,
  type ScenarioConfig,
  type SimulationSummary,
  type WorkloadCustomer,
  type WorkloadPlan,
} from "@queueforge/sim-core";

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

export function runScenario(
  config: ScenarioConfig,
  strategy: KitchenStrategy = config.kitchenStrategy,
  workload = generateWorkload(config),
): SimulationSummary {
  return createSimulation(config, workload, strategy).runToCompletion();
}

export function assertFiniteSummary(summary: SimulationSummary): void {
  const visit = (value: unknown, path: string): void => {
    if (typeof value === "number" && !Number.isFinite(value)) {
      throw new Error(`${path} is not finite.`);
    }
    if (value !== null && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        visit(child, `${path}.${key}`);
      }
    }
  };
  visit(summary, "summary");
}
