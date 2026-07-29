import {
  ENGINE_VERSION,
  compareStrategies,
  digest,
  generateWorkload,
  validateScenario,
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
        const result = compareStrategies(scenario, workload);
        send({
          protocolVersion: COMPARISON_PROTOCOL_VERSION,
          type: "COMPARISON_COMPLETED",
          commandId: command.commandId,
          jobId: command.jobId,
          engineVersion: ENGINE_VERSION,
          configDigest: digest(scenario),
          workloadDigest: result.workloadDigest,
          fifo: result.fifo,
          septAging: result.septAging,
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
