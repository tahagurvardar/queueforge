"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { errorMessage } from "@/lib/format";

import { RecordDatabase, type Records } from "./database";
import {
  newRecordId,
  sealRecord,
  type RecordTypes,
  type StoreName,
} from "./records";

const NONE: Records = {
  scenarios: [],
  runs: [],
  experiments: [],
  unreadable: [],
};

type Content<Name extends StoreName> = Omit<
  RecordTypes[Name],
  "digest" | "id" | "recordVersion" | "savedAt"
>;

export interface RecordsValue extends Records {
  readonly status: "loading" | "ready" | "unavailable";
  readonly error: string | null;
  /** Gives the stored record. Pass an ID to replace that record. */
  readonly save: <Name extends StoreName>(
    store: Name,
    content: Content<Name>,
    id?: string,
  ) => Promise<RecordTypes[Name]>;
  readonly remove: (store: StoreName, id: string) => Promise<void>;
  readonly reload: () => Promise<void>;
}

const RecordsContext = createContext<RecordsValue | null>(null);

export function RecordsProvider({
  children,
}: {
  readonly children: ReactNode;
}): ReactNode {
  const [database] = useState(() => new RecordDatabase());
  const [records, setRecords] = useState<Records>(NONE);
  const [status, setStatus] = useState<RecordsValue["status"]>("loading");
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async (): Promise<void> => {
    try {
      setRecords(await database.load());
      setStatus("ready");
      setError(null);
    } catch (caught) {
      setStatus("unavailable");
      setError(errorMessage(caught));
    }
  }, [database]);

  useEffect(() => {
    // Deferred, so that a development double mount opens the database once.
    const timer = setTimeout(() => void reload());
    return () => {
      clearTimeout(timer);
      database.close();
    };
  }, [database, reload]);

  const value = useMemo<RecordsValue>(
    () => ({
      ...records,
      status,
      error,
      reload,
      save: async (store, content, id = newRecordId(store)) => {
        const record = sealRecord<typeof store>({
          ...content,
          id,
          savedAt: new Date().toISOString(),
        } as Parameters<typeof sealRecord<typeof store>>[0]);
        await database.put(store, record);
        await reload();
        return record;
      },
      remove: async (store, id) => {
        await database.remove(store, id);
        await reload();
      },
    }),
    [database, error, records, reload, status],
  );
  return <RecordsContext value={value}>{children}</RecordsContext>;
}

export function useRecords(): RecordsValue {
  const value = useContext(RecordsContext);
  if (value === null) {
    throw new Error("useRecords must be used inside RecordsProvider.");
  }
  return value;
}
