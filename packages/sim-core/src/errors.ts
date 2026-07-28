export type QueueForgeErrorCode =
  | "INVALID_CONFIGURATION"
  | "INVALID_TRANSITION"
  | "INVALID_COMMAND"
  | "INVALID_WORKLOAD"
  | "INVARIANT_VIOLATION";

export class QueueForgeError extends Error {
  public constructor(
    public readonly code: QueueForgeErrorCode,
    message: string,
    public readonly details: readonly string[] = [],
  ) {
    super(message);
    this.name = "QueueForgeError";
  }
}

export class ConfigurationError extends QueueForgeError {
  public constructor(details: readonly string[]) {
    super(
      "INVALID_CONFIGURATION",
      `Scenario validation failed with ${details.length} error(s).`,
      details,
    );
    this.name = "ConfigurationError";
  }
}

export class InvalidCommandError extends QueueForgeError {
  public constructor(command: string, status: string) {
    super(
      "INVALID_COMMAND",
      `${command} is not valid while the simulation is ${status}.`,
    );
    this.name = "InvalidCommandError";
  }
}

export class InvalidTransitionError extends QueueForgeError {
  public constructor(entity: string, from: string, to: string) {
    super(
      "INVALID_TRANSITION",
      `${entity} cannot transition from ${from} to ${to}.`,
    );
    this.name = "InvalidTransitionError";
  }
}

export class InvariantError extends QueueForgeError {
  public constructor(message: string) {
    super("INVARIANT_VIOLATION", message);
    this.name = "InvariantError";
  }
}
