import { digest } from "../digest.js";
import { QueueForgeError } from "../errors.js";
import { portableLn } from "../portable-ln.js";
import { DeterministicRandom, normalizeSeed } from "../random.js";
import { deepFreeze } from "../validation.js";
import type {
  SerialScenario,
  SerialWorkload,
  SerialWorkloadEntity,
  ServiceTime,
} from "./types.js";
import { parseSerialScenario } from "./validation.js";

/** Streams are named, so changing one stage leaves all other draws alone. */
function stream(root: number, name: string): DeterministicRandom {
  return new DeterministicRandom(
    Number.parseInt(digest({ root, stream: name }).slice(-8), 16),
  );
}

function exponential(uniform: number, mean: number): number {
  return Math.max(1, Math.round(-portableLn(1 - uniform) * mean));
}

export function sampleServiceMs(time: ServiceTime, uniform: number): number {
  switch (time.kind) {
    case "UNIFORM":
      return time.minMs + Math.floor(uniform * (time.maxMs - time.minMs + 1));
    case "ESTIMATE":
      return Math.max(
        1,
        Math.round(time.estimatedMs * (1 + (uniform * 2 - 1) * time.variation)),
      );
    case "EXPONENTIAL":
      return exponential(uniform, time.meanMs);
  }
}

export function expectedServiceMs(time: ServiceTime): number {
  switch (time.kind) {
    case "UNIFORM":
      return (time.minMs + time.maxMs) / 2;
    case "ESTIMATE":
      return time.estimatedMs;
    case "EXPONENTIAL":
      return time.meanMs;
  }
}

/** Freezes the entities and adds the digest that identifies them. */
export function sealWorkload(
  entities: readonly SerialWorkloadEntity[],
): SerialWorkload {
  const content = { schemaVersion: 2 as const, entities };
  return deepFreeze({ ...content, digest: digest(content) });
}

export function generateSerialWorkload(input: SerialScenario): SerialWorkload {
  const scenario = parseSerialScenario(input);
  const root = normalizeSeed(scenario.seed);
  const arrivals = stream(root, "arrivals");
  const classes = stream(root, "classes");
  const patience = stream(root, "patience");
  const services = scenario.stages.map(({ id }) => stream(root, `stage:${id}`));
  const meanGapMs = 3_600_000 / scenario.arrival.ratePerHour;
  const entities: SerialWorkloadEntity[] = [];
  let arrivalAt = 0;

  while (entities.length < scenario.arrival.maxEntities) {
    arrivalAt += exponential(arrivals.next(), meanGapMs);
    if (arrivalAt > scenario.arrival.horizonMs) {
      break;
    }
    const draw = classes.next();
    let cumulative = 0;
    const found = scenario.classes.findIndex(({ probability }) => {
      cumulative += probability;
      return draw < cumulative;
    });
    const classIndex = found < 0 ? scenario.classes.length - 1 : found;
    const classId = scenario.classes[classIndex]?.id ?? "";
    entities.push({
      arrivalAt,
      classIndex,
      patienceMs:
        scenario.patienceMs === null
          ? null
          : patience.integer(scenario.patienceMs.min, scenario.patienceMs.max),
      serviceMs: scenario.stages.map((stage, index) =>
        sampleServiceMs(
          stage.service[classId] as ServiceTime,
          (services[index] as DeterministicRandom).next(),
        ),
      ),
    });
  }
  return sealWorkload(entities);
}

/** Rejects a workload that does not belong to the scenario or was altered. */
export function assertSerialWorkload(
  workload: SerialWorkload,
  scenario: SerialScenario,
): void {
  const duration = (value: number): boolean =>
    Number.isSafeInteger(value) && value > 0;
  let previous = 0;
  const valid =
    workload.schemaVersion === 2 &&
    workload.entities.length <= scenario.arrival.maxEntities &&
    workload.entities.every((entity) => {
      const ordered =
        Number.isSafeInteger(entity.arrivalAt) && entity.arrivalAt >= previous;
      previous = entity.arrivalAt;
      return (
        ordered &&
        entity.arrivalAt <= scenario.arrival.horizonMs &&
        scenario.classes[entity.classIndex] !== undefined &&
        (entity.patienceMs === null || duration(entity.patienceMs)) &&
        entity.serviceMs.length === scenario.stages.length &&
        entity.serviceMs.every(duration)
      );
    }) &&
    workload.digest ===
      digest({ schemaVersion: 2, entities: workload.entities });
  if (!valid) {
    throw new QueueForgeError(
      "INVALID_WORKLOAD",
      "The workload is damaged or does not match the scenario.",
    );
  }
}
