/// <reference lib="webworker" />

import { parseExperimentSpec, runReplication } from "@queueforge/sim-core";

import type {
  EngineRequest,
  EngineResponse,
} from "../features/studio/protocol";
import { runScenario } from "../features/studio/run";

declare const self: DedicatedWorkerGlobalScope;

const send = (response: EngineResponse): void => self.postMessage(response);

self.onmessage = ({ data }: MessageEvent<EngineRequest>): void => {
  try {
    if (data.type === "RUN") {
      send({ type: "RAN", output: runScenario(data.scenario) });
      return;
    }
    const spec = parseExperimentSpec(data.spec);
    for (let index = 0; index < spec.replications; index += 1) {
      send({ type: "REPLICATION", result: runReplication(spec, index) });
    }
    send({ type: "FINISHED" });
  } catch (error) {
    send({
      type: "FAILED",
      message: error instanceof Error ? error.message : "The run failed.",
    });
  }
};
