import {
  DEFAULT_SCENARIO,
  PUBLIC_LIMITS,
  SCENARIO_SCHEMA_VERSION,
  validateScenario,
  type Complexity,
  type KitchenStrategy,
  type ScenarioConfig,
} from "@queueforge/sim-core";

const COMPLEXITIES = ["SIMPLE", "STANDARD", "COMPLEX"] as const;
const MINUTE_MS = 60_000;
const SECOND_MS = 1_000;

export interface ComplexityDraft {
  readonly probabilityPercent: string;
  readonly estimatedWorkMinutes: string;
  readonly actualVariation: number;
  readonly orderTakingMinimumSeconds: string;
  readonly orderTakingMaximumSeconds: string;
}

export interface ScenarioDraft {
  readonly name: string;
  readonly seed: string;
  readonly arrivalRatePerHour: string;
  readonly arrivalHorizonMinutes: string;
  readonly maximumCustomers: string;
  readonly orderStations: string;
  readonly kitchenWorkers: string;
  readonly pickupStations: string;
  readonly kitchenStrategy: KitchenStrategy;
  readonly ageingMaximumWaitMinutes: string;
  readonly complexity: Readonly<Record<Complexity, ComplexityDraft>>;
  readonly patienceMinimumMinutes: string;
  readonly patienceMaximumMinutes: string;
  readonly pickupMinimumSeconds: string;
  readonly pickupMaximumSeconds: string;
}

export interface DraftValidationResult {
  readonly valid: boolean;
  readonly fieldErrors: Readonly<Record<string, string>>;
  readonly errors: readonly string[];
  readonly scenario: ScenarioConfig | null;
}

export class ScenarioDraftError extends Error {
  public constructor(
    public readonly fieldErrors: Readonly<Record<string, string>>,
    public readonly details: readonly string[],
  ) {
    super(`Custom scenario validation failed with ${details.length} error(s).`);
    this.name = "ScenarioDraftError";
  }
}

function formatNumber(value: number): string {
  return Number.isInteger(value)
    ? String(value)
    : String(Number(value.toFixed(6)));
}

function millisecondsToUnit(milliseconds: number, unitMs: number): string {
  return formatNumber(milliseconds / unitMs);
}

export function scenarioToDraft(config: ScenarioConfig): ScenarioDraft {
  return {
    name: config.name,
    seed: String(config.seed),
    arrivalRatePerHour: formatNumber(config.arrival.ratePerHour),
    arrivalHorizonMinutes: millisecondsToUnit(
      config.arrival.horizonMs,
      MINUTE_MS,
    ),
    maximumCustomers: String(config.arrival.maxCustomers),
    orderStations: String(config.resources.orderStations),
    kitchenWorkers: String(config.resources.kitchenWorkers),
    pickupStations: String(config.resources.pickupStations),
    kitchenStrategy: config.kitchenStrategy,
    ageingMaximumWaitMinutes: millisecondsToUnit(
      config.ageing.maxWaitMs,
      MINUTE_MS,
    ),
    complexity: Object.fromEntries(
      COMPLEXITIES.map((complexity) => {
        const definition = config.complexity[complexity];
        return [
          complexity,
          {
            probabilityPercent: formatNumber(definition.probability * 100),
            estimatedWorkMinutes: millisecondsToUnit(
              definition.estimatedWorkMs,
              MINUTE_MS,
            ),
            actualVariation: definition.actualVariation,
            orderTakingMinimumSeconds: millisecondsToUnit(
              definition.orderTakingMs.min,
              SECOND_MS,
            ),
            orderTakingMaximumSeconds: millisecondsToUnit(
              definition.orderTakingMs.max,
              SECOND_MS,
            ),
          },
        ];
      }),
    ) as unknown as Readonly<Record<Complexity, ComplexityDraft>>,
    patienceMinimumMinutes: millisecondsToUnit(
      config.patienceMs.min,
      MINUTE_MS,
    ),
    patienceMaximumMinutes: millisecondsToUnit(
      config.patienceMs.max,
      MINUTE_MS,
    ),
    pickupMinimumSeconds: millisecondsToUnit(config.pickupMs.min, SECOND_MS),
    pickupMaximumSeconds: millisecondsToUnit(config.pickupMs.max, SECOND_MS),
  };
}

interface ValidationCollector {
  readonly fieldErrors: Record<string, string>;
  readonly errors: string[];
}

function addError(
  collector: ValidationCollector,
  field: string,
  message: string,
): void {
  if (collector.fieldErrors[field] === undefined) {
    collector.fieldErrors[field] = message;
  }
  collector.errors.push(message);
}

function readFiniteNumber(
  collector: ValidationCollector,
  field: string,
  label: string,
  input: string,
  minimum: number,
  maximum: number,
): number | null {
  if (input.trim().length === 0) {
    addError(collector, field, `${label} is required.`);
    return null;
  }
  const value = Number(input);
  if (!Number.isFinite(value)) {
    addError(collector, field, `${label} must be a finite number.`);
    return null;
  }
  if (value < minimum || value > maximum) {
    addError(
      collector,
      field,
      `${label} must be between ${formatNumber(minimum)} and ${formatNumber(maximum)}.`,
    );
    return null;
  }
  return value;
}

function readInteger(
  collector: ValidationCollector,
  field: string,
  label: string,
  input: string,
  minimum: number,
  maximum: number,
): number | null {
  const value = readFiniteNumber(
    collector,
    field,
    label,
    input,
    minimum,
    maximum,
  );
  if (
    value !== null &&
    (!Number.isSafeInteger(value) || !Number.isInteger(value))
  ) {
    addError(collector, field, `${label} must be a whole safe integer.`);
    return null;
  }
  return value;
}

function readDuration(
  collector: ValidationCollector,
  field: string,
  label: string,
  input: string,
  unitMs: number,
  maximumMs: number,
): number | null {
  const maximum = maximumMs / unitMs;
  const value = readFiniteNumber(
    collector,
    field,
    label,
    input,
    1 / unitMs,
    maximum,
  );
  if (value === null) {
    return null;
  }
  const milliseconds = value * unitMs;
  if (!Number.isSafeInteger(milliseconds)) {
    addError(
      collector,
      field,
      `${label} must convert to a whole number of milliseconds.`,
    );
    return null;
  }
  return milliseconds;
}

function validateRange(
  collector: ValidationCollector,
  minimumField: string,
  maximumField: string,
  label: string,
  minimum: number | null,
  maximum: number | null,
): void {
  if (minimum !== null && maximum !== null && minimum > maximum) {
    const message = `${label} minimum must not exceed its maximum.`;
    addError(collector, minimumField, message);
    if (collector.fieldErrors[maximumField] === undefined) {
      collector.fieldErrors[maximumField] = message;
    }
  }
}

function buildScenario(draft: ScenarioDraft): DraftValidationResult {
  const collector: ValidationCollector = { fieldErrors: {}, errors: [] };
  const name = draft.name.trim();
  const seed = draft.seed.trim();
  if (name.length < 1 || name.length > 100) {
    addError(
      collector,
      "name",
      "Scenario name must contain between 1 and 100 characters.",
    );
  }
  if (seed.length < 1 || seed.length > 200) {
    addError(
      collector,
      "seed",
      "Deterministic seed must contain between 1 and 200 characters.",
    );
  }

  const arrivalRate = readFiniteNumber(
    collector,
    "arrivalRatePerHour",
    "Average arrivals per simulated hour",
    draft.arrivalRatePerHour,
    0.1,
    600,
  );
  const horizonMs = readDuration(
    collector,
    "arrivalHorizonMinutes",
    "Arrival horizon",
    draft.arrivalHorizonMinutes,
    MINUTE_MS,
    PUBLIC_LIMITS.maxHorizonMs,
  );
  const maximumCustomers = readInteger(
    collector,
    "maximumCustomers",
    "Maximum generated customers",
    draft.maximumCustomers,
    1,
    PUBLIC_LIMITS.maxCustomers,
  );
  const orderStations = readInteger(
    collector,
    "orderStations",
    "Order-taking stations",
    draft.orderStations,
    1,
    PUBLIC_LIMITS.maxResourcesPerStage,
  );
  const kitchenWorkers = readInteger(
    collector,
    "kitchenWorkers",
    "Kitchen workers",
    draft.kitchenWorkers,
    1,
    PUBLIC_LIMITS.maxResourcesPerStage,
  );
  const pickupStations = readInteger(
    collector,
    "pickupStations",
    "Pickup stations",
    draft.pickupStations,
    1,
    PUBLIC_LIMITS.maxResourcesPerStage,
  );

  if (!["FIFO", "SEPT_AGING"].includes(draft.kitchenStrategy)) {
    addError(
      collector,
      "kitchenStrategy",
      "Kitchen strategy must be FIFO or SEPT with ageing.",
    );
  }
  const ageingMaximumWaitMs =
    draft.kitchenStrategy === "SEPT_AGING"
      ? readDuration(
          collector,
          "ageingMaximumWaitMinutes",
          "Ageing protection wait",
          draft.ageingMaximumWaitMinutes,
          MINUTE_MS,
          24 * 60 * MINUTE_MS,
        )
      : DEFAULT_SCENARIO.ageing.maxWaitMs;

  const complexityValues = {} as Record<
    Complexity,
    {
      probability: number | null;
      estimatedWorkMs: number | null;
      actualVariation: number;
      orderTakingMinimumMs: number | null;
      orderTakingMaximumMs: number | null;
    }
  >;
  let probabilityTotal = 0;
  let allProbabilitiesValid = true;
  for (const complexity of COMPLEXITIES) {
    const definition = draft.complexity[complexity];
    const prefix = `complexity.${complexity}`;
    const label = complexity.toLowerCase();
    const probability = readFiniteNumber(
      collector,
      `${prefix}.probabilityPercent`,
      `${label} percentage`,
      definition.probabilityPercent,
      0,
      100,
    );
    if (probability === null) {
      allProbabilitiesValid = false;
    } else {
      probabilityTotal += probability;
    }
    const estimatedWorkMs = readDuration(
      collector,
      `${prefix}.estimatedWorkMinutes`,
      `${label} estimated preparation duration`,
      definition.estimatedWorkMinutes,
      MINUTE_MS,
      24 * 60 * MINUTE_MS,
    );
    const orderTakingMinimumMs = readDuration(
      collector,
      `${prefix}.orderTakingMinimumSeconds`,
      `${label} order-taking minimum`,
      definition.orderTakingMinimumSeconds,
      SECOND_MS,
      60 * MINUTE_MS,
    );
    const orderTakingMaximumMs = readDuration(
      collector,
      `${prefix}.orderTakingMaximumSeconds`,
      `${label} order-taking maximum`,
      definition.orderTakingMaximumSeconds,
      SECOND_MS,
      60 * MINUTE_MS,
    );
    validateRange(
      collector,
      `${prefix}.orderTakingMinimumSeconds`,
      `${prefix}.orderTakingMaximumSeconds`,
      `${complexity[0]}${complexity.slice(1).toLowerCase()} order-taking`,
      orderTakingMinimumMs,
      orderTakingMaximumMs,
    );
    if (
      !Number.isFinite(definition.actualVariation) ||
      definition.actualVariation < 0 ||
      definition.actualVariation > 1
    ) {
      addError(
        collector,
        `${prefix}.actualVariation`,
        `${label} actual variation must remain between 0 and 1.`,
      );
    }
    complexityValues[complexity] = {
      probability,
      estimatedWorkMs,
      actualVariation: definition.actualVariation,
      orderTakingMinimumMs,
      orderTakingMaximumMs,
    };
  }
  if (allProbabilitiesValid && Math.abs(probabilityTotal - 100) > 1e-9) {
    addError(
      collector,
      "probabilityTotal",
      `Order mix must total exactly 100%; the current total is ${formatNumber(probabilityTotal)}%.`,
    );
  }

  const patienceMinimumMs = readDuration(
    collector,
    "patienceMinimumMinutes",
    "Minimum customer patience",
    draft.patienceMinimumMinutes,
    MINUTE_MS,
    24 * 60 * MINUTE_MS,
  );
  const patienceMaximumMs = readDuration(
    collector,
    "patienceMaximumMinutes",
    "Maximum customer patience",
    draft.patienceMaximumMinutes,
    MINUTE_MS,
    24 * 60 * MINUTE_MS,
  );
  validateRange(
    collector,
    "patienceMinimumMinutes",
    "patienceMaximumMinutes",
    "Customer patience",
    patienceMinimumMs,
    patienceMaximumMs,
  );

  const pickupMinimumMs = readDuration(
    collector,
    "pickupMinimumSeconds",
    "Pickup minimum",
    draft.pickupMinimumSeconds,
    SECOND_MS,
    60 * MINUTE_MS,
  );
  const pickupMaximumMs = readDuration(
    collector,
    "pickupMaximumSeconds",
    "Pickup maximum",
    draft.pickupMaximumSeconds,
    SECOND_MS,
    60 * MINUTE_MS,
  );
  validateRange(
    collector,
    "pickupMinimumSeconds",
    "pickupMaximumSeconds",
    "Pickup duration",
    pickupMinimumMs,
    pickupMaximumMs,
  );

  if (collector.errors.length > 0) {
    return {
      valid: false,
      fieldErrors: Object.freeze({ ...collector.fieldErrors }),
      errors: Object.freeze([...collector.errors]),
      scenario: null,
    };
  }

  const scenarioCandidate: ScenarioConfig = {
    schemaVersion: SCENARIO_SCHEMA_VERSION,
    name,
    seed,
    arrival: {
      ratePerHour: arrivalRate as number,
      horizonMs: horizonMs as number,
      maxCustomers: maximumCustomers as number,
    },
    resources: {
      orderStations: orderStations as number,
      kitchenWorkers: kitchenWorkers as number,
      pickupStations: pickupStations as number,
    },
    complexity: Object.fromEntries(
      COMPLEXITIES.map((complexity) => {
        const value = complexityValues[complexity];
        return [
          complexity,
          {
            probability: (value.probability as number) / 100,
            estimatedWorkMs: value.estimatedWorkMs as number,
            actualVariation: value.actualVariation,
            orderTakingMs: {
              min: value.orderTakingMinimumMs as number,
              max: value.orderTakingMaximumMs as number,
            },
          },
        ];
      }),
    ) as unknown as ScenarioConfig["complexity"],
    patienceMs: {
      min: patienceMinimumMs as number,
      max: patienceMaximumMs as number,
    },
    pickupMs: {
      min: pickupMinimumMs as number,
      max: pickupMaximumMs as number,
    },
    kitchenStrategy: draft.kitchenStrategy,
    ageing: {
      maxWaitMs: ageingMaximumWaitMs as number,
    },
    safety: {
      maxEvents: PUBLIC_LIMITS.maxEvents,
      maxSimulatedTimeMs: PUBLIC_LIMITS.maxSimulatedTimeMs,
    },
  };

  try {
    const scenario = validateScenario(scenarioCandidate, "public");
    return {
      valid: true,
      fieldErrors: Object.freeze({}),
      errors: Object.freeze([]),
      scenario,
    };
  } catch (error) {
    const details =
      error !== null &&
      typeof error === "object" &&
      "details" in error &&
      Array.isArray(error.details)
        ? error.details.filter(
            (detail): detail is string => typeof detail === "string",
          )
        : ["The simulation engine rejected this scenario."];
    return {
      valid: false,
      fieldErrors: Object.freeze({
        scenario: "Review the scenario against the public safety limits.",
      }),
      errors: Object.freeze(details),
      scenario: null,
    };
  }
}

export function validateScenarioDraft(
  draft: ScenarioDraft,
): DraftValidationResult {
  return buildScenario(structuredClone(draft));
}

export function draftToScenario(draft: ScenarioDraft): ScenarioConfig {
  const result = validateScenarioDraft(draft);
  if (!result.valid || result.scenario === null) {
    throw new ScenarioDraftError(result.fieldErrors, result.errors);
  }
  return structuredClone(result.scenario);
}

export function probabilityTotal(draft: ScenarioDraft): number | null {
  const inputs = COMPLEXITIES.map(
    (complexity) => draft.complexity[complexity].probabilityPercent,
  );
  if (inputs.some((input) => input.trim().length === 0)) {
    return null;
  }
  const percentages = inputs.map(Number);
  return percentages.every(Number.isFinite)
    ? percentages.reduce((total, value) => total + value, 0)
    : null;
}
