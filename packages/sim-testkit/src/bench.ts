import os from "node:os";

import {
  createSimulation,
  DEFAULT_SCENARIO,
  ENGINE_VERSION,
  generateWorkload,
  LOCAL_LIMITS,
  type KitchenStrategy,
  type ScenarioConfig,
} from "@queueforge/sim-core";

/** The saturated-kitchen workload used for the v1.0.0 baseline. */
function saturatedKitchen(customers: number, workers: number): ScenarioConfig {
  return {
    ...structuredClone(DEFAULT_SCENARIO),
    name: `bench-${customers}`,
    seed: "bench",
    arrival: {
      ratePerHour: 600,
      horizonMs: 480 * 60_000,
      maxCustomers: customers,
    },
    resources: { orderStations: 8, kitchenWorkers: workers, pickupStations: 4 },
    patienceMs: { min: 3_600_000, max: 7_200_000 },
    safety: {
      maxEvents: LOCAL_LIMITS.maxEvents,
      maxSimulatedTimeMs: LOCAL_LIMITS.maxSimulatedTimeMs,
    },
  };
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.floor(sorted.length / 2)] ?? Number.NaN;
}

const rounded = (value: number): number => Number(value.toFixed(1));
const freeMemoryMb = (): number => Math.round(os.freemem() / 1_048_576);
const RUNS = 7;

const report = {
  measuredAt: new Date().toISOString(),
  engineVersion: ENGINE_VERSION,
  environment: {
    node: process.version,
    platform: `${process.platform} ${os.release()}`,
    cpu: os.cpus()[0]?.model.trim(),
    logicalCpus: os.cpus().length,
    totalMemoryMb: Math.round(os.totalmem() / 1_048_576),
    freeMemoryMbBefore: freeMemoryMb(),
  },
  runsPerCase: RUNS,
  cases: [] as Record<string, unknown>[],
  freeMemoryMbAfter: 0,
};

for (const [customers, workers] of [
  [100, 2],
  [300, 2],
  [600, 2],
  [1_000, 3],
  [2_000, 4],
] as const) {
  for (const strategy of ["FIFO", "SEPT_AGING"] as KitchenStrategy[]) {
    const config = saturatedKitchen(customers, workers);
    const engine: number[] = [];
    const endToEnd: number[] = [];
    let digest = "";
    for (let run = 0; run < RUNS; run += 1) {
      const begun = performance.now();
      const simulation = createSimulation(
        config,
        generateWorkload(config),
        strategy,
      );
      simulation.start();
      const started = performance.now();
      while (simulation.advance(1_000).status === "RUNNING");
      engine.push(performance.now() - started);
      const summary = simulation.getSummary();
      endToEnd.push(performance.now() - begun);
      if (!summary.isComplete || (run > 0 && summary.eventDigest !== digest)) {
        throw new Error(`Benchmark case ${customers}/${strategy} is invalid.`);
      }
      digest = summary.eventDigest;
    }
    report.cases.push({
      customers,
      workers,
      strategy,
      engineMs: {
        median: rounded(median(engine)),
        min: rounded(Math.min(...engine)),
        max: rounded(Math.max(...engine)),
      },
      endToEndMs: {
        median: rounded(median(endToEnd)),
        min: rounded(Math.min(...endToEnd)),
        max: rounded(Math.max(...endToEnd)),
      },
      eventDigest: digest,
    });
  }
}
report.freeMemoryMbAfter = freeMemoryMb();
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
