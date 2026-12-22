import { ConfigurationError } from "./errors.js";
import type { ScenarioConfig } from "./types.js";
import { validateScenario, type ValidationProfile } from "./validation.js";

/** Known fields. `true` accepts the value as it is; nested shapes recurse. */
export interface FieldShape {
  readonly [field: string]: true | FieldShape;
}

export function unknownFieldErrors(
  input: unknown,
  shape: FieldShape,
  path = "",
): string[] {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    return [];
  }
  return Object.entries(input).flatMap(([field, value]) => {
    const known = Object.hasOwn(shape, field) ? shape[field] : undefined;
    if (known === undefined) {
      return [`${path}${field} is not a known field.`];
    }
    return known === true
      ? []
      : unknownFieldErrors(value, known, `${path}${field}.`);
  });
}

/**
 * The generators use 32-bit seeds. Other integers would silently share a
 * workload with the seed they wrap to, for example -1 and 4294967295.
 */
export function seedErrors(seed: unknown): string[] {
  const valid =
    typeof seed === "string"
      ? seed.trim().length > 0 && seed.length <= 200
      : typeof seed === "number" &&
        Number.isInteger(seed) &&
        seed >= 0 &&
        seed <= 0xffff_ffff &&
        !Object.is(seed, -0);
  return valid
    ? []
    : [
        "seed must be a 1-200 character string or an integer between 0 and 4294967295.",
      ];
}

const RANGE: FieldShape = { min: true, max: true };
const COMPLEXITY: FieldShape = {
  probability: true,
  estimatedWorkMs: true,
  actualVariation: true,
  orderTakingMs: RANGE,
};
const SCENARIO_FIELDS: FieldShape = {
  schemaVersion: true,
  name: true,
  seed: true,
  arrival: { ratePerHour: true, horizonMs: true, maxCustomers: true },
  resources: {
    orderStations: true,
    kitchenWorkers: true,
    pickupStations: true,
  },
  complexity: { SIMPLE: COMPLEXITY, STANDARD: COMPLEXITY, COMPLEX: COMPLEXITY },
  patienceMs: RANGE,
  pickupMs: RANGE,
  kitchenStrategy: true,
  ageing: { maxWaitMs: true },
  safety: { maxEvents: true, maxSimulatedTimeMs: true },
};

/**
 * Validates a new version 1 scenario. Saved records keep using
 * `validateScenario`, because stricter rules must not invalidate them.
 */
export function parseNewScenario(
  input: unknown,
  profile: ValidationProfile = "public",
): ScenarioConfig {
  const errors = unknownFieldErrors(input, SCENARIO_FIELDS);
  if (input !== null && typeof input === "object" && "seed" in input) {
    errors.push(...seedErrors(input.seed));
  }
  if (errors.length > 0) {
    throw new ConfigurationError(errors);
  }
  return validateScenario(input, profile);
}
