/// <reference lib="webworker" />

import { createComparisonWorkerRuntime } from "../features/comparison/runtime";

declare const self: DedicatedWorkerGlobalScope;

const runtime = createComparisonWorkerRuntime((response) => {
  self.postMessage(response);
});

self.onmessage = (event: MessageEvent<unknown>): void => {
  runtime.handleMessage(event.data);
};

self.addEventListener("close", () => runtime.dispose());
