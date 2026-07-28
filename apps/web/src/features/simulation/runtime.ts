import {
  ENGINE_VERSION,
  createSimulation,
  generateWorkload,
  validateScenario,
  type DomainEvent,
  type Simulation,
  type SimulationSummary,
} from "@queueforge/sim-core";

import {
  MAX_EVENT_BATCH,
  WORKER_PROTOCOL_VERSION,
  parseWorkerCommand,
  type ProtocolErrorCode,
  type RuntimeProjection,
  type SimulationWorkerCommand,
  type SimulationWorkerResponse,
} from "./protocol";

export interface SimulationWorkerRuntime {
  handleMessage(input: unknown): void;
  dispose(): void;
  getActiveRunId(): string | null;
}

export type SendWorkerMessage = (response: SimulationWorkerResponse) => void;

function readErrorCode(error: unknown): string {
  if (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return error.code;
  }
  return "WORKER_RUNTIME_ERROR";
}

function readSafeErrorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "The simulation worker encountered an unexpected error.";
}

export function createSimulationWorkerRuntime(
  sendMessage: SendWorkerMessage,
): SimulationWorkerRuntime {
  let simulation: Simulation | null = null;
  let deliveredThroughSequence = 0;

  const sendProtocolError = (
    commandId: string | null,
    code: ProtocolErrorCode,
    message: string,
  ): void => {
    sendMessage({
      protocolVersion: WORKER_PROTOCOL_VERSION,
      type: "PROTOCOL_ERROR",
      commandId,
      runId: simulation?.runId ?? null,
      code,
      message,
    });
  };

  const sendEngineError = (commandId: string, error: unknown): void => {
    sendMessage({
      protocolVersion: WORKER_PROTOCOL_VERSION,
      type: "ENGINE_ERROR",
      commandId,
      runId: simulation?.runId ?? null,
      code: readErrorCode(error),
      message: readSafeErrorMessage(error),
    });
  };

  const drainEvents = (): {
    readonly events: readonly DomainEvent[];
    readonly hasMoreEvents: boolean;
  } => {
    if (simulation === null) {
      return { events: [], hasMoreEvents: false };
    }
    const newEvents = simulation
      .getEvents()
      .filter((event) => event.sequence > deliveredThroughSequence);
    const events = newEvents.slice(0, MAX_EVENT_BATCH);
    const latestDelivered = events.at(-1);
    if (latestDelivered !== undefined) {
      deliveredThroughSequence = latestDelivered.sequence;
    }
    return {
      events: Object.freeze(events),
      hasMoreEvents: newEvents.length > events.length,
    };
  };

  const project = (): RuntimeProjection => {
    if (simulation === null) {
      throw new Error("Simulation is not initialised.");
    }
    const snapshot = simulation.getSnapshot();
    const summary: SimulationSummary | null = [
      "COMPLETED",
      "STOPPED",
      "FAILED",
    ].includes(snapshot.status)
      ? simulation.getSummary()
      : null;
    return { snapshot, ...drainEvents(), summary };
  };

  const requireSimulation = (
    command: Exclude<SimulationWorkerCommand, { readonly type: "INITIALISE" }>,
  ): Simulation | null => {
    if (simulation === null) {
      sendProtocolError(
        command.commandId,
        "NOT_INITIALISED",
        "Initialise a preset before sending run commands.",
      );
      return null;
    }
    if (command.runId !== simulation.runId) {
      sendProtocolError(
        command.commandId,
        "STALE_RUN_ID",
        "The command belongs to a stale or superseded run.",
      );
      return null;
    }
    return simulation;
  };

  const handleValidatedCommand = (command: SimulationWorkerCommand): void => {
    if (command.type === "INITIALISE") {
      const scenario = validateScenario(command.payload.scenario, "public");
      const workload = generateWorkload(scenario);
      simulation = createSimulation(
        scenario,
        workload,
        scenario.kitchenStrategy,
      );
      deliveredThroughSequence = 0;
      sendMessage({
        protocolVersion: WORKER_PROTOCOL_VERSION,
        type: "INITIALISED",
        commandId: command.commandId,
        runId: simulation.runId,
        workloadDigest: workload.digest,
        engineVersion: ENGINE_VERSION,
        ...project(),
      });
      return;
    }

    const activeSimulation = requireSimulation(command);
    if (activeSimulation === null) {
      return;
    }

    switch (command.type) {
      case "START":
      case "PAUSE":
      case "RESUME": {
        if (command.type === "START") {
          activeSimulation.start();
        } else if (command.type === "PAUSE") {
          activeSimulation.pause();
        } else {
          activeSimulation.resume();
        }
        sendMessage({
          protocolVersion: WORKER_PROTOCOL_VERSION,
          type: "COMMAND_ACCEPTED",
          commandId: command.commandId,
          runId: activeSimulation.runId,
          action: command.type,
          ...project(),
        });
        return;
      }
      case "STEP":
      case "ADVANCE": {
        const result =
          command.type === "STEP"
            ? activeSimulation.step()
            : activeSimulation.advance(command.payload.maxEvents);
        sendMessage({
          protocolVersion: WORKER_PROTOCOL_VERSION,
          type: "ADVANCE_COMPLETED",
          commandId: command.commandId,
          runId: activeSimulation.runId,
          action: command.type,
          processed: result.processed,
          ...project(),
        });
        return;
      }
      case "STOP":
        activeSimulation.stop();
        sendMessage({
          protocolVersion: WORKER_PROTOCOL_VERSION,
          type: "STOPPED",
          commandId: command.commandId,
          runId: activeSimulation.runId,
          ...project(),
        });
        return;
      case "RESET":
        activeSimulation.reset();
        deliveredThroughSequence = 0;
        sendMessage({
          protocolVersion: WORKER_PROTOCOL_VERSION,
          type: "RESET_COMPLETED",
          commandId: command.commandId,
          runId: activeSimulation.runId,
          ...project(),
        });
        return;
      case "GET_SNAPSHOT":
        sendMessage({
          protocolVersion: WORKER_PROTOCOL_VERSION,
          type: "SNAPSHOT",
          commandId: command.commandId,
          runId: activeSimulation.runId,
          ...project(),
        });
        return;
      case "DISPOSE":
        simulation = null;
        deliveredThroughSequence = 0;
        sendMessage({
          protocolVersion: WORKER_PROTOCOL_VERSION,
          type: "DISPOSED",
          commandId: command.commandId,
          runId: activeSimulation.runId,
        });
    }
  };

  sendMessage({
    protocolVersion: WORKER_PROTOCOL_VERSION,
    type: "WORKER_READY",
    commandId: null,
  });

  return {
    handleMessage(input: unknown): void {
      const parsed = parseWorkerCommand(input);
      if (!parsed.ok) {
        sendProtocolError(parsed.commandId, parsed.code, parsed.message);
        return;
      }
      try {
        handleValidatedCommand(parsed.command);
      } catch (error) {
        sendEngineError(parsed.command.commandId, error);
      }
    },
    dispose(): void {
      simulation = null;
      deliveredThroughSequence = 0;
    },
    getActiveRunId(): string | null {
      return simulation?.runId ?? null;
    },
  };
}
