import type { SerialScenario } from "./types.js";
import { expectedServiceMs } from "./workload.js";

/**
 * Work arriving at each stage as a share of its capacity. At 1 or above the
 * queue grows for as long as work keeps arriving.
 */
export function expectedLoads(scenario: SerialScenario): readonly number[] {
  const perMs = scenario.arrival.ratePerHour / 3_600_000;
  return scenario.stages.map(({ capacity, service }) => {
    const meanMs = scenario.classes.reduce((sum, { id, probability }) => {
      const time = service[id];
      return time === undefined
        ? sum
        : sum + probability * expectedServiceMs(time);
    }, 0);
    return (perMs * meanMs) / capacity;
  });
}
