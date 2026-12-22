import type { ScenarioConfig, WorkloadPlan } from "../types.js";
import { validateScenario, validateWorkload } from "../validation.js";
import type { SerialScenario, SerialWorkload } from "./types.js";
import { parseSerialScenario } from "./validation.js";
import { sealWorkload } from "./workload.js";

const COMPLEXITIES = ["SIMPLE", "STANDARD", "COMPLEX"] as const;

/**
 * Describes a version 1 restaurant as serial stages. The saved record is not
 * changed. A new workload generated from the result differs from the version 1
 * workload, because the engines draw random numbers differently.
 */
export function serialScenarioFromV1(input: ScenarioConfig): SerialScenario {
  const config = validateScenario(input);
  const services = (
    build: (complexity: (typeof COMPLEXITIES)[number]) => unknown,
  ): Record<string, unknown> =>
    Object.fromEntries(
      COMPLEXITIES.map((complexity) => [
        complexity.toLowerCase(),
        build(complexity),
      ]),
    );
  const uniform = ({ min, max }: { min: number; max: number }): unknown => ({
    kind: "UNIFORM",
    minMs: min,
    maxMs: max,
  });
  return parseSerialScenario({
    schemaVersion: 2,
    name: config.name,
    entities: "customers",
    seed: typeof config.seed === "number" ? config.seed >>> 0 : config.seed,
    arrival: {
      ratePerHour: config.arrival.ratePerHour,
      horizonMs: config.arrival.horizonMs,
      maxEntities: config.arrival.maxCustomers,
    },
    classes: COMPLEXITIES.map((complexity, index) => ({
      id: complexity.toLowerCase(),
      name: `${complexity.charAt(0)}${complexity.slice(1).toLowerCase()} order`,
      probability: config.complexity[complexity].probability,
      priority: index,
    })),
    patienceMs: { min: config.patienceMs.min, max: config.patienceMs.max },
    stages: [
      {
        id: "ordering",
        name: "Ordering",
        capacity: config.resources.orderStations,
        discipline: { type: "FIFO" },
        service: services((complexity) =>
          uniform(config.complexity[complexity].orderTakingMs),
        ),
      },
      {
        id: "kitchen",
        name: "Kitchen",
        capacity: config.resources.kitchenWorkers,
        discipline:
          config.kitchenStrategy === "FIFO"
            ? { type: "FIFO" }
            : { type: "SEPT_AGING", maxWaitMs: config.ageing.maxWaitMs },
        service: services((complexity) => ({
          kind: "ESTIMATE",
          estimatedMs: config.complexity[complexity].estimatedWorkMs,
          variation: config.complexity[complexity].actualVariation,
        })),
      },
      {
        id: "pickup",
        name: "Pickup",
        capacity: config.resources.pickupStations,
        discipline: { type: "FIFO" },
        service: services(() => uniform(config.pickupMs)),
      },
    ],
    safety: { ...config.safety },
  });
}

/** Carries exact version 1 demand over, so both engines can be compared. */
export function serialWorkloadFromV1(
  plan: WorkloadPlan,
  config: ScenarioConfig,
): SerialWorkload {
  return sealWorkload(
    validateWorkload(plan, config).customers.map((customer) => ({
      arrivalAt: customer.scheduledArrivalAt,
      classIndex: COMPLEXITIES.indexOf(customer.complexity),
      patienceMs: customer.orderPatienceMs,
      serviceMs: [
        customer.orderTakingMs,
        customer.actualWorkMs,
        customer.pickupMs,
      ],
    })),
  );
}
