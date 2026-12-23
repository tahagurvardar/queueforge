import { describe, expect, it } from "vitest";

import {
  ConfigurationError,
  createSimulation,
  DEFAULT_SCENARIO,
  DeterministicRandom,
  generateSerialWorkload,
  generateWorkload,
  meanConfidenceInterval,
  parseSerialScenario,
  SERIAL_TEMPLATES,
  serialScenarioFromV1,
  SerialSimulation,
  serialWorkloadFromV1,
  type QueueDiscipline,
  type ScenarioConfig,
  type SerialScenario,
  type ServiceTime,
} from "../../src/index.js";
import { sealWorkload } from "../../src/serial/workload.js";
import { HOUR, singleStage, threeClasses } from "./fixtures.js";

const templates = SERIAL_TEMPLATES.map(
  ({ id, scenario }) => [id, scenario] as const,
);
const FIFO: QueueDiscipline = { type: "FIFO" };

describe("restaurant behaviour carried over from version 1", () => {
  function randomRestaurant(index: number): ScenarioConfig {
    const random = new DeterministicRandom(index);
    const isBounded = index % 10 === 0;
    return {
      ...structuredClone(DEFAULT_SCENARIO),
      seed: `equivalence-${index}`,
      arrival: {
        // Bounded runs need enough demand to always reach their bound.
        ratePerHour: random.integer(isBounded ? 100 : 5, 200),
        horizonMs: random.integer(isBounded ? 60 : 10, 90) * 60_000,
        maxCustomers: random.integer(isBounded ? 40 : 1, 120),
      },
      resources: {
        orderStations: random.integer(1, 4),
        kitchenWorkers: random.integer(1, 5),
        pickupStations: random.integer(1, 3),
      },
      kitchenStrategy: index % 2 === 0 ? "FIFO" : "SEPT_AGING",
      ageing: { maxWaitMs: random.integer(1, 20) * 60_000 },
      safety: isBounded
        ? {
            maxEvents: index % 20 === 0 ? random.integer(5, 60) : 20_000,
            maxSimulatedTimeMs: 90 * 60_000,
          }
        : DEFAULT_SCENARIO.safety,
    };
  }

  const batches = Array.from({ length: 10 }, (_, batch) => batch * 20);

  it.each(batches)(
    "gives every customer the same times, from seed %s",
    (first) => {
      const endings = new Set<string>();
      for (let index = first; index < first + 20; index += 1) {
        const config = randomRestaurant(index);
        const plan = generateWorkload(config);
        const v1 = createSimulation(config, plan);
        const v1Summary = v1.runToCompletion();
        const v1State = v1.getSnapshot();
        const v2 = new SerialSimulation(
          serialScenarioFromV1(config),
          serialWorkloadFromV1(plan, config),
        );
        const result = v2.run();
        endings.add(String(result.stopReason));

        const orders = new Map(
          v1State.orders.map((order) => [order.customerId, order]),
        );
        expect(
          v2.getEntities().map((entity) => ({
            state: entity.state === "ABANDONED" || entity.state === "COMPLETED",
            arrivedAt: entity.arrivedAt,
            orderedAt: entity.startedAt[0] ?? null,
            queuedAt: entity.queuedAt[1] ?? null,
            startedAt: entity.startedAt[1] ?? null,
            readyAt: entity.servedAt[1] ?? null,
            pickupAt: entity.startedAt[2] ?? null,
            completedAt: entity.servedAt[2] ?? null,
          })),
          config.seed.toString(),
        ).toEqual(
          v1State.customers.map((customer) => {
            const order = orders.get(customer.customerId);
            return {
              state:
                customer.state === "ABANDONED" ||
                customer.state === "COMPLETED",
              arrivedAt: customer.arrivedAt,
              orderedAt: customer.orderTakingStartedAt,
              queuedAt: order?.createdAt ?? null,
              startedAt: order?.preparationStartedAt ?? null,
              readyAt: order?.readyAt ?? null,
              pickupAt: order?.pickupStartedAt ?? null,
              completedAt: customer.completedAt,
            };
          }),
        );
        expect(result.stopReason).toBe(v1Summary.terminationReason);
        expect(result.simulatedMs).toBe(v1Summary.simulatedDurationMs);
        expect(result.processedEvents).toBe(v1Summary.processedScheduledEvents);

        const [ordering, kitchen, pickup] = result.metrics.stages;
        const old = v1Summary.metrics;
        for (const [stage, queue, utilisation, wait] of [
          [
            ordering,
            old.queue.ordering,
            old.utilisation.ORDER_STATION,
            old.orderWait,
          ],
          [
            kitchen,
            old.queue.kitchen,
            old.utilisation.KITCHEN_WORKER,
            old.kitchenWait,
          ],
          [
            pickup,
            old.queue.pickup,
            old.utilisation.PICKUP_STATION,
            old.pickupWait,
          ],
        ] as const) {
          expect(stage?.averageQueue).toBeCloseTo(queue.averageLength, 9);
          expect(stage?.maximumQueue).toBe(queue.maximumLength);
          expect(stage?.nonEmptyRatio).toBeCloseTo(queue.nonEmptyRatio, 9);
          expect(stage?.utilisation).toBeCloseTo(utilisation, 9);
          expect(stage?.wait.observations).toBe(wait.observations);
          expect(stage?.wait.mean ?? 0).toBeCloseTo(wait.meanMs, 6);
        }
      }
      expect(endings).toContain("COMPLETED");
      expect(endings).toContain("EVENT_LIMIT");
    },
  );
});

describe("agreement with queueing theory", () => {
  const exponential = (meanMs: number): ServiceTime => ({
    kind: "EXPONENTIAL",
    meanMs,
  });
  // One arrival per minute and 70% utilisation in every case.
  it.each<[string, ServiceTime, number, number]>([
    // Wq = rho / (mu - lambda)
    ["M/M/1", exponential(42_000), 1, 98_000],
    // Erlang C for offered load 1.4 is 0.576471; Wq = C / (2 mu - lambda)
    ["M/M/2", exponential(84_000), 2, 80_706],
    // Pollaczek-Khinchine without service variance: half of M/M/1
    ["M/D/1", { kind: "UNIFORM", minMs: 42_000, maxMs: 42_000 }, 1, 49_000],
  ])("%s mean wait", (_, service, capacity, expected) => {
    const means = Array.from({ length: 16 }, (__, replication) => {
      const { metrics } = new SerialSimulation(
        singleStage(service, capacity, { seed: `theory-${replication}` }),
      ).run();
      return metrics.stages[0]?.wait.mean ?? Number.NaN;
    });
    const interval = meanConfidenceInterval(means, 0.999);
    if (interval.status !== "OK") {
      throw new Error("Expected an interval.");
    }
    expect(interval.lower).toBeLessThan(expected);
    expect(interval.upper).toBeGreaterThan(expected);
    expect(interval.halfWidth / expected).toBeLessThan(0.1);
  });
});

describe("queue disciplines", () => {
  // All five wait while a first job is served from 1 s to 11 s.
  const arrivals = [0, 2, 1, 0, 1].map((classIndex, index) => ({
    arrivalAt: 2_000 + index,
    classIndex,
    patienceMs: null,
    serviceMs: [[10_000, 20_000, 30_000][classIndex] as number],
  }));
  const workload = sealWorkload([
    { arrivalAt: 1_000, classIndex: 0, patienceMs: null, serviceMs: [10_000] },
    ...arrivals,
  ]);
  const order = (discipline: QueueDiscipline): number[] => {
    const simulation = new SerialSimulation(
      threeClasses(discipline),
      workload,
      {
        recordEvents: true,
        fullAudit: true,
      },
    );
    simulation.run();
    return simulation
      .eventsAfter(0)
      .filter(({ type }) => type === "STARTED")
      .map(({ entity }) => entity as number);
  };

  it("serves in joining order with FIFO", () => {
    expect(order(FIFO)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("serves the shortest expected time first with SEPT", () => {
    expect(order({ type: "SEPT_AGING", maxWaitMs: HOUR })).toEqual([
      0, 1, 4, 3, 5, 2,
    ]);
  });

  it("serves the lowest priority number first with PRIORITY", () => {
    expect(order({ type: "PRIORITY_AGING", maxWaitMs: HOUR })).toEqual([
      0, 2, 3, 5, 1, 4,
    ]);
  });

  it("puts entries over the ageing limit first, oldest first", () => {
    // At 31 s every remaining entry has waited more than 25 s.
    expect(order({ type: "SEPT_AGING", maxWaitMs: 25_000 })).toEqual([
      0, 1, 4, 2, 3, 5,
    ]);
  });
});

describe.each(templates)("template %s", (_, scenario) => {
  const simulation = new SerialSimulation(scenario, undefined, {
    recordEvents: true,
    fullAudit: true,
  });
  const result = simulation.run();

  it("completes with real queueing and spare capacity", () => {
    expect(result.status).toBe("COMPLETED");
    expect(result.metrics.arrived).toBeGreaterThan(10);
    expect(result.metrics.bottleneckStageId).not.toBeNull();
    for (const stage of result.metrics.stages) {
      expect(stage.utilisation, stage.stageId).toBeGreaterThan(0.1);
      expect(stage.utilisation, stage.stageId).toBeLessThan(0.98);
    }
  });

  it("satisfies the exact accounting identities", () => {
    const { metrics, simulatedMs } = result;
    const entities = simulation.getEntities();
    const inside = entities.reduce(
      (sum, { arrivedAt, finishedAt }) =>
        sum + ((finishedAt ?? 0) - (arrivedAt ?? 0)),
      0,
    );
    // Little's law holds exactly on a finished run: L * T = sum of times inside.
    expect(metrics.averageInSystem * simulatedMs).toBeCloseTo(inside, 0);
    expect(metrics.completed + metrics.abandoned).toBe(metrics.arrived);
    metrics.stages.forEach((stage, index) => {
      const abandonedWait =
        index > 0
          ? 0
          : entities
              .filter(({ state }) => state === "ABANDONED")
              .reduce(
                (sum, { arrivedAt, finishedAt }) =>
                  sum + (finishedAt ?? 0) - (arrivedAt ?? 0),
                0,
              );
      const waited = (stage.wait.mean ?? 0) * stage.wait.observations;
      const served = (stage.service.mean ?? 0) * stage.service.observations;
      expect(stage.averageQueue * simulatedMs).toBeCloseTo(
        waited + abandonedWait,
        0,
      );
      expect(
        stage.utilisation *
          (scenario.stages[index]?.capacity ?? 0) *
          simulatedMs,
      ).toBeCloseTo(served, 0);
      expect(
        Object.values(stage.waitByClass).reduce(
          (sum, { observations }) => sum + observations,
          0,
        ),
      ).toBe(stage.wait.observations);
    });
  });

  it("gives the same digest in one go, in small steps and without events", () => {
    const stepped = new SerialSimulation(scenario);
    while (stepped.advance(7) > 0) {
      // Keep going until the run is over.
    }
    expect(stepped.result()).toEqual(result);
  });

  it("emits ordered events that lead to the final counts", () => {
    const events = simulation.eventsAfter(0);
    expect(events.map(({ sequence }) => sequence)).toEqual(
      events.map((__, index) => index + 1),
    );
    const count = (type: string): number =>
      events.filter((event) => event.type === type).length;
    expect(count("COMPLETED")).toBe(result.metrics.completed);
    expect(count("ABANDONED")).toBe(result.metrics.abandoned);
    expect(events.at(-1)?.type).toBe("RUN_COMPLETED");
    expect(
      simulation.eventsAfter(10, 5).map(({ sequence }) => sequence),
    ).toEqual([11, 12, 13, 14, 15]);
  });
});

describe("unfinished runs", () => {
  it("counts cut-off waits, services and lead times as censored", () => {
    const simulation = new SerialSimulation(
      singleStage({ kind: "EXPONENTIAL", meanMs: 120_000 }),
    );
    simulation.advance(200);
    simulation.stop();
    const { status, stopReason, metrics } = simulation.result();
    const { queue, servers } = simulation.snapshot().stages[0] ?? {
      queue: [],
      servers: [],
    };
    expect([status, stopReason]).toEqual(["STOPPED", "MANUAL_STOP"]);
    expect(queue.length).toBeGreaterThan(0);
    expect(metrics.stages[0]?.wait.censored).toBe(queue.length);
    expect(metrics.stages[0]?.service.censored).toBe(servers.length);
    expect(metrics.leadTime.censored).toBe(queue.length + servers.length);
    expect(() => simulation.stop()).toThrow(/STOP is not valid/);
  });

  it("completes at once without demand", () => {
    const scenario = singleStage({ kind: "EXPONENTIAL", meanMs: 1_000 });
    const { status, metrics } = new SerialSimulation(
      scenario,
      sealWorkload([]),
    ).run();
    expect(status).toBe("COMPLETED");
    expect(metrics.leadTime.mean).toBeNull();
  });
});

describe("demand", () => {
  const restaurant = templates[0]?.[1] as SerialScenario;

  it("stays the same when only capacity or discipline changes", () => {
    const changed = {
      ...restaurant,
      stages: restaurant.stages.map((stage) => ({
        ...stage,
        capacity: stage.capacity + 1,
        discipline: { type: "SEPT_AGING" as const, maxWaitMs: 60_000 },
      })),
    };
    expect(generateSerialWorkload(changed).digest).toBe(
      generateSerialWorkload(restaurant).digest,
    );
  });

  it("keeps other stages in step when one service time changes", () => {
    const [ordering, kitchen, pickup] = restaurant.stages;
    if (!ordering || !kitchen || !pickup) {
      throw new Error("Expected three stages.");
    }
    const fixed = { kind: "UNIFORM", minMs: 5, maxMs: 5 } as const;
    const changed = generateSerialWorkload({
      ...restaurant,
      stages: [
        ordering,
        {
          ...kitchen,
          service: { simple: fixed, standard: fixed, complex: fixed },
        },
        pickup,
      ],
    });
    const original = generateSerialWorkload(restaurant);
    const without = (workload: typeof original): unknown =>
      workload.entities.map(({ serviceMs, ...rest }) => ({
        ...rest,
        serviceMs: [serviceMs[0], serviceMs[2]],
      }));
    expect(without(changed)).toEqual(without(original));
  });

  it("rejects altered demand", () => {
    const workload = generateSerialWorkload(restaurant);
    expect(
      () =>
        new SerialSimulation(restaurant, {
          ...workload,
          entities: workload.entities.slice(1),
        }),
    ).toThrow(/damaged or does not match/);
  });
});

describe("corrupted state", () => {
  type Internals = {
    entities: { state: string; stage: number }[];
    stages: { queue: number[]; servers: (number | null)[]; busy: number }[];
    completed: number;
  };
  it.each<[string, (state: Internals) => void]>([
    ["a lost entry", ({ stages }) => stages[0]?.queue.pop()],
    [
      "a duplicated entry",
      ({ stages }) => stages[0]?.queue.push(stages[0].queue[0] as number),
    ],
    ["entries out of order", ({ stages }) => stages[0]?.queue.reverse()],
    [
      "a wrong busy count",
      ({ stages }) => void (stages[0] && (stages[0].busy = 0)),
    ],
    [
      "a wrong entity state",
      ({ entities, stages }) => {
        const entity = entities[stages[0]?.queue.at(-1) as number];
        if (entity) {
          entity.state = "COMPLETED";
        }
      },
    ],
    ["a wrong completion count", (state) => void (state.completed += 1)],
  ])("is detected: %s", (_, corrupt) => {
    const simulation = new SerialSimulation(
      singleStage({ kind: "EXPONENTIAL", meanMs: 240_000 }),
      undefined,
      { fullAudit: true },
    );
    simulation.advance(100);
    corrupt(simulation as unknown as Internals);
    expect(() => simulation.advance(1)).toThrow();
    expect(simulation.result().status).toBe("FAILED");
  });
});

describe("scenario validation", () => {
  const base = threeClasses(FIFO);
  const [stage] = base.stages;
  it.each<[string, unknown, RegExp]>([
    ["version", { ...base, schemaVersion: 1 }, /schemaVersion/],
    ["unknown field", { ...base, extra: 1 }, /extra is not a known field/],
    ["ambiguous seed", { ...base, seed: -1 }, /seed must be/],
    ["no stages", { ...base, stages: [] }, /stages must have/],
    ["duplicate stages", { ...base, stages: [stage, stage] }, /must be unique/],
    [
      "missing class service",
      { ...base, stages: [{ ...stage, service: {} }] },
      /service.short.kind/,
    ],
    [
      "discipline option that does not apply",
      {
        ...base,
        stages: [{ ...stage, discipline: { type: "FIFO", maxWaitMs: 1 } }],
      },
      /discipline.maxWaitMs is not a known field/,
    ],
    [
      "probabilities",
      { ...base, classes: base.classes.slice(1) },
      /must total 1/,
    ],
    ["null", null, /schemaVersion/],
  ])("rejects %s", (_, input, message) => {
    try {
      parseSerialScenario(input);
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigurationError);
      expect((error as ConfigurationError).details.join("\n")).toMatch(message);
      return;
    }
    throw new Error("Expected a configuration error.");
  });
});

describe("advance arguments", () => {
  it.each([0, -1, 1.5, Number.NaN, Number.NEGATIVE_INFINITY])(
    "rejects %s events without processing any",
    (count) => {
      const simulation = new SerialSimulation(
        singleStage({ kind: "EXPONENTIAL", meanMs: 120_000 }),
      );
      expect(() => simulation.advance(count)).toThrow(RangeError);
      expect(simulation.advance(1)).toBe(1);
    },
  );
});
