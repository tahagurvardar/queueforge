/// <reference lib="webworker" />

import { createSimulationWorkerRuntime } from "../features/simulation/runtime";

declare const self: DedicatedWorkerGlobalScope;

const runtime = createSimulationWorkerRuntime((response) => {
  self.postMessage(response);
});

self.onmessage = (event: MessageEvent<unknown>): void => {
  runtime.handleMessage(event.data);
};

self.addEventListener("close", () => {
  runtime.dispose();
});
