import type { ScenarioConfig, SimulationSummary } from "@queueforge/sim-core";

import { validateSimulationSummary } from "../persistence/validation";

export const COMPARISON_PROTOCOL_VERSION = 1 as const;

export interface RunComparisonCommand {
  readonly protocolVersion: typeof COMPARISON_PROTOCOL_VERSION;
  readonly type: "RUN_COMPARISON";
  readonly commandId: string;
  readonly jobId: string;
  readonly scenario: ScenarioConfig;
}

export interface DisposeComparisonCommand {
  readonly protocolVersion: typeof COMPARISON_PROTOCOL_VERSION;
  readonly type: "DISPOSE";
  readonly commandId: string;
  readonly jobId: string;
}

export type ComparisonWorkerCommand =
  RunComparisonCommand | DisposeComparisonCommand;

export interface ComparisonCompletedResponse {
  readonly protocolVersion: typeof COMPARISON_PROTOCOL_VERSION;
  readonly type: "COMPARISON_COMPLETED";
  readonly commandId: string;
  readonly jobId: string;
  readonly engineVersion: string;
  readonly configDigest: string;
  readonly workloadDigest: string;
  readonly fifo: SimulationSummary;
  readonly septAging: SimulationSummary;
}

export interface ComparisonReadyResponse {
  readonly protocolVersion: typeof COMPARISON_PROTOCOL_VERSION;
  readonly type: "COMPARISON_WORKER_READY";
  readonly commandId: null;
  readonly jobId: null;
}

export interface ComparisonErrorResponse {
  readonly protocolVersion: typeof COMPARISON_PROTOCOL_VERSION;
  readonly type: "COMPARISON_ERROR";
  readonly commandId: string | null;
  readonly jobId: string | null;
  readonly code: string;
  readonly message: string;
}

export interface ComparisonDisposedResponse {
  readonly protocolVersion: typeof COMPARISON_PROTOCOL_VERSION;
  readonly type: "COMPARISON_DISPOSED";
  readonly commandId: string;
  readonly jobId: string;
}

export type ComparisonWorkerResponse =
  | ComparisonCompletedResponse
  | ComparisonReadyResponse
  | ComparisonErrorResponse
  | ComparisonDisposedResponse;

type ParsedCommand =
  | { readonly ok: true; readonly command: ComparisonWorkerCommand }
  | {
      readonly ok: false;
      readonly commandId: string | null;
      readonly jobId: string | null;
      readonly code: string;
      readonly message: string;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readId(value: unknown): string | null {
  return typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= 128
    ? value
    : null;
}

export function parseComparisonCommand(input: unknown): ParsedCommand {
  if (!isRecord(input)) {
    return {
      ok: false,
      commandId: null,
      jobId: null,
      code: "MALFORMED_COMMAND",
      message: "Comparison commands must be plain objects.",
    };
  }
  const commandId = readId(input.commandId);
  const jobId = readId(input.jobId);
  if (
    commandId === null ||
    jobId === null ||
    input.protocolVersion !== COMPARISON_PROTOCOL_VERSION
  ) {
    return {
      ok: false,
      commandId,
      jobId,
      code:
        input.protocolVersion === COMPARISON_PROTOCOL_VERSION
          ? "MALFORMED_COMMAND"
          : "UNSUPPORTED_PROTOCOL_VERSION",
      message: `Comparison protocol version ${COMPARISON_PROTOCOL_VERSION} and valid identifiers are required.`,
    };
  }
  if (input.type === "RUN_COMPARISON" && isRecord(input.scenario)) {
    return {
      ok: true,
      command: input as unknown as RunComparisonCommand,
    };
  }
  if (input.type === "DISPOSE") {
    return {
      ok: true,
      command: input as unknown as DisposeComparisonCommand,
    };
  }
  return {
    ok: false,
    commandId,
    jobId,
    code: "INVALID_PAYLOAD",
    message: "The comparison command type or scenario payload is invalid.",
  };
}

export function isComparisonWorkerResponse(
  input: unknown,
): input is ComparisonWorkerResponse {
  if (
    !isRecord(input) ||
    input.protocolVersion !== COMPARISON_PROTOCOL_VERSION ||
    typeof input.type !== "string"
  ) {
    return false;
  }
  if (input.type === "COMPARISON_WORKER_READY") {
    return input.commandId === null && input.jobId === null;
  }
  if (input.type === "COMPARISON_ERROR") {
    return (
      (input.commandId === null || readId(input.commandId) !== null) &&
      (input.jobId === null || readId(input.jobId) !== null) &&
      typeof input.code === "string" &&
      input.code.length > 0 &&
      input.code.length <= 128 &&
      typeof input.message === "string" &&
      input.message.length > 0 &&
      input.message.length <= 1024
    );
  }
  if (readId(input.commandId) === null || readId(input.jobId) === null) {
    return false;
  }
  if (input.type === "COMPARISON_DISPOSED") {
    return true;
  }
  if (
    input.type !== "COMPARISON_COMPLETED" ||
    typeof input.engineVersion !== "string" ||
    input.engineVersion.length === 0 ||
    !/^qf-[0-9a-f]{16}$/.test(String(input.configDigest)) ||
    !/^qf-[0-9a-f]{16}$/.test(String(input.workloadDigest))
  ) {
    return false;
  }
  try {
    const fifo = validateSimulationSummary(input.fifo);
    const septAging = validateSimulationSummary(input.septAging);
    return (
      fifo.strategy === "FIFO" &&
      septAging.strategy === "SEPT_AGING" &&
      fifo.isComplete &&
      septAging.isComplete &&
      fifo.status === "COMPLETED" &&
      septAging.status === "COMPLETED" &&
      fifo.terminationReason === "COMPLETED" &&
      septAging.terminationReason === "COMPLETED" &&
      fifo.workloadDigest === input.workloadDigest &&
      septAging.workloadDigest === input.workloadDigest &&
      fifo.engineVersion === input.engineVersion &&
      septAging.engineVersion === input.engineVersion
    );
  } catch {
    return false;
  }
}
