import {
  ConfigurationError,
  parseSerialScenario,
  type QueueDiscipline,
  type SerialScenario,
  type ServiceTime,
} from "@queueforge/sim-core";

import { formatDuration } from "@/lib/format";

export type TimeUnit = "ms" | "s" | "min" | "h";

export const TIME_UNITS: Readonly<
  Record<TimeUnit, { readonly name: string; readonly ms: number }>
> = {
  ms: { name: "milliseconds", ms: 1 },
  s: { name: "seconds", ms: 1_000 },
  min: { name: "minutes", ms: 60_000 },
  h: { name: "hours", ms: 3_600_000 },
};

export interface ServiceDraft {
  readonly kind: ServiceTime["kind"];
  /** Minimum, estimate or mean. */
  readonly first: string;
  /** Maximum in time units, or variation in percent. Unused for a mean. */
  readonly second: string;
}

export interface ClassDraft {
  readonly id: string;
  readonly name: string;
  readonly share: string;
  readonly priority: string;
}

export interface StageDraft {
  readonly id: string;
  readonly name: string;
  readonly capacity: string;
  readonly discipline: QueueDiscipline["type"];
  readonly maxWait: string;
  readonly service: Readonly<Record<string, ServiceDraft>>;
}

/** What the form holds: text as typed, so that nothing is lost on errors. */
export interface ScenarioDraft {
  readonly name: string;
  readonly entities: string;
  readonly seed: string;
  readonly numericSeed: boolean;
  readonly ratePerHour: string;
  readonly horizon: string;
  readonly horizonUnit: TimeUnit;
  readonly maxEntities: string;
  /** Unit of service times, waits and patience. */
  readonly unit: TimeUnit;
  readonly patience: {
    readonly enabled: boolean;
    readonly min: string;
    readonly max: string;
  };
  readonly classes: readonly ClassDraft[];
  readonly stages: readonly StageDraft[];
  readonly maxEvents: string;
  /** In the horizon unit. */
  readonly maxTime: string;
}

/** Keyed by scenario path, for example `stages[1].capacity`. */
export type DraftErrors = Readonly<Record<string, string>>;

const inUnit = (ms: number, unit: TimeUnit): string =>
  String(Number((ms / TIME_UNITS[unit].ms).toFixed(8)));

function serviceTimes(time: ServiceTime): readonly number[] {
  switch (time.kind) {
    case "UNIFORM":
      return [time.minMs, time.maxMs];
    case "ESTIMATE":
      return [time.estimatedMs];
    case "EXPONENTIAL":
      return [time.meanMs];
  }
}

/** The largest unit that shows every time with at most one decimal. */
function clearestUnit(times: readonly number[]): TimeUnit {
  return (
    (["h", "min", "s"] as const).find((unit) =>
      times.every((ms) => {
        const value = ms / TIME_UNITS[unit].ms;
        return (
          value >= 0.5 && Math.abs(value * 10 - Math.round(value * 10)) < 1e-9
        );
      }),
    ) ?? "ms"
  );
}

export function draftFromScenario(scenario: SerialScenario): ScenarioDraft {
  const { arrival, patienceMs, classes, stages, safety } = scenario;
  const unit = clearestUnit([
    ...stages.flatMap(({ service }) =>
      Object.values(service).flatMap(serviceTimes),
    ),
    ...(patienceMs === null ? [] : [patienceMs.min, patienceMs.max]),
  ]);
  const horizonUnit = clearestUnit([arrival.horizonMs]);
  return {
    name: scenario.name,
    entities: scenario.entities,
    seed: String(scenario.seed),
    numericSeed: typeof scenario.seed === "number",
    ratePerHour: String(arrival.ratePerHour),
    horizon: inUnit(arrival.horizonMs, horizonUnit),
    horizonUnit,
    maxEntities: String(arrival.maxEntities),
    unit,
    patience: {
      enabled: patienceMs !== null,
      min: patienceMs === null ? "" : inUnit(patienceMs.min, unit),
      max: patienceMs === null ? "" : inUnit(patienceMs.max, unit),
    },
    classes: classes.map(({ id, name, probability, priority }) => ({
      id,
      name,
      share: String(Number((probability * 100).toFixed(8))),
      priority: String(priority),
    })),
    stages: stages.map(({ id, name, capacity, discipline, service }) => ({
      id,
      name,
      capacity: String(capacity),
      discipline: discipline.type,
      maxWait:
        discipline.type === "FIFO" ? "" : inUnit(discipline.maxWaitMs, unit),
      service: Object.fromEntries(
        Object.entries(service).map(([classId, time]) => [
          classId,
          {
            kind: time.kind,
            first: inUnit(serviceTimes(time)[0] ?? 0, unit),
            second:
              time.kind === "UNIFORM"
                ? inUnit(time.maxMs, unit)
                : time.kind === "ESTIMATE"
                  ? String(Number((time.variation * 100).toFixed(8)))
                  : "",
          },
        ]),
      ),
    })),
    maxEvents: String(safety.maxEvents),
    maxTime: inUnit(safety.maxSimulatedTimeMs, horizonUnit),
  };
}

const number = (text: string): number =>
  text.trim() === "" ? Number.NaN : Number(text);

const milliseconds = (text: string, unit: TimeUnit): number =>
  Math.round(number(text) * TIME_UNITS[unit].ms);

/** Shows the same times in another unit. Text that is no number stays. */
export function changeUnit(
  draft: ScenarioDraft,
  unit: TimeUnit,
): ScenarioDraft {
  const convert = (text: string): string => {
    const ms = milliseconds(text, draft.unit);
    return Number.isFinite(ms) ? inUnit(ms, unit) : text;
  };
  return {
    ...draft,
    unit,
    patience: {
      ...draft.patience,
      min: convert(draft.patience.min),
      max: convert(draft.patience.max),
    },
    stages: draft.stages.map((stage) => ({
      ...stage,
      maxWait: convert(stage.maxWait),
      service: Object.fromEntries(
        Object.entries(stage.service).map(([id, time]) => [
          id,
          {
            ...time,
            first: convert(time.first),
            second:
              time.kind === "UNIFORM" ? convert(time.second) : time.second,
          },
        ]),
      ),
    })),
  };
}

function toScenario(draft: ScenarioDraft): unknown {
  const time = (text: string): number => milliseconds(text, draft.unit);
  const service = ({ kind, first, second }: ServiceDraft): ServiceTime =>
    kind === "UNIFORM"
      ? { kind, minMs: time(first), maxMs: time(second) }
      : kind === "ESTIMATE"
        ? { kind, estimatedMs: time(first), variation: number(second) / 100 }
        : { kind, meanMs: time(first) };
  return {
    schemaVersion: 2,
    name: draft.name,
    entities: draft.entities,
    seed:
      draft.numericSeed && /^\d+$/.test(draft.seed)
        ? Number(draft.seed)
        : draft.seed,
    arrival: {
      ratePerHour: number(draft.ratePerHour),
      horizonMs: milliseconds(draft.horizon, draft.horizonUnit),
      maxEntities: number(draft.maxEntities),
    },
    classes: draft.classes.map(({ id, name, share, priority }) => ({
      id,
      name,
      probability: number(share) / 100,
      priority: number(priority),
    })),
    patienceMs: draft.patience.enabled
      ? { min: time(draft.patience.min), max: time(draft.patience.max) }
      : null,
    stages: draft.stages.map((stage) => ({
      id: stage.id,
      name: stage.name,
      capacity: number(stage.capacity),
      discipline:
        stage.discipline === "FIFO"
          ? { type: "FIFO" }
          : { type: stage.discipline, maxWaitMs: time(stage.maxWait) },
      service: Object.fromEntries(
        Object.entries(stage.service).map(([id, value]) => [
          id,
          service(value),
        ]),
      ),
    })),
    safety: {
      maxEvents: number(draft.maxEvents),
      maxSimulatedTimeMs: milliseconds(draft.maxTime, draft.horizonUnit),
    },
  };
}

/** Turns an engine message into one for the form, with units people entered. */
function explain(detail: string): readonly [path: string, message: string] {
  if (detail.startsWith("class probabilities")) {
    return ["classes", "The shares must add up to 100%."];
  }
  const [path = "", ...words] = detail.split(" ");
  const isTime = /(Ms|patienceMs\.(min|max))$/.test(path);
  const range = /between ([\d.]+) and ([\d.]+)/.exec(detail);
  if (range !== null && isTime) {
    return [
      path,
      `Enter a time between ${formatDuration(Number(range[1]))} and ${formatDuration(Number(range[2]))}.`,
    ];
  }
  if (/probability$|variation$/.test(path)) {
    return [path, "Enter a percentage between 0 and 100."];
  }
  if (path === "patienceMs.min" || path.endsWith(".minMs")) {
    return [path, "The shortest time must not exceed the longest."];
  }
  if (path === "safety.maxSimulatedTimeMs") {
    return [path, "The time limit must be at least the arrival period."];
  }
  const rest = words.join(" ");
  return [path, `${rest.charAt(0).toUpperCase()}${rest.slice(1)}`];
}

export type ParsedDraft =
  | { readonly scenario: SerialScenario; readonly errors: null }
  | { readonly scenario: null; readonly errors: DraftErrors };

export function parseDraft(draft: ScenarioDraft): ParsedDraft {
  try {
    return { scenario: parseSerialScenario(toScenario(draft)), errors: null };
  } catch (error) {
    if (!(error instanceof ConfigurationError)) {
      throw error;
    }
    const errors: Record<string, string> = {};
    for (const [path, message] of error.details.map(explain)) {
      errors[path] ??= message;
    }
    return { scenario: null, errors };
  }
}

/** A short ID that none of the others uses. */
export function freeId(prefix: string, used: readonly string[]): string {
  let suffix = used.length + 1;
  while (used.includes(`${prefix}-${suffix}`)) {
    suffix += 1;
  }
  return `${prefix}-${suffix}`;
}

export function updateStage(
  draft: ScenarioDraft,
  id: string,
  change: Partial<StageDraft>,
): ScenarioDraft {
  return {
    ...draft,
    stages: draft.stages.map((stage) => {
      if (stage.id !== id) {
        return stage;
      }
      const next = { ...stage, ...change };
      // Choosing a rule with a limit suggests ten times the mean service.
      if (
        change.discipline === undefined ||
        next.discipline === "FIFO" ||
        next.maxWait !== ""
      ) {
        return next;
      }
      const firsts = Object.values(next.service)
        .map(({ first }) => number(first))
        .filter(Number.isFinite);
      const mean =
        firsts.reduce((sum, value) => sum + value, 0) /
        Math.max(1, firsts.length);
      return { ...next, maxWait: String(Math.max(1, Math.round(mean * 10))) };
    }),
  };
}
