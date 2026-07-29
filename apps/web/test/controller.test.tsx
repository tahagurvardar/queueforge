import { act, renderHook } from "@testing-library/react";
import {
  DEFAULT_SCENARIO,
  createSimulation,
  generateWorkload,
  type Simulation,
} from "@queueforge/sim-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  WORKER_PROTOCOL_VERSION,
  type SimulationWorkerCommand,
  type SimulationWorkerResponse,
} from "../src/features/simulation/protocol";
import {
  useSimulationWorker,
  type WorkerPort,
} from "../src/features/simulation/use-simulation-worker";

class ControlledWorker implements WorkerPort {
  public onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  public onerror: ((event: ErrorEvent) => void) | null = null;
  public readonly commands: SimulationWorkerCommand[] = [];
  public terminated = false;

  public postMessage(message: SimulationWorkerCommand): void {
    this.commands.push(message);
  }

  public terminate(): void {
    this.terminated = true;
  }

  public emit(response: SimulationWorkerResponse): void {
    this.onmessage?.({ data: response } as MessageEvent<unknown>);
  }
}

function createEngine(): Simulation {
  const workload = generateWorkload(DEFAULT_SCENARIO);
  return createSimulation(DEFAULT_SCENARIO, workload);
}

function latestCommand<TType extends SimulationWorkerCommand["type"]>(
  worker: ControlledWorker,
  type: TType,
): Extract<SimulationWorkerCommand, { readonly type: TType }> {
  const command = [...worker.commands]
    .reverse()
    .find((candidate) => candidate.type === type);
  if (command === undefined) {
    throw new Error(`Expected a ${type} command.`);
  }
  return command as Extract<SimulationWorkerCommand, { readonly type: TType }>;
}

function projection(
  type: "INITIALISED" | "COMMAND_ACCEPTED" | "ADVANCE_COMPLETED",
  engine: Simulation,
  options: {
    readonly action?: "START" | "PAUSE" | "RESUME" | "STEP" | "ADVANCE";
    readonly commandId: string;
    readonly processed?: number;
  },
): SimulationWorkerResponse {
  const common = {
    protocolVersion: WORKER_PROTOCOL_VERSION,
    commandId: options.commandId,
    runId: engine.runId,
    snapshot: engine.getSnapshot(),
    events: engine.getEvents(),
    hasMoreEvents: false,
    summary:
      engine.getSnapshot().status === "COMPLETED" ? engine.getSummary() : null,
  } as const;
  if (type === "INITIALISED") {
    return {
      ...common,
      type,
      workloadDigest: engine.workload.digest,
      engineVersion: "1.0.1",
    };
  }
  if (type === "COMMAND_ACCEPTED") {
    return {
      ...common,
      type,
      action: (options.action ?? "START") as "START" | "PAUSE" | "RESUME",
    };
  }
  return {
    ...common,
    type,
    action: (options.action ?? "ADVANCE") as "STEP" | "ADVANCE",
    processed: options.processed ?? 1,
  };
}

describe("simulation worker controller", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("never overlaps automatic ADVANCE requests", () => {
    const worker = new ControlledWorker();
    const factory = (): ControlledWorker => worker;
    const engine = createEngine();
    const { result } = renderHook(() => useSimulationWorker(factory));

    act(() => {
      worker.emit({
        protocolVersion: WORKER_PROTOCOL_VERSION,
        type: "WORKER_READY",
        commandId: null,
      });
      result.current.initialise(engine.config);
    });
    const initialise = latestCommand(worker, "INITIALISE");
    act(() => {
      worker.emit(
        projection("INITIALISED", engine, {
          commandId: initialise.commandId,
        }),
      );
      engine.start();
      result.current.start();
      result.current.start();
    });
    expect(
      worker.commands.filter((command) => command.type === "START"),
    ).toHaveLength(1);
    const start = latestCommand(worker, "START");
    act(() => {
      worker.emit(
        projection("COMMAND_ACCEPTED", engine, {
          action: "START",
          commandId: start.commandId,
        }),
      );
    });
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(
      worker.commands.filter((command) => command.type === "ADVANCE"),
    ).toHaveLength(1);

    const firstAdvance = latestCommand(worker, "ADVANCE");
    engine.advance(5);
    act(() => {
      worker.emit(
        projection("ADVANCE_COMPLETED", engine, {
          action: "ADVANCE",
          processed: 5,
          commandId: firstAdvance.commandId,
        }),
      );
    });
    act(() => {
      vi.advanceTimersByTime(350);
    });
    expect(
      worker.commands.filter((command) => command.type === "ADVANCE"),
    ).toHaveLength(2);
  });

  it("pause cancels scheduling and unknown completion does not restart it", () => {
    const worker = new ControlledWorker();
    const factory = (): ControlledWorker => worker;
    const engine = createEngine();
    const { result } = renderHook(() => useSimulationWorker(factory));

    act(() => {
      result.current.initialise(engine.config);
    });
    const initialise = latestCommand(worker, "INITIALISE");
    act(() => {
      worker.emit(
        projection("INITIALISED", engine, {
          commandId: initialise.commandId,
        }),
      );
      engine.start();
      result.current.start();
    });
    const start = latestCommand(worker, "START");
    act(() => {
      worker.emit(
        projection("COMMAND_ACCEPTED", engine, {
          action: "START",
          commandId: start.commandId,
        }),
      );
      result.current.pause();
      vi.advanceTimersByTime(2_000);
    });
    expect(
      worker.commands.filter((command) => command.type === "ADVANCE"),
    ).toHaveLength(0);

    engine.runToCompletion();
    act(() => {
      worker.emit(
        projection("ADVANCE_COMPLETED", engine, {
          action: "ADVANCE",
          processed: 1,
          commandId: "unknown-delayed-advance",
        }),
      );
      vi.advanceTimersByTime(2_000);
    });
    expect(
      worker.commands.filter((command) => command.type === "ADVANCE"),
    ).toHaveLength(0);
  });

  it("terminates on unmount and ignores superseded initialisation responses", () => {
    const worker = new ControlledWorker();
    const firstEngine = createEngine();
    const secondConfig = {
      ...structuredClone(DEFAULT_SCENARIO),
      name: "Second controller scenario",
      seed: "second-controller-scenario",
    };
    const secondEngine = createSimulation(
      secondConfig,
      generateWorkload(secondConfig),
    );
    const factory = (): ControlledWorker => worker;
    const { result, unmount } = renderHook(() => useSimulationWorker(factory));

    act(() => {
      result.current.initialise(firstEngine.config);
    });
    const firstCommand = latestCommand(worker, "INITIALISE");
    act(() => {
      result.current.initialise(secondEngine.config);
    });
    const secondCommand = latestCommand(worker, "INITIALISE");
    act(() => {
      worker.emit(
        projection("INITIALISED", secondEngine, {
          commandId: secondCommand.commandId,
        }),
      );
      worker.emit(
        projection("INITIALISED", firstEngine, {
          commandId: firstCommand.commandId,
        }),
      );
    });
    expect(result.current.runId).toBe(secondEngine.runId);

    unmount();
    expect(worker.terminated).toBe(true);
  });

  it("restores the previous valid run after a replacement is rejected", () => {
    const worker = new ControlledWorker();
    const engine = createEngine();
    const { result } = renderHook(() => useSimulationWorker(() => worker));

    act(() => {
      result.current.initialise(engine.config);
    });
    const initialisation = latestCommand(worker, "INITIALISE");
    act(() => {
      worker.emit(
        projection("INITIALISED", engine, {
          commandId: initialisation.commandId,
        }),
      );
      result.current.initialise({
        ...structuredClone(engine.config),
        name: "Rejected replacement",
      });
    });
    const replacement = latestCommand(worker, "INITIALISE");
    expect(result.current.initialisationPending).toBe(true);

    act(() => {
      worker.emit({
        protocolVersion: WORKER_PROTOCOL_VERSION,
        type: "ENGINE_ERROR",
        commandId: replacement.commandId,
        runId: engine.runId,
        code: "INVALID_CONFIGURATION",
        message: "Replacement validation failed.",
      });
    });
    expect(result.current.initialisationPending).toBe(false);
    expect(result.current.error).toContain(
      "The previous valid run remains active.",
    );

    act(() => {
      result.current.start();
    });
    expect(latestCommand(worker, "START").runId).toBe(engine.runId);
  });

  it("speed selection changes only the bounded ADVANCE request", () => {
    const worker = new ControlledWorker();
    const factory = (): ControlledWorker => worker;
    const engine = createEngine();
    const { result } = renderHook(() => useSimulationWorker(factory));

    act(() => {
      result.current.initialise(engine.config);
    });
    const initialise = latestCommand(worker, "INITIALISE");
    act(() => {
      worker.emit(
        projection("INITIALISED", engine, {
          commandId: initialise.commandId,
        }),
      );
      engine.start();
      result.current.setSpeed("fast");
      result.current.start();
    });
    const start = latestCommand(worker, "START");
    act(() => {
      worker.emit(
        projection("COMMAND_ACCEPTED", engine, {
          action: "START",
          commandId: start.commandId,
        }),
      );
    });
    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(latestCommand(worker, "ADVANCE")).toMatchObject({
      type: "ADVANCE",
      payload: { maxEvents: 50 },
    });
    expect(engine.getSnapshot().processedScheduledEvents).toBe(0);
  });

  it("ignores unknown, duplicate, and invalidated delayed responses", () => {
    const worker = new ControlledWorker();
    const factory = (): ControlledWorker => worker;
    const engine = createEngine();
    const { result } = renderHook(() => useSimulationWorker(factory));

    act(() => {
      result.current.initialise(engine.config);
    });
    const initialise = latestCommand(worker, "INITIALISE");
    act(() => {
      worker.emit(
        projection("INITIALISED", engine, {
          commandId: initialise.commandId,
        }),
      );
      engine.start();
      result.current.start();
    });
    const start = latestCommand(worker, "START");
    const runningResponse = projection("COMMAND_ACCEPTED", engine, {
      action: "START",
      commandId: start.commandId,
    });
    act(() => {
      worker.emit(runningResponse);
    });
    act(() => {
      vi.advanceTimersByTime(350);
    });
    const advance = latestCommand(worker, "ADVANCE");
    engine.advance(5);
    const delayedAdvance = projection("ADVANCE_COMPLETED", engine, {
      action: "ADVANCE",
      commandId: advance.commandId,
      processed: 5,
    });
    act(() => {
      result.current.pause();
    });
    const pause = latestCommand(worker, "PAUSE");
    engine.pause();
    act(() => {
      worker.emit(
        projection("COMMAND_ACCEPTED", engine, {
          action: "PAUSE",
          commandId: pause.commandId,
        }),
      );
      worker.emit(runningResponse);
      worker.emit({ ...runningResponse, commandId: "unknown-command" });
      worker.emit(delayedAdvance);
    });

    expect(result.current.snapshot?.status).toBe("PAUSED");
    expect(result.current.error).toBeNull();
  });

  it("does not let a delayed advance overwrite a completed reset", () => {
    const worker = new ControlledWorker();
    const factory = (): ControlledWorker => worker;
    const engine = createEngine();
    const { result } = renderHook(() => useSimulationWorker(factory));

    act(() => {
      result.current.initialise(engine.config);
    });
    const initialise = latestCommand(worker, "INITIALISE");
    act(() => {
      worker.emit(
        projection("INITIALISED", engine, {
          commandId: initialise.commandId,
        }),
      );
      engine.start();
      result.current.start();
    });
    const start = latestCommand(worker, "START");
    act(() => {
      worker.emit(
        projection("COMMAND_ACCEPTED", engine, {
          action: "START",
          commandId: start.commandId,
        }),
      );
    });
    act(() => {
      vi.advanceTimersByTime(350);
    });
    const advance = latestCommand(worker, "ADVANCE");
    engine.advance(5);
    const delayedAdvance = projection("ADVANCE_COMPLETED", engine, {
      action: "ADVANCE",
      commandId: advance.commandId,
      processed: 5,
    });

    act(() => {
      result.current.reset();
    });
    const reset = latestCommand(worker, "RESET");
    engine.reset();
    act(() => {
      worker.emit({
        protocolVersion: WORKER_PROTOCOL_VERSION,
        type: "RESET_COMPLETED",
        commandId: reset.commandId,
        runId: engine.runId,
        snapshot: engine.getSnapshot(),
        events: engine.getEvents(),
        hasMoreEvents: false,
        summary: null,
      });
      worker.emit(delayedAdvance);
    });

    expect(result.current.snapshot?.status).toBe("READY");
    expect(result.current.snapshot?.processedScheduledEvents).toBe(0);
  });

  it("terminates the superseded worker and ignores its delayed message on retry", () => {
    const workers: ControlledWorker[] = [];
    const factory = (): ControlledWorker => {
      const worker = new ControlledWorker();
      workers.push(worker);
      return worker;
    };
    const engine = createEngine();
    const { result } = renderHook(() => useSimulationWorker(factory));
    const firstWorker = workers[0];
    if (firstWorker === undefined) {
      throw new Error("Expected the first worker.");
    }

    act(() => {
      result.current.initialise(engine.config);
    });
    const initialise = latestCommand(firstWorker, "INITIALISE");
    const delayedHandler = firstWorker.onmessage;
    act(() => {
      result.current.retryWorker();
    });

    expect(firstWorker.terminated).toBe(true);
    expect(workers).toHaveLength(2);
    act(() => {
      delayedHandler?.({
        data: projection("INITIALISED", engine, {
          commandId: initialise.commandId,
        }),
      } as MessageEvent<unknown>);
    });
    expect(result.current.runId).toBeNull();
    expect(result.current.snapshot).toBeNull();
  });

  it("keeps only one live worker through React Strict Mode effect replay", () => {
    const workers: ControlledWorker[] = [];
    const factory = (): ControlledWorker => {
      const worker = new ControlledWorker();
      workers.push(worker);
      return worker;
    };
    const { unmount } = renderHook(() => useSimulationWorker(factory), {
      reactStrictMode: true,
    });

    expect(workers).toHaveLength(2);
    expect(workers[0]?.terminated).toBe(true);
    expect(workers[1]?.terminated).toBe(false);
    unmount();
    expect(workers[1]?.terminated).toBe(true);
  });

  it("clears bounded events and projection history on reset and reinitialisation", () => {
    const worker = new ControlledWorker();
    const engine = createEngine();
    const { result } = renderHook(() => useSimulationWorker(() => worker));

    act(() => {
      result.current.initialise(engine.config);
    });
    const initialise = latestCommand(worker, "INITIALISE");
    act(() => {
      worker.emit(
        projection("INITIALISED", engine, {
          commandId: initialise.commandId,
        }),
      );
      engine.start();
      engine.advance(2);
      result.current.start();
    });
    const start = latestCommand(worker, "START");
    act(() => {
      worker.emit(
        projection("COMMAND_ACCEPTED", engine, {
          action: "START",
          commandId: start.commandId,
        }),
      );
    });
    expect(result.current.projectionHistory.length).toBeGreaterThan(1);

    act(() => {
      result.current.pause();
    });
    const pause = latestCommand(worker, "PAUSE");
    engine.pause();
    act(() => {
      worker.emit(
        projection("COMMAND_ACCEPTED", engine, {
          action: "PAUSE",
          commandId: pause.commandId,
        }),
      );
      result.current.reset();
    });
    const reset = latestCommand(worker, "RESET");
    engine.reset();
    act(() => {
      worker.emit({
        protocolVersion: WORKER_PROTOCOL_VERSION,
        type: "RESET_COMPLETED",
        commandId: reset.commandId,
        runId: engine.runId,
        snapshot: engine.getSnapshot(),
        events: engine.getEvents(),
        hasMoreEvents: false,
        summary: null,
      });
    });
    expect(result.current.projectionHistory).toHaveLength(1);
    expect(result.current.projectionHistory[0]?.simulatedAt).toBe(0);

    act(() => {
      result.current.initialise(engine.config);
    });
    const replacement = latestCommand(worker, "INITIALISE");
    const replacementEngine = createEngine();
    act(() => {
      worker.emit(
        projection("INITIALISED", replacementEngine, {
          commandId: replacement.commandId,
        }),
      );
    });
    expect(result.current.projectionHistory).toHaveLength(1);
    expect(
      result.current.recentEvents.every(
        (event) => event.runId === replacementEngine.runId,
      ),
    ).toBe(true);
    expect(result.current.acceptedInitialisations).toBe(2);
  });
});
