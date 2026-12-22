"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type {
  DomainEvent,
  ScenarioConfig,
  SimulationSnapshot,
  SimulationSummary,
} from "@queueforge/sim-core";

import {
  WORKER_PROTOCOL_VERSION,
  isSimulationWorkerResponse,
  type SimulationWorkerCommand,
  type SimulationWorkerResponse,
} from "./protocol";
import { getPlaybackSetting, type PlaybackSpeed } from "./playback";
import {
  emptyQueueHistory,
  extendQueueHistory,
  type QueueHistory,
} from "./queue-history";

const RECENT_EVENT_LIMIT = 80;
const NO_QUEUE_HISTORY = emptyQueueHistory(["ordering", "kitchen", "pickup"]);

function isTerminal(status: SimulationSnapshot["status"] | null): boolean {
  return status === "COMPLETED" || status === "STOPPED" || status === "FAILED";
}

export interface WorkerPort {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(message: SimulationWorkerCommand): void;
  terminate(): void;
}

export type WorkerFactory = () => WorkerPort;

type ConnectionStatus = "connecting" | "ready" | "unavailable" | "failed";

interface PendingCommand {
  readonly command: SimulationWorkerCommand;
  readonly previousRunId: string | null;
}

interface WorkerState {
  readonly connection: ConnectionStatus;
  readonly initialisationPending: boolean;
  readonly runId: string | null;
  readonly acceptedInitialisations: number;
  readonly workloadDigest: string | null;
  readonly engineVersion: string | null;
  readonly snapshot: SimulationSnapshot | null;
  readonly recentEvents: readonly DomainEvent[];
  readonly queueHistory: QueueHistory;
  readonly summary: SimulationSummary | null;
  readonly error: string | null;
  readonly announcement: string;
}

type WorkerAction =
  | { readonly type: "CONNECTING" }
  | { readonly type: "READY" }
  | { readonly type: "INITIALISING" }
  | {
      readonly type: "PROJECTION";
      readonly response: Exclude<
        SimulationWorkerResponse,
        | { readonly type: "WORKER_READY" }
        | { readonly type: "PROTOCOL_ERROR" }
        | { readonly type: "ENGINE_ERROR" }
        | { readonly type: "DISPOSED" }
      >;
    }
  | {
      readonly type: "SAFE_ERROR";
      readonly message: string;
      readonly connection: ConnectionStatus;
    }
  | { readonly type: "DISPOSED" };

const INITIAL_STATE: WorkerState = {
  connection: "connecting",
  initialisationPending: false,
  runId: null,
  acceptedInitialisations: 0,
  workloadDigest: null,
  engineVersion: null,
  snapshot: null,
  recentEvents: [],
  queueHistory: NO_QUEUE_HISTORY,
  summary: null,
  error: null,
  announcement: "Connecting to the simulation worker.",
};

function mergeRecentEvents(
  current: readonly DomainEvent[],
  incoming: readonly DomainEvent[],
  runId: string,
): readonly DomainEvent[] {
  const bySequence = new Map<number, DomainEvent>();
  for (const event of current) {
    if (event.runId === runId) {
      bySequence.set(event.sequence, event);
    }
  }
  for (const event of incoming) {
    if (event.runId === runId) {
      bySequence.set(event.sequence, event);
    }
  }
  return [...bySequence.values()]
    .sort((left, right) => left.sequence - right.sequence)
    .slice(-RECENT_EVENT_LIMIT);
}

function lifecycleAnnouncement(snapshot: SimulationSnapshot): string {
  const labels: Readonly<Record<SimulationSnapshot["status"], string>> = {
    READY: "Simulation initialised and ready.",
    RUNNING: "Simulation running.",
    PAUSED: "Simulation paused.",
    COMPLETED: "Simulation completed.",
    STOPPED: "Simulation stopped.",
    FAILED: "Simulation failed.",
  };
  return labels[snapshot.status];
}

function responseMatchesCommand(
  response: Exclude<
    SimulationWorkerResponse,
    { readonly type: "WORKER_READY" }
  >,
  pending: PendingCommand,
): boolean {
  const { command } = pending;
  if (response.type === "PROTOCOL_ERROR" || response.type === "ENGINE_ERROR") {
    return true;
  }
  if (command.type !== "INITIALISE" && response.runId !== command.runId) {
    return false;
  }
  switch (command.type) {
    case "INITIALISE":
      return response.type === "INITIALISED";
    case "START":
    case "PAUSE":
    case "RESUME":
      return (
        response.type === "COMMAND_ACCEPTED" && response.action === command.type
      );
    case "STEP":
    case "ADVANCE":
      return (
        response.type === "ADVANCE_COMPLETED" &&
        response.action === command.type
      );
    case "STOP":
      return response.type === "STOPPED";
    case "RESET":
      return response.type === "RESET_COMPLETED";
    case "GET_SNAPSHOT":
      return response.type === "SNAPSHOT";
    case "DISPOSE":
      return response.type === "DISPOSED";
  }
}

function workerReducer(state: WorkerState, action: WorkerAction): WorkerState {
  switch (action.type) {
    case "CONNECTING":
      return INITIAL_STATE;
    case "READY":
      return {
        ...state,
        connection: "ready",
        error: null,
        announcement: "Simulation worker ready.",
      };
    case "INITIALISING":
      return {
        ...state,
        initialisationPending: true,
        error: null,
        announcement:
          "Playback stopped while the Worker validates the replacement scenario.",
      };
    case "PROJECTION": {
      const { response } = action;
      const isInitialised = response.type === "INITIALISED";
      const resetsPresentation =
        isInitialised || response.type === "RESET_COMPLETED";
      const queueHistory = extendQueueHistory(
        resetsPresentation ? NO_QUEUE_HISTORY : state.queueHistory,
        response.events,
      );
      const recentEvents = resetsPresentation
        ? response.events.slice(-RECENT_EVENT_LIMIT)
        : mergeRecentEvents(
            state.recentEvents,
            response.events,
            response.runId,
          );
      if (
        !resetsPresentation &&
        response.snapshot.latestEventSequence <
          (state.snapshot?.latestEventSequence ?? 0)
      ) {
        // A late response still carries events, but its state is out of date.
        return { ...state, queueHistory, recentEvents };
      }
      return {
        ...state,
        connection: "ready",
        initialisationPending: false,
        runId: response.runId,
        acceptedInitialisations: isInitialised
          ? state.acceptedInitialisations + 1
          : state.acceptedInitialisations,
        workloadDigest: isInitialised
          ? response.workloadDigest
          : state.workloadDigest,
        engineVersion: isInitialised
          ? response.engineVersion
          : state.engineVersion,
        snapshot: response.snapshot,
        recentEvents,
        queueHistory,
        summary: response.summary,
        error: null,
        announcement: lifecycleAnnouncement(response.snapshot),
      };
    }
    case "SAFE_ERROR":
      return {
        ...state,
        connection: action.connection,
        initialisationPending: false,
        error: action.message,
        announcement: action.message,
      };
    case "DISPOSED":
      return {
        ...INITIAL_STATE,
        connection: "ready",
        announcement: "Simulation run disposed.",
      };
  }
}

function defaultWorkerFactory(): WorkerPort {
  return new Worker(
    new URL("../../workers/simulation.worker.ts", import.meta.url),
    {
      type: "module",
      name: "queueforge-simulation",
    },
  );
}

export interface SimulationWorkerController extends WorkerState {
  readonly speed: PlaybackSpeed;
  initialise(scenario: ScenarioConfig): void;
  start(): void;
  pause(): void;
  resume(): void;
  step(): void;
  stop(): void;
  reset(): void;
  setSpeed(speed: PlaybackSpeed): void;
  retryWorker(): void;
}

export function useSimulationWorker(
  workerFactory: WorkerFactory = defaultWorkerFactory,
): SimulationWorkerController {
  const [state, dispatch] = useReducer(workerReducer, INITIAL_STATE);
  const [speed, setSpeed] = useState<PlaybackSpeed>("measured");
  const [workerEpoch, setWorkerEpoch] = useState(0);
  const workerFactoryRef = useRef(workerFactory);
  const workerRef = useRef<WorkerPort | null>(null);
  const activeRunIdRef = useRef<string | null>(null);
  const commandSequenceRef = useRef(0);
  const generationRef = useRef(0);
  const autoplayRef = useRef(false);
  const advanceInFlightRef = useRef(false);
  const latestStatusRef = useRef<SimulationSnapshot["status"] | null>(null);
  const replacementFallbackRunIdRef = useRef<string | null>(null);
  const pendingCommandsRef = useRef(new Map<string, PendingCommand>());

  useEffect(() => {
    workerFactoryRef.current = workerFactory;
  }, [workerFactory]);

  const nextCommandId = useCallback((): string => {
    commandSequenceRef.current += 1;
    return `web-${generationRef.current}-${commandSequenceRef.current}`;
  }, []);

  const postCommand = useCallback(
    (
      command: SimulationWorkerCommand,
      previousRunId: string | null = null,
    ): void => {
      const worker = workerRef.current;
      if (worker === null) {
        return;
      }
      pendingCommandsRef.current.set(command.commandId, {
        command,
        previousRunId,
      });
      try {
        worker.postMessage(command);
      } catch {
        pendingCommandsRef.current.delete(command.commandId);
        autoplayRef.current = false;
        advanceInFlightRef.current = false;
        if (command.type === "INITIALISE") {
          activeRunIdRef.current = previousRunId;
          replacementFallbackRunIdRef.current = null;
        }
        dispatch({
          type: "SAFE_ERROR",
          connection: "failed",
          message: "The simulation command could not be sent to the worker.",
        });
      }
    },
    [],
  );

  useEffect(() => {
    generationRef.current += 1;
    const generation = generationRef.current;
    const pendingCommands = pendingCommandsRef.current;
    dispatch({ type: "CONNECTING" });
    autoplayRef.current = false;
    advanceInFlightRef.current = false;
    activeRunIdRef.current = null;
    latestStatusRef.current = null;
    replacementFallbackRunIdRef.current = null;
    pendingCommands.clear();

    let worker: WorkerPort;
    try {
      worker = workerFactoryRef.current();
    } catch {
      dispatch({
        type: "SAFE_ERROR",
        connection: "unavailable",
        message:
          "Browser simulation is unavailable because the Web Worker could not be created.",
      });
      return;
    }
    workerRef.current = worker;

    worker.onmessage = (event): void => {
      if (generationRef.current !== generation) {
        return;
      }
      if (!isSimulationWorkerResponse(event.data)) {
        dispatch({
          type: "SAFE_ERROR",
          connection: "failed",
          message: "The worker returned an unreadable response.",
        });
        autoplayRef.current = false;
        advanceInFlightRef.current = false;
        return;
      }

      const response = event.data;
      if (response.type === "WORKER_READY") {
        dispatch({ type: "READY" });
        return;
      }
      if (response.commandId === null) {
        return;
      }
      const pending = pendingCommandsRef.current.get(response.commandId);
      if (pending === undefined) {
        return;
      }
      pendingCommandsRef.current.delete(response.commandId);
      if (!responseMatchesCommand(response, pending)) {
        if (pending.command.type === "ADVANCE") {
          advanceInFlightRef.current = false;
        }
        if (pending.command.type === "INITIALISE") {
          activeRunIdRef.current = pending.previousRunId;
          replacementFallbackRunIdRef.current = null;
        }
        autoplayRef.current = false;
        dispatch({
          type: "SAFE_ERROR",
          connection: "ready",
          message: "The worker returned a response for the wrong command.",
        });
        return;
      }

      if (pending.command.type === "ADVANCE") {
        advanceInFlightRef.current = false;
      }
      if (
        response.type === "PROTOCOL_ERROR" ||
        response.type === "ENGINE_ERROR"
      ) {
        autoplayRef.current = false;
        if (
          (pending.command.type === "PAUSE" ||
            pending.command.type === "STOP") &&
          isTerminal(latestStatusRef.current)
        ) {
          // The batch in flight ended the run before the command arrived.
          return;
        }
        const rejectedReplacement = pending.command.type === "INITIALISE";
        if (rejectedReplacement) {
          activeRunIdRef.current = pending.previousRunId;
          replacementFallbackRunIdRef.current = null;
        }
        dispatch({
          type: "SAFE_ERROR",
          connection: "ready",
          message:
            rejectedReplacement && pending.previousRunId !== null
              ? `The replacement scenario was rejected. The previous valid run remains active. ${response.message}`
              : response.type === "PROTOCOL_ERROR"
                ? `Worker command rejected: ${response.message}`
                : `Simulation could not continue: ${response.message}`,
        });
        return;
      }
      if (response.type === "INITIALISED") {
        activeRunIdRef.current = response.runId;
        replacementFallbackRunIdRef.current = null;
      }
      if (response.type === "DISPOSED") {
        activeRunIdRef.current = null;
        dispatch({ type: "DISPOSED" });
        return;
      }
      latestStatusRef.current = response.snapshot.status;
      if (isTerminal(response.snapshot.status)) {
        autoplayRef.current = false;
        advanceInFlightRef.current = false;
      }
      dispatch({ type: "PROJECTION", response });
      if (
        response.hasMoreEvents &&
        ![...pendingCommandsRef.current.values()].some(
          ({ command }) => command.type === "GET_SNAPSHOT",
        )
      ) {
        postCommand({
          protocolVersion: WORKER_PROTOCOL_VERSION,
          commandId: nextCommandId(),
          type: "GET_SNAPSHOT",
          runId: response.runId,
        });
      }
    };

    worker.onerror = (): void => {
      if (generationRef.current !== generation) {
        return;
      }
      autoplayRef.current = false;
      advanceInFlightRef.current = false;
      pendingCommands.clear();
      replacementFallbackRunIdRef.current = null;
      dispatch({
        type: "SAFE_ERROR",
        connection: "failed",
        message:
          "The simulation worker stopped unexpectedly. The latest valid state has been preserved.",
      });
    };

    return () => {
      generationRef.current += 1;
      autoplayRef.current = false;
      advanceInFlightRef.current = false;
      pendingCommands.clear();
      replacementFallbackRunIdRef.current = null;
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
      if (workerRef.current === worker) {
        workerRef.current = null;
      }
    };
  }, [nextCommandId, postCommand, workerEpoch]);

  useEffect(() => {
    if (
      !autoplayRef.current ||
      state.connection !== "ready" ||
      state.snapshot?.status !== "RUNNING" ||
      advanceInFlightRef.current
    ) {
      return;
    }
    const setting = getPlaybackSetting(speed);
    const timer = window.setTimeout(() => {
      const runId = activeRunIdRef.current;
      if (
        runId === null ||
        !autoplayRef.current ||
        advanceInFlightRef.current
      ) {
        return;
      }
      advanceInFlightRef.current = true;
      postCommand({
        protocolVersion: WORKER_PROTOCOL_VERSION,
        commandId: nextCommandId(),
        type: "ADVANCE",
        runId,
        payload: {
          maxEvents: setting.batchSize,
        },
      });
    }, setting.delayMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [nextCommandId, postCommand, speed, state.connection, state.snapshot]);

  const sendRunCommand = useCallback(
    (
      type:
        | "START"
        | "PAUSE"
        | "RESUME"
        | "STEP"
        | "STOP"
        | "RESET"
        | "GET_SNAPSHOT",
    ): void => {
      const runId = activeRunIdRef.current;
      if (runId === null) {
        return;
      }
      if (
        [...pendingCommandsRef.current.values()].some(
          ({ command }) => command.type === type,
        )
      ) {
        return;
      }
      postCommand({
        protocolVersion: WORKER_PROTOCOL_VERSION,
        commandId: nextCommandId(),
        type,
        runId,
      });
    },
    [nextCommandId, postCommand],
  );

  return {
    ...state,
    speed,
    initialise(scenario): void {
      autoplayRef.current = false;
      advanceInFlightRef.current = false;
      const previousRunId =
        activeRunIdRef.current ?? replacementFallbackRunIdRef.current;
      replacementFallbackRunIdRef.current = previousRunId;
      activeRunIdRef.current = null;
      pendingCommandsRef.current.clear();
      const commandId = nextCommandId();
      dispatch({ type: "INITIALISING" });
      postCommand(
        {
          protocolVersion: WORKER_PROTOCOL_VERSION,
          commandId,
          type: "INITIALISE",
          payload: {
            scenario: structuredClone(scenario),
          },
        },
        previousRunId,
      );
    },
    start(): void {
      autoplayRef.current = true;
      sendRunCommand("START");
    },
    pause(): void {
      autoplayRef.current = false;
      // A batch in flight stays pending: its events belong to the timeline.
      sendRunCommand("PAUSE");
    },
    resume(): void {
      autoplayRef.current = true;
      sendRunCommand("RESUME");
    },
    step(): void {
      autoplayRef.current = false;
      sendRunCommand("STEP");
    },
    stop(): void {
      autoplayRef.current = false;
      sendRunCommand("STOP");
    },
    reset(): void {
      autoplayRef.current = false;
      advanceInFlightRef.current = false;
      pendingCommandsRef.current.clear();
      sendRunCommand("RESET");
    },
    setSpeed,
    retryWorker(): void {
      setWorkerEpoch((current) => current + 1);
    },
  };
}
