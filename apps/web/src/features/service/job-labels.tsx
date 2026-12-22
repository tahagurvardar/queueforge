import type { JobEventView, JobState } from "@queueforge/api-client";
import type { ReactNode } from "react";

import { State, type Tone } from "@/components/kit";
import { formatDuration } from "@/lib/format";

const JOB_STATES: Readonly<Record<JobState, readonly [Tone, string]>> = {
  QUEUED: ["waiting", "Waiting"],
  RUNNING: ["working", "Running"],
  SUCCEEDED: ["good", "Finished"],
  FAILED: ["bad", "Failed"],
  CANCELLED: ["neutral", "Cancelled"],
  DEAD: ["bad", "Gave up"],
};

export function JobStateLabel({
  state,
}: {
  readonly state: JobState;
}): ReactNode {
  const [tone, name] = JOB_STATES[state];
  return <State tone={tone}>{name}</State>;
}

export const isActive = (state: JobState): boolean =>
  state === "QUEUED" || state === "RUNNING";

const ERROR_HELP: Readonly<Record<string, string>> = {
  LEASE_EXPIRED: "The worker stopped answering, for example after a crash.",
  TIMEOUT: "One attempt took longer than the service allows.",
  THREAD_CRASHED: "The simulation thread ended unexpectedly.",
  STORAGE_ERROR: "The database did not accept a write.",
  SIMULATION_FAILED: "The simulation itself failed, so it was not repeated.",
  NONDETERMINISTIC_RESULT:
    "A repeated replication gave another result. This should never happen; please report it.",
};

export const explainJobError = (code: string): string | undefined =>
  ERROR_HELP[code];

export function describeJobEvent({ type, detail }: JobEventView): string {
  switch (type) {
    case "QUEUED":
      return "Submitted";
    case "STARTED":
      return `Attempt ${Number(detail.attempt)} started${
        Number(detail.resumedFrom) > 0
          ? `, keeping ${Number(detail.resumedFrom)} finished replications`
          : ""
      }`;
    case "LEASE_EXPIRED":
      return `Attempt ${Number(detail.attempt)} was lost: the worker stopped answering`;
    case "ATTEMPT_FAILED":
      return `Attempt ${Number(detail.attempt)} failed (${String(detail.code)})`;
    case "RETRY_SCHEDULED":
      return `Next attempt after ${formatDuration(Number(detail.delayMs))}`;
    case "CANCEL_REQUESTED":
      return "Cancellation requested";
    case "RELEASED":
      return "Returned to the queue because the worker shut down";
    case "SUCCEEDED":
      return "Finished";
    case "FAILED":
      return "Failed for good";
    case "DEAD":
      return "Gave up after the last allowed attempt";
    case "CANCELLED":
      return "Cancelled";
    case "IMPORTED":
      return "Imported from a file";
    default:
      return type;
  }
}
