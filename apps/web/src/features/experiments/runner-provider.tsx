"use client";

import {
  summariseExperiment,
  type ExperimentSpec,
  type ReplicationResult,
} from "@queueforge/sim-core";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { useRecords } from "@/features/records/records-provider";
import type { ExperimentData } from "@/features/records/files";
import {
  CancelledError,
  runExperimentInWorker,
} from "@/features/studio/engine-client";
import { errorMessage } from "@/lib/format";

export interface LocalExperiment {
  readonly spec: ExperimentSpec;
  readonly state: "RUNNING" | "FINISHED" | "CANCELLED" | "FAILED";
  readonly completed: number;
  /** Set once the run ended with at least one replication. */
  readonly data: ExperimentData | null;
  /** Null when the browser could not save the result. */
  readonly recordId: string | null;
  readonly error: string | null;
}

export interface RunnerValue {
  readonly current: LocalExperiment | null;
  /** Resolves with the final state. Only one experiment runs at a time. */
  readonly start: (spec: ExperimentSpec) => Promise<LocalExperiment>;
  readonly cancel: () => void;
}

const RunnerContext = createContext<RunnerValue | null>(null);

/** Lives above the pages, so an experiment continues while people browse. */
export function RunnerProvider({
  children,
}: {
  readonly children: ReactNode;
}): ReactNode {
  const { save } = useRecords();
  const latestSave = useRef(save);
  useEffect(() => {
    latestSave.current = save;
  }, [save]);
  const [current, setCurrent] = useState<LocalExperiment | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  const start = useCallback(
    async (spec: ExperimentSpec): Promise<LocalExperiment> => {
      if (controller.current !== null) {
        throw new Error("Another experiment is still running in this browser.");
      }
      const own = new AbortController();
      controller.current = own;
      const results: ReplicationResult[] = [];
      let shownAt = 0;
      const running: LocalExperiment = {
        spec,
        state: "RUNNING",
        completed: 0,
        data: null,
        recordId: null,
        error: null,
      };
      setCurrent(running);
      let end: LocalExperiment;
      try {
        await runExperimentInWorker(
          spec,
          (result) => {
            results.push(result);
            // Short replications would otherwise render hundreds of times.
            if (performance.now() - shownAt > 80) {
              shownAt = performance.now();
              setCurrent({ ...running, completed: results.length });
            }
          },
          own.signal,
        );
        end = { ...running, state: "FINISHED" };
      } catch (error) {
        end =
          error instanceof CancelledError
            ? { ...running, state: "CANCELLED" }
            : { ...running, state: "FAILED", error: errorMessage(error) };
      }
      const data =
        results.length === 0
          ? null
          : {
              spec,
              replications: results,
              report: summariseExperiment(spec, results),
            };
      end = { ...end, completed: results.length, data };
      if (end.state === "FINISHED" && data !== null) {
        try {
          const record = await latestSave.current("experiments", {
            source: "BROWSER",
            ...data,
          });
          end = { ...end, recordId: record.id };
        } catch (error) {
          end = { ...end, error: errorMessage(error) };
        }
      }
      controller.current = null;
      setCurrent(end);
      return end;
    },
    [],
  );
  const cancel = useCallback(() => controller.current?.abort(), []);
  const value = useMemo(
    () => ({ current, start, cancel }),
    [cancel, current, start],
  );
  return <RunnerContext value={value}>{children}</RunnerContext>;
}

export function useRunner(): RunnerValue {
  const value = useContext(RunnerContext);
  if (value === null) {
    throw new Error("useRunner must be used inside RunnerProvider.");
  }
  return value;
}
