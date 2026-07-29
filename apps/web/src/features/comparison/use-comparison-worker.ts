"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ENGINE_VERSION,
  digest,
  type ScenarioConfig,
} from "@queueforge/sim-core";

import {
  COMPARISON_PROTOCOL_VERSION,
  isComparisonWorkerResponse,
  type ComparisonCompletedResponse,
  type ComparisonWorkerCommand,
} from "./protocol";

export interface ComparisonWorkerPort {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(message: ComparisonWorkerCommand): void;
  terminate(): void;
}

export type ComparisonWorkerFactory = () => ComparisonWorkerPort;

export interface ComparisonWorkerController {
  readonly connection: "connecting" | "ready" | "failed";
  readonly running: boolean;
  readonly result: ComparisonCompletedResponse | null;
  readonly error: string | null;
  readonly announcement: string;
  readonly runComparison: (scenario: ScenarioConfig) => void;
  readonly cancel: () => void;
  readonly retry: () => void;
}

function defaultWorkerFactory(): ComparisonWorkerPort {
  return new Worker(
    new URL("../../workers/comparison.worker.ts", import.meta.url),
    { type: "module" },
  );
}

export function useComparisonWorker(
  workerFactory: ComparisonWorkerFactory = defaultWorkerFactory,
): ComparisonWorkerController {
  const workerFactoryRef = useRef(workerFactory);
  const workerRef = useRef<ComparisonWorkerPort | null>(null);
  const generationRef = useRef(0);
  const pendingRef = useRef<{
    readonly commandId: string;
    readonly jobId: string;
    readonly configDigest: string;
  } | null>(null);
  const [connection, setConnection] =
    useState<ComparisonWorkerController["connection"]>("connecting");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<ComparisonCompletedResponse | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState(
    "Connecting to the comparison worker.",
  );

  const connect = useCallback((): void => {
    if (workerRef.current !== null) {
      return;
    }
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    pendingRef.current = null;
    setConnection("connecting");
    setRunning(false);
    setError(null);
    try {
      const worker = workerFactoryRef.current();
      workerRef.current = worker;
      worker.onmessage = (event): void => {
        if (generation !== generationRef.current) {
          return;
        }
        if (!isComparisonWorkerResponse(event.data)) {
          if (pendingRef.current !== null) {
            pendingRef.current = null;
            setRunning(false);
            setError(
              "The comparison Worker returned an invalid or mismatched result.",
            );
            setAnnouncement(
              "The comparison Worker returned an invalid or mismatched result.",
            );
          }
          return;
        }
        const response = event.data;
        if (response.type === "COMPARISON_WORKER_READY") {
          setConnection("ready");
          setAnnouncement("Comparison worker ready.");
          return;
        }
        const pending = pendingRef.current;
        if (
          pending === null ||
          response.commandId !== pending.commandId ||
          response.jobId !== pending.jobId
        ) {
          return;
        }
        pendingRef.current = null;
        setRunning(false);
        if (response.type === "COMPARISON_COMPLETED") {
          if (
            response.configDigest !== pending.configDigest ||
            response.engineVersion !== ENGINE_VERSION
          ) {
            setResult(null);
            setError(
              "The comparison Worker returned an invalid or mismatched result.",
            );
            setAnnouncement(
              "The comparison Worker returned an invalid or mismatched result.",
            );
            return;
          }
          setResult(response);
          setError(null);
          setAnnouncement("Strategy comparison completed.");
        } else if (response.type === "COMPARISON_ERROR") {
          setError(response.message);
          setAnnouncement(response.message);
        }
      };
      worker.onerror = (): void => {
        if (generation !== generationRef.current) {
          return;
        }
        worker.terminate();
        workerRef.current = null;
        pendingRef.current = null;
        setConnection("failed");
        setRunning(false);
        setError("The comparison worker became unavailable.");
        setAnnouncement("The comparison worker became unavailable.");
      };
      // Dedicated Worker messages are queued until its module is ready. A
      // successfully constructed port can therefore accept the first command
      // even if Strict Mode replaces an earlier handshake generation.
      setConnection("ready");
      setAnnouncement("Comparison worker ready.");
    } catch {
      workerRef.current = null;
      setConnection("failed");
      setError("This browser could not create the comparison worker.");
      setAnnouncement("This browser could not create the comparison worker.");
    }
  }, []);

  useEffect(() => {
    const connectionTimer = window.setTimeout(connect, 0);
    return () => {
      window.clearTimeout(connectionTimer);
      generationRef.current += 1;
      workerRef.current?.terminate();
      workerRef.current = null;
      pendingRef.current = null;
    };
  }, [connect]);

  const runComparison = useCallback((scenario: ScenarioConfig): void => {
    const worker = workerRef.current;
    if (worker === null || pendingRef.current !== null) {
      return;
    }
    const commandId = crypto.randomUUID();
    const jobId = crypto.randomUUID();
    pendingRef.current = {
      commandId,
      jobId,
      configDigest: digest(scenario),
    };
    setRunning(true);
    setResult(null);
    setError(null);
    setAnnouncement("Running FIFO and SEPT-with-ageing on one workload.");
    worker.postMessage({
      protocolVersion: COMPARISON_PROTOCOL_VERSION,
      type: "RUN_COMPARISON",
      commandId,
      jobId,
      scenario,
    });
  }, []);

  const cancel = useCallback((): void => {
    if (pendingRef.current === null) {
      return;
    }
    generationRef.current += 1;
    workerRef.current?.terminate();
    workerRef.current = null;
    pendingRef.current = null;
    setRunning(false);
    setResult(null);
    setAnnouncement("Comparison cancelled.");
    connect();
  }, [connect]);

  return {
    connection,
    running,
    result,
    error,
    announcement,
    runComparison,
    cancel,
    retry: connect,
  };
}
