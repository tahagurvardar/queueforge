import type {
  QueueDiscipline,
  SerialScenario,
  ServiceTime,
} from "../../src/index.js";

export const HOUR = 3_600_000;

export function singleStage(
  service: ServiceTime,
  capacity = 1,
  overrides: Partial<SerialScenario> = {},
): SerialScenario {
  return {
    schemaVersion: 2,
    name: "Single stage",
    entities: "jobs",
    seed: "single",
    arrival: { ratePerHour: 60, horizonMs: 168 * HOUR, maxEntities: 20_000 },
    classes: [{ id: "job", name: "Job", probability: 1, priority: 0 }],
    patienceMs: null,
    stages: [
      {
        id: "work",
        name: "Work",
        capacity,
        discipline: { type: "FIFO" },
        service: { job: service },
      },
    ],
    safety: { maxEvents: 1_000_000, maxSimulatedTimeMs: 720 * HOUR },
    ...overrides,
  };
}

/** Three classes with fixed service times of 10, 20 and 30 seconds. */
export function threeClasses(discipline: QueueDiscipline): SerialScenario {
  const fixed = (ms: number): ServiceTime => ({
    kind: "UNIFORM",
    minMs: ms,
    maxMs: ms,
  });
  return singleStage(fixed(1), 1, {
    arrival: { ratePerHour: 60, horizonMs: HOUR, maxEntities: 100 },
    classes: [
      { id: "short", name: "Short", probability: 0.4, priority: 2 },
      { id: "middle", name: "Middle", probability: 0.3, priority: 1 },
      { id: "long", name: "Long", probability: 0.3, priority: 0 },
    ],
    stages: [
      {
        id: "work",
        name: "Work",
        capacity: 1,
        discipline,
        service: {
          short: fixed(10_000),
          middle: fixed(20_000),
          long: fixed(30_000),
        },
      },
    ],
  });
}
