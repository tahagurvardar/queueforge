import { InvariantError } from "./errors.js";
import { createSimulation } from "./engine.js";
import type {
  ComparisonResult,
  ScenarioConfig,
  WorkloadPlan,
} from "./types.js";
import { generateWorkload } from "./workload.js";

export function compareStrategies(
  config: ScenarioConfig,
  workload: WorkloadPlan = generateWorkload(config),
): ComparisonResult {
  const fifo = createSimulation(config, workload, "FIFO").runToCompletion();
  const septAging = createSimulation(
    config,
    workload,
    "SEPT_AGING",
  ).runToCompletion();
  if (
    fifo.workloadDigest !== septAging.workloadDigest ||
    fifo.workloadDigest !== workload.digest
  ) {
    throw new InvariantError(
      "Strategy comparison did not use an identical workload.",
    );
  }
  return Object.freeze({
    workloadDigest: workload.digest,
    fifo,
    septAging,
  });
}
