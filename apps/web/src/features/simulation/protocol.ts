import type {
  DomainEvent,
  ScenarioConfig,
  SimulationSnapshot,
  SimulationSummary,
} from "@queueforge/sim-core";

export const WORKER_PROTOCOL_VERSION = 1 as const;
export const MAX_ADVANCE_BATCH = 50;
export const MAX_EVENT_BATCH = 256;

const COMMAND_TYPES = [
  "INITIALISE",
  "START",
  "PAUSE",
  "RESUME",
  "STEP",
  "ADVANCE",
  "STOP",
  "RESET",
  "GET_SNAPSHOT",
  "DISPOSE",
] as const;

export type WorkerCommandType = (typeof COMMAND_TYPES)[number];

interface CommandBase<TType extends WorkerCommandType> {
  readonly protocolVersion: typeof WORKER_PROTOCOL_VERSION;
  readonly commandId: string;
  readonly type: TType;
}

export interface InitialiseCommand extends CommandBase<"INITIALISE"> {
  readonly payload: {
    readonly scenario: ScenarioConfig;
  };
}

interface RunCommand<
  TType extends WorkerCommandType,
> extends CommandBase<TType> {
  readonly runId: string;
}

export type SimulationWorkerCommand =
  | InitialiseCommand
  | RunCommand<"START">
  | RunCommand<"PAUSE">
  | RunCommand<"RESUME">
  | RunCommand<"STEP">
  | (RunCommand<"ADVANCE"> & {
      readonly payload: {
        readonly maxEvents: number;
      };
    })
  | RunCommand<"STOP">
  | RunCommand<"RESET">
  | RunCommand<"GET_SNAPSHOT">
  | RunCommand<"DISPOSE">;

export type ProtocolErrorCode =
  | "MALFORMED_COMMAND"
  | "UNSUPPORTED_PROTOCOL_VERSION"
  | "UNSUPPORTED_COMMAND"
  | "INVALID_PAYLOAD"
  | "NOT_INITIALISED"
  | "STALE_RUN_ID";

interface ResponseBase<TType extends string> {
  readonly protocolVersion: typeof WORKER_PROTOCOL_VERSION;
  readonly type: TType;
  readonly commandId: string | null;
}

interface RunResponseBase<TType extends string> extends ResponseBase<TType> {
  readonly runId: string;
}

export interface RuntimeProjection {
  readonly snapshot: SimulationSnapshot;
  readonly events: readonly DomainEvent[];
  readonly hasMoreEvents: boolean;
  readonly summary: SimulationSummary | null;
}

export type WorkerReadyResponse = ResponseBase<"WORKER_READY">;

export interface InitialisedResponse
  extends RunResponseBase<"INITIALISED">, RuntimeProjection {
  readonly workloadDigest: string;
  readonly engineVersion: string;
}

export interface CommandAcceptedResponse
  extends RunResponseBase<"COMMAND_ACCEPTED">, RuntimeProjection {
  readonly action: "START" | "PAUSE" | "RESUME";
}

export interface AdvanceCompletedResponse
  extends RunResponseBase<"ADVANCE_COMPLETED">, RuntimeProjection {
  readonly action: "STEP" | "ADVANCE";
  readonly processed: number;
}

export interface SnapshotResponse
  extends RunResponseBase<"SNAPSHOT">, RuntimeProjection {}

export interface StoppedResponse
  extends RunResponseBase<"STOPPED">, RuntimeProjection {}

export interface ResetCompletedResponse
  extends RunResponseBase<"RESET_COMPLETED">, RuntimeProjection {}

export type DisposedResponse = RunResponseBase<"DISPOSED">;

export interface ProtocolErrorResponse extends ResponseBase<"PROTOCOL_ERROR"> {
  readonly code: ProtocolErrorCode;
  readonly message: string;
  readonly runId: string | null;
}

export interface EngineErrorResponse extends ResponseBase<"ENGINE_ERROR"> {
  readonly code: string;
  readonly message: string;
  readonly runId: string | null;
}

export type SimulationWorkerResponse =
  | WorkerReadyResponse
  | InitialisedResponse
  | CommandAcceptedResponse
  | AdvanceCompletedResponse
  | SnapshotResponse
  | StoppedResponse
  | ResetCompletedResponse
  | DisposedResponse
  | ProtocolErrorResponse
  | EngineErrorResponse;

export type ParsedWorkerCommand =
  | {
      readonly ok: true;
      readonly command: SimulationWorkerCommand;
    }
  | {
      readonly ok: false;
      readonly commandId: string | null;
      readonly code: ProtocolErrorCode;
      readonly message: string;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonNegativeFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return isNonNegativeFiniteNumber(value) && Number.isInteger(value);
}

function isDigest(value: unknown): value is string {
  return typeof value === "string" && /^qf-[0-9a-f]{16}$/.test(value);
}

const SIMULATION_STATUSES = [
  "READY",
  "RUNNING",
  "PAUSED",
  "COMPLETED",
  "STOPPED",
  "FAILED",
] as const;

function isSimulationSnapshot(
  input: unknown,
  runId: string,
): input is SimulationSnapshot {
  if (
    !isRecord(input) ||
    input.runId !== runId ||
    !SIMULATION_STATUSES.includes(
      input.status as (typeof SIMULATION_STATUSES)[number],
    ) ||
    !isNonNegativeFiniteNumber(input.simulatedAt) ||
    !isNonNegativeInteger(input.processedScheduledEvents) ||
    !isNonNegativeInteger(input.pendingScheduledEvents) ||
    !isRecord(input.queues) ||
    !Array.isArray(input.queues.ordering) ||
    !input.queues.ordering.every((value) => typeof value === "string") ||
    !Array.isArray(input.queues.kitchen) ||
    !input.queues.kitchen.every((value) => typeof value === "string") ||
    !Array.isArray(input.queues.pickup) ||
    !input.queues.pickup.every((value) => typeof value === "string") ||
    !Array.isArray(input.customers) ||
    !input.customers.every(
      (customer) =>
        isRecord(customer) &&
        typeof customer.customerId === "string" &&
        typeof customer.state === "string",
    ) ||
    !Array.isArray(input.orders) ||
    !input.orders.every(
      (order) =>
        isRecord(order) &&
        typeof order.orderId === "string" &&
        typeof order.state === "string",
    ) ||
    !Array.isArray(input.resources) ||
    !input.resources.every(
      (resource) =>
        isRecord(resource) &&
        typeof resource.resourceId === "string" &&
        ["ORDER_STATION", "KITCHEN_WORKER", "PICKUP_STATION"].includes(
          String(resource.resourceType),
        ) &&
        ["IDLE", "BUSY"].includes(String(resource.state)) &&
        (resource.currentEntityId === null ||
          typeof resource.currentEntityId === "string"),
    ) ||
    !isNonNegativeInteger(input.latestEventSequence) ||
    !isDigest(input.stateDigest)
  ) {
    return false;
  }
  return true;
}

function isWaitMetric(input: unknown): boolean {
  return (
    isRecord(input) &&
    isNonNegativeFiniteNumber(input.meanMs) &&
    isNonNegativeFiniteNumber(input.maximumMs) &&
    isNonNegativeFiniteNumber(input.p95Ms) &&
    isNonNegativeInteger(input.observations)
  );
}

function isSimulationSummary(
  input: unknown,
  runId: string,
  snapshot: SimulationSnapshot,
): input is SimulationSummary {
  if (
    !isRecord(input) ||
    input.runId !== runId ||
    input.status !== snapshot.status ||
    typeof input.engineVersion !== "string" ||
    input.engineVersion.length === 0 ||
    ![
      null,
      "COMPLETED",
      "MANUAL_STOP",
      "EVENT_LIMIT",
      "TIME_LIMIT",
      "FAILED",
    ].includes(input.terminationReason as null | string) ||
    typeof input.isComplete !== "boolean" ||
    input.isComplete !== (snapshot.status === "COMPLETED") ||
    !isNonNegativeFiniteNumber(input.simulatedDurationMs) ||
    !["FIFO", "SEPT_AGING"].includes(String(input.strategy)) ||
    !isDigest(input.workloadDigest) ||
    !isDigest(input.eventDigest) ||
    !isDigest(input.operationalEventDigest) ||
    !isDigest(input.finalStateDigest) ||
    !isNonNegativeInteger(input.processedScheduledEvents) ||
    !isNonNegativeInteger(input.emittedEventCount) ||
    !isRecord(input.metrics) ||
    !isNonNegativeInteger(input.metrics.completedCustomers) ||
    !isNonNegativeInteger(input.metrics.abandonedCustomers) ||
    !isNonNegativeFiniteNumber(input.metrics.throughputPerHour) ||
    !isWaitMetric(input.metrics.orderWait) ||
    !isWaitMetric(input.metrics.kitchenWait) ||
    !isWaitMetric(input.metrics.pickupWait) ||
    !isRecord(input.metrics.utilisation)
  ) {
    return false;
  }
  const utilisation = input.metrics.utilisation;
  return ["ORDER_STATION", "KITCHEN_WORKER", "PICKUP_STATION"].every(
    (resourceType) => isNonNegativeFiniteNumber(utilisation[resourceType]),
  );
}

function readCommandId(input: Record<string, unknown>): string | null {
  return typeof input.commandId === "string" &&
    input.commandId.trim().length > 0 &&
    input.commandId.length <= 128
    ? input.commandId
    : null;
}

function readRunId(input: Record<string, unknown>): string | null {
  return typeof input.runId === "string" &&
    /^qf-[0-9a-f]{16}$/.test(input.runId)
    ? input.runId
    : null;
}

export function parseWorkerCommand(input: unknown): ParsedWorkerCommand {
  if (!isRecord(input)) {
    return {
      ok: false,
      commandId: null,
      code: "MALFORMED_COMMAND",
      message: "Worker commands must be plain objects.",
    };
  }

  const commandId = readCommandId(input);
  if (commandId === null) {
    return {
      ok: false,
      commandId: null,
      code: "MALFORMED_COMMAND",
      message: "A non-empty commandId of at most 128 characters is required.",
    };
  }
  if (input.protocolVersion !== WORKER_PROTOCOL_VERSION) {
    return {
      ok: false,
      commandId,
      code: "UNSUPPORTED_PROTOCOL_VERSION",
      message: `Protocol version ${WORKER_PROTOCOL_VERSION} is required.`,
    };
  }
  if (
    typeof input.type !== "string" ||
    !COMMAND_TYPES.includes(input.type as WorkerCommandType)
  ) {
    return {
      ok: false,
      commandId,
      code: "UNSUPPORTED_COMMAND",
      message: "The worker command type is not supported.",
    };
  }

  if (input.type === "INITIALISE") {
    if (!isRecord(input.payload) || !isRecord(input.payload.scenario)) {
      return {
        ok: false,
        commandId,
        code: "INVALID_PAYLOAD",
        message: "INITIALISE requires a serialisable scenario payload.",
      };
    }
    return {
      ok: true,
      command: input as unknown as InitialiseCommand,
    };
  }

  const runId = readRunId(input);
  if (runId === null) {
    return {
      ok: false,
      commandId,
      code: "INVALID_PAYLOAD",
      message: "Run commands require a valid QueueForge runId.",
    };
  }

  if (input.type === "ADVANCE") {
    const maxEvents = isRecord(input.payload)
      ? input.payload.maxEvents
      : undefined;
    if (
      typeof maxEvents !== "number" ||
      !Number.isInteger(maxEvents) ||
      maxEvents < 1 ||
      maxEvents > MAX_ADVANCE_BATCH
    ) {
      return {
        ok: false,
        commandId,
        code: "INVALID_PAYLOAD",
        message: `ADVANCE maxEvents must be an integer between 1 and ${MAX_ADVANCE_BATCH}.`,
      };
    }
  }

  return {
    ok: true,
    command: input as unknown as SimulationWorkerCommand,
  };
}

export function isSimulationWorkerResponse(
  input: unknown,
): input is SimulationWorkerResponse {
  if (
    !isRecord(input) ||
    input.protocolVersion !== WORKER_PROTOCOL_VERSION ||
    typeof input.type !== "string" ||
    !(
      input.commandId === null ||
      (typeof input.commandId === "string" &&
        input.commandId.trim().length > 0 &&
        input.commandId.length <= 128)
    )
  ) {
    return false;
  }

  if (input.type === "WORKER_READY") {
    return input.commandId === null;
  }

  const runId =
    typeof input.runId === "string" && /^qf-[0-9a-f]{16}$/.test(input.runId)
      ? input.runId
      : null;
  if (input.type === "PROTOCOL_ERROR" || input.type === "ENGINE_ERROR") {
    return (
      (input.runId === null || runId !== null) &&
      typeof input.code === "string" &&
      input.code.length > 0 &&
      typeof input.message === "string" &&
      input.message.length > 0
    );
  }
  if (runId === null || input.commandId === null) {
    return false;
  }
  if (input.type === "DISPOSED") {
    return true;
  }
  if (
    !isSimulationSnapshot(input.snapshot, runId) ||
    !Array.isArray(input.events) ||
    input.events.length > MAX_EVENT_BATCH ||
    !input.events.every(
      (event) =>
        isRecord(event) &&
        typeof event.eventId === "string" &&
        event.runId === runId &&
        isNonNegativeInteger(event.sequence) &&
        event.sequence > 0 &&
        isNonNegativeFiniteNumber(event.simulatedAt) &&
        event.schemaVersion === 1 &&
        typeof event.type === "string" &&
        event.type.length > 0 &&
        isRecord(event.payload),
    ) ||
    typeof input.hasMoreEvents !== "boolean" ||
    !(
      (input.summary === null &&
        !["COMPLETED", "STOPPED", "FAILED"].includes(input.snapshot.status)) ||
      isSimulationSummary(input.summary, runId, input.snapshot)
    )
  ) {
    return false;
  }

  switch (input.type) {
    case "INITIALISED":
      return (
        typeof input.workloadDigest === "string" &&
        /^qf-[0-9a-f]{16}$/.test(input.workloadDigest) &&
        typeof input.engineVersion === "string" &&
        input.engineVersion.length > 0
      );
    case "COMMAND_ACCEPTED":
      return ["START", "PAUSE", "RESUME"].includes(String(input.action));
    case "ADVANCE_COMPLETED":
      return (
        ["STEP", "ADVANCE"].includes(String(input.action)) &&
        typeof input.processed === "number" &&
        Number.isInteger(input.processed) &&
        input.processed >= 0 &&
        input.processed <= MAX_ADVANCE_BATCH
      );
    case "SNAPSHOT":
    case "STOPPED":
    case "RESET_COMPLETED":
      return true;
    default:
      return false;
  }
}
