import { LOCAL_LIMITS, PUBLIC_LIMITS } from "./defaults.js";
import { digest } from "./digest.js";
import { ConfigurationError, QueueForgeError } from "./errors.js";
import {
  SCENARIO_SCHEMA_VERSION,
  type Complexity,
  type Range,
  type ScenarioConfig,
  type WorkloadPlan,
} from "./types.js";

export type ValidationProfile = "public" | "local";

const COMPLEXITIES: readonly Complexity[] = ["SIMPLE", "STANDARD", "COMPLEX"];
const CUSTOMER_ID_PATTERN = /^customer-\d{4}$/;
const WORKLOAD_DURATION_LIMITS = {
  estimatedWorkMs: 24 * 60 * 60_000,
  actualWorkMs: 48 * 60 * 60_000,
  orderTakingMs: 60 * 60_000,
  pickupMs: 60 * 60_000,
  orderPatienceMs: 24 * 60 * 60_000,
} as const;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validateInteger(
  errors: string[],
  path: string,
  value: unknown,
  minimum: number,
  maximum: number,
): void {
  if (
    !isFiniteNumber(value) ||
    !Number.isInteger(value) ||
    value < minimum ||
    value > maximum
  ) {
    errors.push(
      `${path} must be an integer between ${minimum} and ${maximum}.`,
    );
  }
}

function validateRange(
  errors: string[],
  path: string,
  value: Range,
  maximum: number,
): void {
  validateInteger(errors, `${path}.min`, value.min, 1, maximum);
  validateInteger(errors, `${path}.max`, value.max, 1, maximum);
  if (
    isFiniteNumber(value.min) &&
    isFiniteNumber(value.max) &&
    value.min > value.max
  ) {
    errors.push(`${path}.min must not exceed ${path}.max.`);
  }
}

export function deepFreeze<T>(value: T): Readonly<T> {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
  }
  return value;
}

export function validateScenario(
  input: unknown,
  profile: ValidationProfile = "local",
): ScenarioConfig {
  const errors: string[] = [];
  const limits = profile === "public" ? PUBLIC_LIMITS : LOCAL_LIMITS;
  if (!isRecord(input)) {
    throw new ConfigurationError(["scenario must be an object."]);
  }
  const requiredRecords: readonly [string, unknown][] = [
    ["arrival", input.arrival],
    ["resources", input.resources],
    ["complexity", input.complexity],
    ["patienceMs", input.patienceMs],
    ["pickupMs", input.pickupMs],
    ["ageing", input.ageing],
    ["safety", input.safety],
  ];
  for (const [path, value] of requiredRecords) {
    if (!isRecord(value)) {
      errors.push(`${path} must be an object.`);
    }
  }
  if (isRecord(input.complexity)) {
    for (const complexity of COMPLEXITIES) {
      const definition = input.complexity[complexity];
      if (!isRecord(definition)) {
        errors.push(`complexity.${complexity} must be an object.`);
      } else if (!isRecord(definition.orderTakingMs)) {
        errors.push(
          `complexity.${complexity}.orderTakingMs must be an object.`,
        );
      }
    }
  }
  if (errors.length > 0) {
    throw new ConfigurationError(errors);
  }
  const config = input as unknown as ScenarioConfig;

  if (config.schemaVersion !== SCENARIO_SCHEMA_VERSION) {
    errors.push(
      `schemaVersion must be ${SCENARIO_SCHEMA_VERSION}; received ${String(config.schemaVersion)}.`,
    );
  }
  if (
    typeof config.name !== "string" ||
    config.name.trim().length === 0 ||
    config.name.length > 100
  ) {
    errors.push("name must contain between 1 and 100 characters.");
  }
  if (!(
    (typeof config.seed === "string" &&
      config.seed.trim().length > 0 &&
      config.seed.length <= 200) ||
    (isFiniteNumber(config.seed) && Number.isSafeInteger(config.seed))
  )) {
    errors.push(
      "seed must be a 1-200 character string or a safe finite integer.",
    );
  }

  if (
    !isFiniteNumber(config.arrival.ratePerHour) ||
    config.arrival.ratePerHour < 0.1 ||
    config.arrival.ratePerHour > 600
  ) {
    errors.push("arrival.ratePerHour must be between 0.1 and 600.");
  }
  validateInteger(
    errors,
    "arrival.horizonMs",
    config.arrival.horizonMs,
    1_000,
    limits.maxHorizonMs,
  );
  validateInteger(
    errors,
    "arrival.maxCustomers",
    config.arrival.maxCustomers,
    1,
    limits.maxCustomers,
  );

  validateInteger(
    errors,
    "resources.orderStations",
    config.resources.orderStations,
    1,
    limits.maxResourcesPerStage,
  );
  validateInteger(
    errors,
    "resources.kitchenWorkers",
    config.resources.kitchenWorkers,
    1,
    limits.maxResourcesPerStage,
  );
  validateInteger(
    errors,
    "resources.pickupStations",
    config.resources.pickupStations,
    1,
    limits.maxResourcesPerStage,
  );

  let probabilityTotal = 0;
  for (const complexity of COMPLEXITIES) {
    const definition = config.complexity[complexity];
    if (
      !isFiniteNumber(definition.probability) ||
      definition.probability < 0 ||
      definition.probability > 1
    ) {
      errors.push(
        `complexity.${complexity}.probability must be between 0 and 1.`,
      );
    } else {
      probabilityTotal += definition.probability;
    }
    validateInteger(
      errors,
      `complexity.${complexity}.estimatedWorkMs`,
      definition.estimatedWorkMs,
      1,
      24 * 60 * 60_000,
    );
    if (
      !isFiniteNumber(definition.actualVariation) ||
      definition.actualVariation < 0 ||
      definition.actualVariation > 1
    ) {
      errors.push(
        `complexity.${complexity}.actualVariation must be between 0 and 1.`,
      );
    }
    validateRange(
      errors,
      `complexity.${complexity}.orderTakingMs`,
      definition.orderTakingMs,
      60 * 60_000,
    );
  }
  if (Math.abs(probabilityTotal - 1) > 1e-9) {
    errors.push("complexity probabilities must total exactly 1.");
  }

  validateRange(errors, "patienceMs", config.patienceMs, 24 * 60 * 60_000);
  validateRange(errors, "pickupMs", config.pickupMs, 60 * 60_000);
  if (!["FIFO", "SEPT_AGING"].includes(config.kitchenStrategy)) {
    errors.push("kitchenStrategy must be FIFO or SEPT_AGING.");
  }
  validateInteger(
    errors,
    "ageing.maxWaitMs",
    config.ageing.maxWaitMs,
    1,
    24 * 60 * 60_000,
  );
  validateInteger(
    errors,
    "safety.maxEvents",
    config.safety.maxEvents,
    1,
    limits.maxEvents,
  );
  validateInteger(
    errors,
    "safety.maxSimulatedTimeMs",
    config.safety.maxSimulatedTimeMs,
    1_000,
    limits.maxSimulatedTimeMs,
  );
  if (config.safety.maxSimulatedTimeMs < config.arrival.horizonMs) {
    errors.push(
      "safety.maxSimulatedTimeMs must be at least arrival.horizonMs.",
    );
  }

  if (errors.length > 0) {
    throw new ConfigurationError(errors);
  }

  return deepFreeze(structuredClone(config)) as ScenarioConfig;
}

export function validateWorkload(
  input: unknown,
  config: ScenarioConfig,
): WorkloadPlan {
  const errors: string[] = [];
  if (!isRecord(input) || !Array.isArray(input.customers)) {
    throw new QueueForgeError(
      "INVALID_WORKLOAD",
      "Workload validation failed with 1 error.",
      ["workload must be an object containing a customers array."],
    );
  }
  if (input.customers.some((customer) => !isRecord(customer))) {
    throw new QueueForgeError(
      "INVALID_WORKLOAD",
      "Workload validation failed with 1 error.",
      ["every workload customer must be an object."],
    );
  }
  const workload = input as unknown as WorkloadPlan;
  if (workload.schemaVersion !== 1) {
    errors.push("workload.schemaVersion must be 1.");
  }
  if (
    !Number.isInteger(workload.seed) ||
    workload.seed < 0 ||
    workload.seed > 0xffff_ffff
  ) {
    errors.push("workload.seed must be an unsigned 32-bit integer.");
  }
  if (workload.horizonMs !== config.arrival.horizonMs) {
    errors.push("workload horizon does not match scenario horizon.");
  }
  if (workload.customers.length > config.arrival.maxCustomers) {
    throw new QueueForgeError(
      "INVALID_WORKLOAD",
      "Workload validation failed with 1 error.",
      ["workload exceeds the scenario customer limit."],
    );
  }

  let previousArrival = -1;
  const ids = new Set<string>();
  for (const customer of workload.customers) {
    if (
      typeof customer.customerId !== "string" ||
      !CUSTOMER_ID_PATTERN.test(customer.customerId)
    ) {
      errors.push(
        "workload customerId values must match customer- followed by four digits.",
      );
    } else if (ids.has(customer.customerId)) {
      errors.push(`duplicate customer ID: ${customer.customerId}.`);
    }
    ids.add(customer.customerId);
    if (
      !Number.isSafeInteger(customer.scheduledArrivalAt) ||
      customer.scheduledArrivalAt < 0 ||
      customer.scheduledArrivalAt < previousArrival ||
      customer.scheduledArrivalAt > config.arrival.horizonMs
    ) {
      errors.push(
        `${customer.customerId} has an invalid scheduled arrival time.`,
      );
    }
    previousArrival = customer.scheduledArrivalAt;
    for (const [name, value] of Object.entries({
      estimatedWorkMs: customer.estimatedWorkMs,
      actualWorkMs: customer.actualWorkMs,
      orderTakingMs: customer.orderTakingMs,
      pickupMs: customer.pickupMs,
      orderPatienceMs: customer.orderPatienceMs,
    })) {
      const maximum =
        WORKLOAD_DURATION_LIMITS[name as keyof typeof WORKLOAD_DURATION_LIMITS];
      if (!Number.isSafeInteger(value) || value <= 0 || value > maximum) {
        errors.push(
          `${String(customer.customerId)}.${name} must be a positive safe integer no greater than ${maximum}.`,
        );
      }
    }
    if (!COMPLEXITIES.includes(customer.complexity)) {
      errors.push(`${customer.customerId} has an unsupported complexity.`);
    }
  }
  if (
    typeof workload.digest !== "string" ||
    !/^qf-[0-9a-f]{16}$/.test(workload.digest)
  ) {
    errors.push("workload.digest is malformed.");
  } else if (
    workload.digest !==
    digest({
      schemaVersion: workload.schemaVersion,
      seed: workload.seed,
      horizonMs: workload.horizonMs,
      customers: workload.customers,
    })
  ) {
    errors.push("workload.digest does not match workload content.");
  }

  if (errors.length > 0) {
    throw new QueueForgeError(
      "INVALID_WORKLOAD",
      `Workload validation failed with ${errors.length} error(s).`,
      errors,
    );
  }
  return deepFreeze(structuredClone(workload)) as WorkloadPlan;
}
