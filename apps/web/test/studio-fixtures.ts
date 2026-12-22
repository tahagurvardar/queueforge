import {
  runReplication,
  SERIAL_TEMPLATES,
  summariseExperiment,
  type SerialScenario,
} from "@queueforge/sim-core";

import { designFor, parseDesign } from "../src/features/experiments/design";
import type { ExperimentData } from "../src/features/records/files";

export const support = SERIAL_TEMPLATES.find(
  ({ id }) => id === "customer-service",
)?.scenario as SerialScenario;

export function experiment(
  change: Partial<ReturnType<typeof designFor>> = {},
): ExperimentData {
  const { spec } = parseDesign({
    ...designFor(support),
    replications: "6",
    ...change,
  });
  if (spec === null) {
    throw new Error("The fixture is not valid.");
  }
  const replications = Array.from({ length: spec.replications }, (_, index) =>
    runReplication(spec, index),
  );
  return {
    spec,
    replications,
    report: summariseExperiment(spec, replications),
  };
}
