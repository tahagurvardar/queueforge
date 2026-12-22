import type {
  ExperimentSpec,
  ReplicationResult,
  SerialScenario,
} from "@queueforge/sim-core";

import type { EngineRequest, EngineResponse, RunOutput } from "./protocol";

export class CancelledError extends Error {
  public constructor() {
    super("The run was cancelled.");
    this.name = "CancelledError";
  }
}

/** One worker per job. Ending the worker cancels it at once. */
function runJob<T>(
  request: EngineRequest,
  signal: AbortSignal | undefined,
  receive: (response: EngineResponse, finish: (value: T) => void) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(new CancelledError());
      return;
    }
    const worker = new Worker(
      new URL("../../workers/engine.worker.ts", import.meta.url),
      { type: "module" },
    );
    const end = (settle: () => void): void => {
      signal?.removeEventListener("abort", cancel);
      worker.terminate();
      settle();
    };
    const cancel = (): void => end(() => reject(new CancelledError()));
    signal?.addEventListener("abort", cancel);
    worker.onerror = () =>
      end(() => reject(new Error("The simulation worker stopped working.")));
    worker.onmessage = ({ data }: MessageEvent<EngineResponse>) => {
      if (data.type === "FAILED") {
        end(() => reject(new Error(data.message)));
        return;
      }
      receive(data, (value) => end(() => resolve(value)));
    };
    worker.postMessage(request);
  });
}

export function runInWorker(
  scenario: SerialScenario,
  signal?: AbortSignal,
): Promise<RunOutput> {
  return runJob<RunOutput>(
    { type: "RUN", scenario },
    signal,
    (data, finish) => {
      if (data.type === "RAN") {
        finish(data.output);
      }
    },
  );
}

export function runExperimentInWorker(
  spec: ExperimentSpec,
  onResult: (result: ReplicationResult) => void,
  signal?: AbortSignal,
): Promise<void> {
  return runJob<void>({ type: "EXPERIMENT", spec }, signal, (data, finish) => {
    if (data.type === "REPLICATION") {
      onResult(data.result);
    } else if (data.type === "FINISHED") {
      finish();
    }
  });
}
