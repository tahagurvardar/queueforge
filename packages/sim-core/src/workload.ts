import { digest } from "./digest.js";
import { createRandomStreams, normalizeSeed } from "./random.js";
import type {
  Complexity,
  ScenarioConfig,
  WorkloadCustomer,
  WorkloadPlan,
} from "./types.js";
import { validateScenario } from "./validation.js";

const COMPLEXITIES: readonly Complexity[] = ["SIMPLE", "STANDARD", "COMPLEX"];

function selectComplexity(
  config: ScenarioConfig,
  randomValue: number,
): Complexity {
  let cumulative = 0;
  for (const complexity of COMPLEXITIES) {
    cumulative += config.complexity[complexity].probability;
    if (randomValue < cumulative) {
      return complexity;
    }
  }
  return "COMPLEX";
}

function freezePlan(plan: WorkloadPlan): WorkloadPlan {
  Object.freeze(plan.customers);
  for (const customer of plan.customers) {
    Object.freeze(customer);
  }
  return Object.freeze(plan);
}

export function generateWorkload(input: ScenarioConfig): WorkloadPlan {
  const config = validateScenario(input);
  const streams = createRandomStreams(config.seed);
  const customers: WorkloadCustomer[] = [];
  const arrivalsPerMs = config.arrival.ratePerHour / 3_600_000;
  let arrivalAt = 0;

  while (customers.length < config.arrival.maxCustomers) {
    const uniform = Math.max(streams.arrivals.next(), Number.EPSILON);
    const interArrival = Math.max(
      1,
      Math.round(-Math.log(1 - uniform) / arrivalsPerMs),
    );
    arrivalAt += interArrival;
    if (arrivalAt > config.arrival.horizonMs) {
      break;
    }

    const complexity = selectComplexity(config, streams.complexity.next());
    const definition = config.complexity[complexity];
    const actualMultiplier =
      1 + (streams.service.next() * 2 - 1) * definition.actualVariation;
    const index = customers.length + 1;
    customers.push({
      customerId: `customer-${index.toString().padStart(4, "0")}`,
      scheduledArrivalAt: arrivalAt,
      complexity,
      estimatedWorkMs: definition.estimatedWorkMs,
      actualWorkMs: Math.max(
        1,
        Math.round(definition.estimatedWorkMs * actualMultiplier),
      ),
      orderTakingMs: streams.service.integer(
        definition.orderTakingMs.min,
        definition.orderTakingMs.max,
      ),
      pickupMs: streams.service.integer(
        config.pickupMs.min,
        config.pickupMs.max,
      ),
      orderPatienceMs: streams.patience.integer(
        config.patienceMs.min,
        config.patienceMs.max,
      ),
    });
  }

  const content = {
    schemaVersion: 1 as const,
    seed: normalizeSeed(config.seed),
    horizonMs: config.arrival.horizonMs,
    customers,
  };
  return freezePlan({ ...content, digest: digest(content) });
}
