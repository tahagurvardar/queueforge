import type {
  ExperimentSpec,
  ReplicationResult,
  SerialEvent,
  SerialResult,
  SerialScenario,
} from "@queueforge/sim-core";

/** Longer runs still give results, but are not recorded for playback. */
export const MAX_RECORDED_EVENTS = 150_000;

export type EngineRequest =
  | { readonly type: "RUN"; readonly scenario: SerialScenario }
  | { readonly type: "EXPERIMENT"; readonly spec: ExperimentSpec };

export interface Recording {
  readonly events: readonly SerialEvent[];
  /** Class of every entity, by entity number. */
  readonly classOf: readonly number[];
}

export interface RunOutput {
  readonly scenario: SerialScenario;
  readonly result: SerialResult;
  /** Null when the run is too long to play back. */
  readonly recording: Recording | null;
}

export type EngineResponse =
  | { readonly type: "RAN"; readonly output: RunOutput }
  | { readonly type: "REPLICATION"; readonly result: ReplicationResult }
  | { readonly type: "FINISHED" }
  | { readonly type: "FAILED"; readonly message: string };
