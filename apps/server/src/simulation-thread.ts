import { parentPort, workerData } from "node:worker_threads";

import {
  parseExperimentSpec,
  runReplication,
  type ReplicationResult,
} from "@queueforge/sim-core";

export interface ThreadInput {
  readonly spec: unknown;
  readonly pending: readonly number[];
}

export type ThreadMessage =
  | { readonly type: "RESULT"; readonly result: ReplicationResult }
  | { readonly type: "FAILED"; readonly message: string };

const send = (message: ThreadMessage): void => parentPort?.postMessage(message);

try {
  const { spec, pending } = workerData as ThreadInput;
  const parsed = parseExperimentSpec(spec);
  for (const index of pending) {
    send({ type: "RESULT", result: runReplication(parsed, index) });
  }
} catch (error) {
  // The same input fails again, so the job must not be retried.
  send({
    type: "FAILED",
    message: error instanceof Error ? error.message : "The simulation failed.",
  });
}
