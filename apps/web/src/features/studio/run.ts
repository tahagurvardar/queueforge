import {
  generateSerialWorkload,
  parseSerialScenario,
  SerialSimulation,
  type SerialScenario,
} from "@queueforge/sim-core";

import { MAX_RECORDED_EVENTS, type RunOutput } from "./protocol";

/** Runs a scenario to its end and records it when it is short enough. */
export function runScenario(input: SerialScenario): RunOutput {
  const scenario = parseSerialScenario(input);
  const workload = generateSerialWorkload(scenario);
  // Per entity: three events per stage and one for leaving.
  const mostEvents =
    workload.entities.length * (scenario.stages.length * 3 + 1) + 1;
  const recordEvents = mostEvents <= MAX_RECORDED_EVENTS;
  const simulation = new SerialSimulation(scenario, workload, { recordEvents });
  const result = simulation.run();
  return {
    scenario,
    result,
    recording: recordEvents
      ? {
          events: simulation.eventsAfter(0),
          classOf: workload.entities.map(({ classIndex }) => classIndex),
        }
      : null,
  };
}
