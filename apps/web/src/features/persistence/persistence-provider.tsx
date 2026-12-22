"use client";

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
import type { ScenarioConfig } from "@queueforge/sim-core";

import { IndexedDbQueueForgeRepository } from "./indexeddb-repository";
import { RepositoryError, type QueueForgeRepository } from "./repository";
import type {
  PersistenceAvailability,
  QuarantinedRecord,
  SaveComparisonInput,
  SavedComparisonPair,
  SavedRunRecord,
  SavedScenarioRecord,
  SaveRunInput,
} from "./types";

export interface PersistenceContextValue {
  readonly availability: PersistenceAvailability;
  readonly loading: boolean;
  readonly scenarios: readonly SavedScenarioRecord[];
  readonly runs: readonly SavedRunRecord[];
  readonly quarantined: readonly QuarantinedRecord[];
  readonly error: string | null;
  readonly announcement: string;
  readonly refresh: () => Promise<void>;
  readonly clearError: () => void;
  readonly getScenario: (id: string) => Promise<SavedScenarioRecord | null>;
  readonly saveScenario: (
    config: ScenarioConfig,
  ) => Promise<SavedScenarioRecord>;
  readonly renameScenario: (
    id: string,
    name: string,
  ) => Promise<SavedScenarioRecord>;
  readonly duplicateScenario: (id: string) => Promise<SavedScenarioRecord>;
  readonly deleteScenario: (id: string) => Promise<void>;
  readonly getRun: (id: string) => Promise<SavedRunRecord | null>;
  readonly saveRun: (input: SaveRunInput) => Promise<SavedRunRecord>;
  readonly saveComparison: (
    input: SaveComparisonInput,
  ) => Promise<SavedComparisonPair>;
  readonly deleteRun: (id: string) => Promise<void>;
  readonly deleteQuarantined: (record: QuarantinedRecord) => Promise<void>;
}

const PersistenceContext = createContext<PersistenceContextValue | null>(null);

function userMessage(error: unknown): string {
  if (error instanceof RepositoryError) {
    return error.message;
  }
  return "The browser-local operation could not be completed.";
}

export function PersistenceProvider({
  children,
  repository: repositoryOverride,
}: Readonly<{
  children: ReactNode;
  repository?: QueueForgeRepository;
}>): ReactNode {
  const [repository] = useState<QueueForgeRepository>(
    () => repositoryOverride ?? new IndexedDbQueueForgeRepository(),
  );
  const mounted = useRef(false);
  const lifecycleGeneration = useRef(0);
  const [availability, setAvailability] =
    useState<PersistenceAvailability>("checking");
  const [loading, setLoading] = useState(true);
  const [scenarios, setScenarios] = useState<readonly SavedScenarioRecord[]>(
    [],
  );
  const [runs, setRuns] = useState<readonly SavedRunRecord[]>([]);
  const [quarantined, setQuarantined] = useState<readonly QuarantinedRecord[]>(
    [],
  );
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState(
    "Checking browser-local storage.",
  );

  const handleError = useCallback((caught: unknown): void => {
    if (!mounted.current) {
      return;
    }
    const message = userMessage(caught);
    setError(message);
    setAnnouncement(message);
    if (caught instanceof RepositoryError && caught.code === "UNAVAILABLE") {
      setAvailability("unavailable");
    } else {
      setAvailability((current) =>
        current === "checking" ? "unavailable" : current,
      );
    }
  }, []);

  /** Resolves to false when the stored records could not be read again. */
  const reload = useCallback(async (): Promise<boolean> => {
    if (mounted.current) {
      setLoading(true);
    }
    try {
      const library = await repository.loadLibrary();
      if (!mounted.current) {
        return true;
      }
      setScenarios(library.scenarios);
      setRuns(library.runs);
      setQuarantined(library.quarantined);
      setAvailability("available");
      setError(null);
      const scenarioLabel =
        library.scenarios.length === 1 ? "scenario" : "scenarios";
      const runLabel = library.runs.length === 1 ? "run" : "runs";
      const unreadable =
        library.quarantined.length === 0
          ? ""
          : ` ${library.quarantined.length} unreadable ${library.quarantined.length === 1 ? "record is" : "records are"} quarantined.`;
      setAnnouncement(
        `Local library ready with ${library.scenarios.length} ${scenarioLabel} and ${library.runs.length} ${runLabel}.${unreadable}`,
      );
      return true;
    } catch (caught) {
      handleError(caught);
      return false;
    } finally {
      if (mounted.current) {
        setLoading(false);
      }
    }
  }, [handleError, repository]);

  const refresh = useCallback(async (): Promise<void> => {
    await reload();
  }, [reload]);

  useEffect(() => {
    const generation = lifecycleGeneration.current + 1;
    lifecycleGeneration.current = generation;
    mounted.current = true;
    queueMicrotask(() => {
      if (mounted.current && lifecycleGeneration.current === generation) {
        void refresh();
      }
    });
    return () => {
      mounted.current = false;
      lifecycleGeneration.current += 1;
      repository.close?.();
    };
  }, [refresh, repository]);

  const afterMutation = useCallback(
    async <T,>(operation: () => Promise<T>, message: string): Promise<T> => {
      try {
        const result = await operation();
        if ((await reload()) && mounted.current) {
          setAnnouncement(message);
        } else if (mounted.current) {
          const stale = `${message} The list could not be refreshed and may be out of date.`;
          setError(stale);
          setAnnouncement(stale);
        }
        return result;
      } catch (caught) {
        handleError(caught);
        throw caught;
      }
    },
    [handleError, reload],
  );

  // Stable, so that a page reading one run does not read it again on every update.
  const getRun = useCallback(
    async (id: string): Promise<SavedRunRecord | null> => {
      try {
        return await repository.getRun(id);
      } catch (caught) {
        handleError(caught);
        throw caught;
      }
    },
    [handleError, repository],
  );

  const value = useMemo<PersistenceContextValue>(
    () => ({
      availability,
      loading,
      scenarios,
      runs,
      quarantined,
      error,
      announcement,
      refresh,
      clearError: () => setError(null),
      getScenario: async (id) => {
        try {
          return await repository.getScenario(id);
        } catch (caught) {
          handleError(caught);
          throw caught;
        }
      },
      saveScenario: (config) =>
        afterMutation(
          () => repository.saveScenario(config),
          "Scenario saved to this browser.",
        ),
      renameScenario: (id, name) =>
        afterMutation(
          () => repository.renameScenario(id, name),
          "Saved scenario renamed.",
        ),
      duplicateScenario: (id) =>
        afterMutation(
          () => repository.duplicateScenario(id),
          "Saved scenario duplicated.",
        ),
      deleteScenario: (id) =>
        afterMutation(
          () => repository.deleteScenario(id),
          "Saved scenario deleted.",
        ),
      getRun,
      saveRun: (input) =>
        afterMutation(
          () => repository.saveRun(input),
          "Run saved to this browser.",
        ),
      saveComparison: (input) =>
        afterMutation(
          () => repository.saveComparison(input),
          "Both comparison runs were saved atomically.",
        ),
      deleteRun: (id) =>
        afterMutation(() => repository.deleteRun(id), "Saved run deleted."),
      deleteQuarantined: (record) =>
        afterMutation(
          () => repository.deleteQuarantined(record),
          "Unreadable record deleted.",
        ),
    }),
    [
      afterMutation,
      announcement,
      availability,
      error,
      getRun,
      handleError,
      loading,
      quarantined,
      refresh,
      repository,
      runs,
      scenarios,
    ],
  );

  return (
    <PersistenceContext.Provider value={value}>
      {children}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </PersistenceContext.Provider>
  );
}

export function usePersistence(): PersistenceContextValue {
  const context = useContext(PersistenceContext);
  if (context === null) {
    throw new Error("usePersistence must be used inside PersistenceProvider.");
  }
  return context;
}
