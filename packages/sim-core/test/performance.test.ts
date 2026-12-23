import { describe, expect, it } from "vitest";

import { createSimulation, LOCAL_LIMITS } from "../src/index.js";
import { makeScenario } from "./fixtures.js";

// The largest accepted run once never finished, because the cost of each event
// grew with the history. The budget is many times the normal duration, so that
// it fails on a change of complexity and not on a slow computer.
describe("performance regression", () => {
  it("finishes the largest version 1 run", () => {
    const base = makeScenario({
      seed: "largest",
      maxCustomers: LOCAL_LIMITS.maxCustomers,
      horizonMs: LOCAL_LIMITS.maxHorizonMs,
      maxEvents: LOCAL_LIMITS.maxEvents,
      maxSimulatedTimeMs: LOCAL_LIMITS.maxSimulatedTimeMs,
    });
    // Fast enough that the customer limit is reached and queues grow long.
    const simulation = createSimulation({
      ...base,
      arrival: { ...base.arrival, ratePerHour: 600 },
    });
    const started = performance.now();
    const summary = simulation.runToCompletion();
    expect(performance.now() - started).toBeLessThan(10_000);
    expect(summary.metrics.arrivedCustomers).toBe(LOCAL_LIMITS.maxCustomers);
  }, 30_000);
});
