import {
  ENGINE_VERSION,
  createSimulation,
  digest,
  generateWorkload,
  validateScenario,
  type KitchenStrategy,
  type SimulationSummary,
} from "@queueforge/sim-core";

import {
  COMPARISON_PROTOCOL_VERSION,
  parseComparisonCommand,
  type ComparisonWorkerResponse,
} from "./protocol";

export interface ComparisonWorkerRuntime {
  handleMessage(input: unknown): void;
  dispose(): void;
}

export function createComparisonWorkerRuntime(
  send: (response: ComparisonWorkerResponse) => void,
): ComparisonWorkerRuntime {
  let disposed = false;
  const processedCommands = new Set<string>();

  send({
    protocolVersion: COMPARISON_PROTOCOL_VERSION,
    type: "COMPARISON_WORKER_READY",
    commandId: null,
    jobId: null,
  });

  return {
    handleMessage(input: unknown): void {
      const parsed = parseComparisonCommand(input);
      if (!parsed.ok) {
        send({
          protocolVersion: COMPARISON_PROTOCOL_VERSION,
          type: "COMPARISON_ERROR",
          commandId: parsed.commandId,
          jobId: parsed.jobId,
          code: parsed.code,
          message: parsed.message,
        });
        return;
      }
      const command = parsed.command;
      if (processedCommands.has(command.commandId)) {
        return;
      }
      processedCommands.add(command.commandId);
      if (processedCommands.size > 100) {
        const oldest = processedCommands.values().next().value;
        if (oldest !== undefined) {
          processedCommands.delete(oldest);
        }
      }
      if (command.type === "DISPOSE") {
        disposed = true;
        send({
          protocolVersion: COMPARISON_PROTOCOL_VERSION,
          type: "COMPARISON_DISPOSED",
          commandId: command.commandId,
          jobId: command.jobId,
        });
        return;
      }
      if (disposed) {
        send({
          protocolVersion: COMPARISON_PROTOCOL_VERSION,
          type: "COMPARISON_ERROR",
          commandId: command.commandId,
          jobId: command.jobId,
          code: "DISPOSED",
          message: "This comparison worker has been disposed.",
        });
        return;
      }
      try {
        const scenario = validateScenario(command.scenario, "public");
        const workload = generateWorkload(scenario);
        // Each run gets the configuration that its saved record will hold, so
        // that a replay of the record derives the same run ID.
        const run = (kitchenStrategy: KitchenStrategy): SimulationSummary =>
          createSimulation(
            { ...scenario, kitchenStrategy },
            workload,
          ).runToCompletion();
        send({
          protocolVersion: COMPARISON_PROTOCOL_VERSION,
          type: "COMPARISON_COMPLETED",
          commandId: command.commandId,
          jobId: command.jobId,
          engineVersion: ENGINE_VERSION,
          configDigest: digest(scenario),
          workloadDigest: workload.digest,
          fifo: run("FIFO"),
          septAging: run("SEPT_AGING"),
        });
      } catch (error) {
        send({
          protocolVersion: COMPARISON_PROTOCOL_VERSION,
          type: "COMPARISON_ERROR",
          commandId: command.commandId,
          jobId: command.jobId,
          code: "COMPARISON_FAILED",
          message:
            error instanceof Error
              ? error.message
              : "The comparison worker failed safely.",
        });
      }
    },
    dispose(): void {
      disposed = true;
      processedCommands.clear();
    },
  };
}
