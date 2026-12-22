import {
  createSimulation,
  DEFAULT_SCENARIO,
  DeterministicRandom,
  digest,
  generateWorkload,
  type DomainEvent,
  type ScenarioConfig,
} from "../../src/index.js";

export const SWEEP_SIZE = 400;
export const SWEEP_BATCH = 50;

function sweepScenario(
  index: number,
  random: DeterministicRandom,
): ScenarioConfig {
  const patience = random.integer(30, 400) * 1_000;
  return {
    ...structuredClone(DEFAULT_SCENARIO),
    name: "sweep",
    seed: `sweep-${index}`,
    arrival: {
      ratePerHour: random.integer(5, 200),
      horizonMs: random.integer(10, 90) * 60_000,
      maxCustomers: random.integer(1, 120),
    },
    resources: {
      orderStations: random.integer(1, 4),
      kitchenWorkers: random.integer(1, 5),
      pickupStations: random.integer(1, 3),
    },
    patienceMs: {
      min: patience,
      max: patience + random.integer(0, 600) * 1_000,
    },
    kitchenStrategy: random.next() < 0.5 ? "FIFO" : "SEPT_AGING",
    ageing: { maxWaitMs: random.integer(1, 20) * 60_000 },
  };
}

function totalWait(events: readonly DomainEvent[], ...types: string[]): number {
  return events
    .filter((event) => types.includes(event.type))
    .reduce((sum, event) => sum + Number(event.payload.waitedMs), 0);
}

function orderIds(events: readonly DomainEvent[], type: string): unknown[] {
  return events
    .filter((event) => event.type === type)
    .map((event) => event.payload.orderId);
}

/** Returns every violated property, so a failure names what broke and where. */
export function runSweepBatch(batch: number): {
  readonly violations: readonly string[];
  readonly digest: string;
} {
  const violations: string[] = [];
  const digests: string[] = [];
  const first = batch * SWEEP_BATCH;
  for (let index = first; index < first + SWEEP_BATCH; index += 1) {
    const check = (name: string, holds: boolean): void => {
      if (!holds) {
        violations.push(`scenario ${index}: ${name}`);
      }
    };
    const random = new DeterministicRandom(index + 1);
    const config = sweepScenario(index, random);
    const workload = generateWorkload(config);
    const simulation = createSimulation(config, workload);
    const summary = simulation.runToCompletion();
    const events = simulation.getEvents();
    const { metrics } = summary;
    const elapsed = summary.simulatedDurationMs;

    check("completes", summary.isComplete);
    check(
      "conserves customers",
      metrics.arrivedCustomers === workload.customers.length &&
        metrics.completedCustomers + metrics.abandonedCustomers ===
          metrics.arrivedCustomers,
    );
    // Little's law, exact for a run that starts and ends empty: the time
    // integral of queue length equals the sum of individual waits.
    for (const [queue, wait] of [
      [
        metrics.queue.ordering,
        totalWait(events, "OrderTakingStarted", "CustomerAbandoned"),
      ],
      [metrics.queue.kitchen, totalWait(events, "PreparationStarted")],
      [metrics.queue.pickup, totalWait(events, "PickupStarted")],
    ] as const) {
      check(
        "satisfies Little's law",
        Math.abs(queue.averageLength * elapsed - wait) <=
          1e-9 * Math.max(1, wait),
      );
    }
    check(
      "keeps utilisation within 0-1",
      Object.values(metrics.utilisation).every(
        (value) => value >= 0 && value <= 1,
      ),
    );
    if (config.kitchenStrategy === "FIFO") {
      check(
        "serves the kitchen in FIFO order",
        orderIds(events, "OrderJoinedKitchenQueue").join() ===
          orderIds(events, "PreparationStarted").join(),
      );
    }

    const interrupted = createSimulation(config, workload);
    interrupted.start();
    while (interrupted.advance(random.integer(1, 40)).status === "RUNNING") {
      if (random.next() < 0.2) {
        interrupted.pause();
        if (interrupted.step().status !== "PAUSED") {
          break;
        }
        interrupted.resume();
      }
    }
    const second = interrupted.getSummary();
    check(
      "is independent of batching and pauses",
      second.operationalEventDigest === summary.operationalEventDigest &&
        second.finalStateDigest === summary.finalStateDigest,
    );
    simulation.reset();
    check(
      "repeats after reset",
      simulation.runToCompletion().eventDigest === summary.eventDigest,
    );
    digests.push(summary.operationalEventDigest, digest(metrics));
  }
  return { violations, digest: digest(digests) };
}
