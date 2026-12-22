"use client";

import {
  QueueForgeClient,
  type Readiness,
  type ServiceInfo,
} from "@queueforge/api-client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export const DEFAULT_ADDRESS = "http://127.0.0.1:4310";
const STORAGE_KEY = "queueforge.service";
const CHECK_EVERY_MS = 5_000;

export interface ServiceValue {
  /**
   * OFF: not asked for. Nothing is contacted until the person connects.
   * NO_WORKER: jobs can be submitted, but nothing would run them.
   */
  readonly status: "OFF" | "CONNECTING" | "READY" | "NO_WORKER" | "UNREACHABLE";
  readonly address: string;
  readonly client: QueueForgeClient | null;
  readonly info: ServiceInfo | null;
  readonly readiness: Readiness | null;
  /** Throws when the address is not a loopback address. */
  readonly connect: (address: string) => void;
  readonly disconnect: () => void;
}

const ServiceContext = createContext<ServiceValue | null>(null);

/** The service has no authentication, so only this computer is accepted. */
export function parseServiceAddress(input: string): string {
  const url = URL.canParse(input) ? new URL(input) : null;
  if (
    url === null ||
    url.protocol !== "http:" ||
    !["127.0.0.1", "localhost"].includes(url.hostname) ||
    url.origin !== input.replace(/\/$/, "")
  ) {
    throw new Error(
      `Enter an address on this computer, such as ${DEFAULT_ADDRESS}.`,
    );
  }
  return url.origin;
}

function readStored(): string | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === null ? null : parseServiceAddress(stored);
  } catch {
    return null;
  }
}

function store(address: string | null): void {
  try {
    if (address === null) {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, address);
    }
  } catch {
    // Without storage the choice lasts until the page is closed.
  }
}

export function ServiceProvider({
  children,
}: {
  readonly children: ReactNode;
}): ReactNode {
  const [address, setAddress] = useState<string | null>(null);
  const [state, setState] = useState<
    Pick<ServiceValue, "info" | "readiness" | "status">
  >({ status: "OFF", info: null, readiness: null });

  const choose = useCallback((next: string | null): void => {
    setAddress(next);
    setState({
      status: next === null ? "OFF" : "CONNECTING",
      info: null,
      readiness: null,
    });
  }, []);

  useEffect(() => {
    const stored = readStored();
    if (stored !== null) {
      // Storage exists only in the browser, so the first render cannot use it.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      choose(stored);
    }
  }, [choose]);

  const client = useMemo(
    () => (address === null ? null : new QueueForgeClient(address)),
    [address],
  );
  useEffect(() => {
    if (client === null) {
      return;
    }
    let active = true;
    let info: ServiceInfo | null = null;
    const check = async (): Promise<void> => {
      if (document.hidden) {
        return;
      }
      try {
        const readiness = await client.ready();
        info ??= await client.info();
        if (active) {
          setState({
            status: readiness.liveWorkers > 0 ? "READY" : "NO_WORKER",
            info,
            readiness,
          });
        }
      } catch {
        if (active) {
          setState({ status: "UNREACHABLE", info: null, readiness: null });
        }
      }
    };
    void check();
    const timer = setInterval(() => void check(), CHECK_EVERY_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [client]);

  const value = useMemo<ServiceValue>(
    () => ({
      ...state,
      client,
      address: address ?? DEFAULT_ADDRESS,
      connect: (input) => {
        const next = parseServiceAddress(input);
        store(next);
        choose(next);
      },
      disconnect: () => {
        store(null);
        choose(null);
      },
    }),
    [address, choose, client, state],
  );
  return <ServiceContext value={value}>{children}</ServiceContext>;
}

export function useService(): ServiceValue {
  const value = useContext(ServiceContext);
  if (value === null) {
    throw new Error("useService must be used inside ServiceProvider.");
  }
  return value;
}
