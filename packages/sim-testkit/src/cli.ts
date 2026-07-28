import {
  compareStrategies,
  DEFAULT_SCENARIO,
  generateWorkload,
  type SimulationSummary,
} from "@queueforge/sim-core";

function compact(summary: SimulationSummary): Record<string, unknown> {
  return {
    status: summary.status,
    strategy: summary.strategy,
    simulatedDurationMs: summary.simulatedDurationMs,
    completed: summary.metrics.completedCustomers,
    abandoned: summary.metrics.abandonedCustomers,
    meanKitchenWaitMs: Math.round(summary.metrics.kitchenWait.meanMs),
    p95KitchenWaitMs: Math.round(summary.metrics.kitchenWait.p95Ms),
    throughputPerHour: Number(summary.metrics.throughputPerHour.toFixed(2)),
    eventDigest: summary.eventDigest,
    finalStateDigest: summary.finalStateDigest,
  };
}

const workload = generateWorkload(DEFAULT_SCENARIO);
const result = compareStrategies(DEFAULT_SCENARIO, workload);

process.stdout.write(
  `${JSON.stringify(
    {
      scenario: DEFAULT_SCENARIO.name,
      workloadCustomers: workload.customers.length,
      workloadDigest: result.workloadDigest,
      fifo: compact(result.fifo),
      septAging: compact(result.septAging),
    },
    null,
    2,
  )}\n`,
);
