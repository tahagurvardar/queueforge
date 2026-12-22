import { ConfigurationError } from "../errors.js";
import {
  seedErrors,
  unknownFieldErrors,
  type FieldShape,
} from "../strict-input.js";
import { deepFreeze } from "../validation.js";
import { SERIAL_SCHEMA_VERSION, type SerialScenario } from "./types.js";

const HOUR_MS = 3_600_000;

export const SERIAL_LIMITS = Object.freeze({
  maxStages: 8,
  maxClasses: 6,
  maxCapacity: 64,
  maxEntities: 20_000,
  minRatePerHour: 0.1,
  maxRatePerHour: 360_000,
  maxHorizonMs: 7 * 24 * HOUR_MS,
  maxServiceMs: 24 * HOUR_MS,
  maxSimulatedTimeMs: 30 * 24 * HOUR_MS,
  maxEvents: 1_000_000,
});

const ID_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;

const FIELDS: FieldShape = {
  schemaVersion: true,
  name: true,
  entities: true,
  seed: true,
  arrival: { ratePerHour: true, horizonMs: true, maxEntities: true },
  classes: true,
  patienceMs: { min: true, max: true },
  stages: true,
  safety: { maxEvents: true, maxSimulatedTimeMs: true },
};
const CLASS_FIELDS: FieldShape = {
  id: true,
  name: true,
  probability: true,
  priority: true,
};
const STAGE_FIELDS: FieldShape = {
  id: true,
  name: true,
  capacity: true,
  discipline: true,
  service: true,
};
const SERVICE_FIELDS: Readonly<Record<string, FieldShape>> = {
  UNIFORM: { kind: true, minMs: true, maxMs: true },
  ESTIMATE: { kind: true, estimatedMs: true, variation: true },
  EXPONENTIAL: { kind: true, meanMs: true },
};

type Fields = Readonly<Record<string, unknown>>;

function fields(value: unknown): Fields {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Fields)
    : {};
}

function items(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Strictly validates a version 2 scenario and returns a frozen copy. */
export function parseSerialScenario(input: unknown): SerialScenario {
  const errors = unknownFieldErrors(input, FIELDS);
  const check = (valid: boolean, message: string): void => {
    if (!valid) {
      errors.push(message);
    }
  };
  const integer = (
    path: string,
    value: unknown,
    minimum: number,
    maximum: number,
  ): void =>
    check(
      Number.isInteger(value) &&
        (value as number) >= minimum &&
        (value as number) <= maximum,
      `${path} must be an integer between ${minimum} and ${maximum}.`,
    );
  const share = (path: string, value: unknown): void =>
    check(
      typeof value === "number" && value >= 0 && value <= 1,
      `${path} must be between 0 and 1.`,
    );
  const text = (path: string, value: unknown, maximum: number): void =>
    check(
      typeof value === "string" &&
        value.trim().length > 0 &&
        value.length <= maximum,
      `${path} must contain between 1 and ${maximum} characters.`,
    );
  const identifiers = (path: string, values: readonly unknown[]): void => {
    check(
      values.every((id) => typeof id === "string" && ID_PATTERN.test(id)),
      `${path} IDs must be 1-32 lower-case letters, digits or hyphens, starting with a letter.`,
    );
    check(
      new Set(values).size === values.length,
      `${path} IDs must be unique.`,
    );
  };

  const scenario = fields(input);
  const { maxServiceMs } = SERIAL_LIMITS;
  check(
    scenario.schemaVersion === SERIAL_SCHEMA_VERSION,
    `schemaVersion must be ${SERIAL_SCHEMA_VERSION}.`,
  );
  text("name", scenario.name, 100);
  text("entities", scenario.entities, 40);
  errors.push(...seedErrors(scenario.seed));

  const arrival = fields(scenario.arrival);
  const { minRatePerHour, maxRatePerHour } = SERIAL_LIMITS;
  check(
    typeof arrival.ratePerHour === "number" &&
      arrival.ratePerHour >= minRatePerHour &&
      arrival.ratePerHour <= maxRatePerHour,
    `arrival.ratePerHour must be between ${minRatePerHour} and ${maxRatePerHour}.`,
  );
  integer(
    "arrival.horizonMs",
    arrival.horizonMs,
    1_000,
    SERIAL_LIMITS.maxHorizonMs,
  );
  integer(
    "arrival.maxEntities",
    arrival.maxEntities,
    1,
    SERIAL_LIMITS.maxEntities,
  );

  const classes = items(scenario.classes).map(fields);
  check(
    classes.length >= 1 && classes.length <= SERIAL_LIMITS.maxClasses,
    `classes must have between 1 and ${SERIAL_LIMITS.maxClasses} entries.`,
  );
  identifiers(
    "classes",
    classes.map(({ id }) => id),
  );
  classes.forEach((entry, index) => {
    const path = `classes[${index}]`;
    errors.push(...unknownFieldErrors(entry, CLASS_FIELDS, `${path}.`));
    text(`${path}.name`, entry.name, 60);
    share(`${path}.probability`, entry.probability);
    integer(`${path}.priority`, entry.priority, 0, 99);
  });
  check(
    Math.abs(
      classes.reduce((sum, { probability }) => sum + Number(probability), 0) -
        1,
    ) <= 1e-9,
    "class probabilities must total 1.",
  );

  if (scenario.patienceMs !== null) {
    const patience = fields(scenario.patienceMs);
    integer("patienceMs.min", patience.min, 1, maxServiceMs);
    integer("patienceMs.max", patience.max, 1, maxServiceMs);
    check(
      Number(patience.min) <= Number(patience.max),
      "patienceMs.min must not exceed patienceMs.max.",
    );
  }

  const stages = items(scenario.stages).map(fields);
  check(
    stages.length >= 1 && stages.length <= SERIAL_LIMITS.maxStages,
    `stages must have between 1 and ${SERIAL_LIMITS.maxStages} entries.`,
  );
  identifiers(
    "stages",
    stages.map(({ id }) => id),
  );
  stages.forEach((stage, index) => {
    const path = `stages[${index}]`;
    errors.push(...unknownFieldErrors(stage, STAGE_FIELDS, `${path}.`));
    text(`${path}.name`, stage.name, 60);
    integer(`${path}.capacity`, stage.capacity, 1, SERIAL_LIMITS.maxCapacity);

    const discipline = fields(stage.discipline);
    const isFifo = discipline.type === "FIFO";
    check(
      isFifo ||
        discipline.type === "SEPT_AGING" ||
        discipline.type === "PRIORITY_AGING",
      `${path}.discipline.type must be FIFO, SEPT_AGING or PRIORITY_AGING.`,
    );
    errors.push(
      ...unknownFieldErrors(
        discipline,
        isFifo ? { type: true } : { type: true, maxWaitMs: true },
        `${path}.discipline.`,
      ),
    );
    if (!isFifo) {
      integer(
        `${path}.discipline.maxWaitMs`,
        discipline.maxWaitMs,
        1,
        SERIAL_LIMITS.maxSimulatedTimeMs,
      );
    }

    const service = fields(stage.service);
    errors.push(
      ...unknownFieldErrors(
        service,
        Object.fromEntries(
          classes.map(({ id }) => [String(id), true as const]),
        ),
        `${path}.service.`,
      ),
    );
    for (const { id } of classes) {
      const time = fields(service[String(id)]);
      const servicePath = `${path}.service.${String(id)}`;
      const shape = SERVICE_FIELDS[String(time.kind)];
      if (shape === undefined) {
        errors.push(
          `${servicePath}.kind must be UNIFORM, ESTIMATE or EXPONENTIAL.`,
        );
        continue;
      }
      errors.push(...unknownFieldErrors(time, shape, `${servicePath}.`));
      if (time.kind === "UNIFORM") {
        integer(`${servicePath}.minMs`, time.minMs, 1, maxServiceMs);
        integer(`${servicePath}.maxMs`, time.maxMs, 1, maxServiceMs);
        check(
          Number(time.minMs) <= Number(time.maxMs),
          `${servicePath}.minMs must not exceed maxMs.`,
        );
      } else if (time.kind === "ESTIMATE") {
        integer(
          `${servicePath}.estimatedMs`,
          time.estimatedMs,
          1,
          maxServiceMs,
        );
        share(`${servicePath}.variation`, time.variation);
      } else {
        integer(`${servicePath}.meanMs`, time.meanMs, 1, maxServiceMs);
      }
    }
  });

  const safety = fields(scenario.safety);
  integer("safety.maxEvents", safety.maxEvents, 1, SERIAL_LIMITS.maxEvents);
  integer(
    "safety.maxSimulatedTimeMs",
    safety.maxSimulatedTimeMs,
    1_000,
    SERIAL_LIMITS.maxSimulatedTimeMs,
  );
  check(
    Number(safety.maxSimulatedTimeMs) >= Number(arrival.horizonMs),
    "safety.maxSimulatedTimeMs must be at least arrival.horizonMs.",
  );

  if (errors.length > 0) {
    throw new ConfigurationError(errors);
  }
  return deepFreeze(structuredClone(input)) as SerialScenario;
}
