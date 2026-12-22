"use client";

import { useCallback, useEffect, useState } from "react";

import { errorMessage } from "@/lib/format";

export interface Polled<T> {
  readonly data: T | null;
  readonly error: string | null;
  readonly refresh: () => void;
}

/**
 * Loads again after `everyMs`, one request at a time, while the page is
 * visible. `load` must be stable; null loads nothing.
 */
export function usePoll<T>(
  load: (() => Promise<T>) | null,
  everyMs: number,
): Polled<T> {
  const [state, setState] = useState<{
    readonly source: unknown;
    readonly data: T | null;
    readonly error: string | null;
  }>({ source: load, data: null, error: null });
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (load === null) {
      return;
    }
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async (): Promise<void> => {
      if (!document.hidden) {
        try {
          const data = await load();
          if (active) {
            setState({ source: load, data, error: null });
          }
        } catch (error) {
          if (active) {
            setState((current) => ({
              source: load,
              data: current.source === load ? current.data : null,
              error: errorMessage(error),
            }));
          }
        }
      }
      if (active) {
        timer = setTimeout(() => void poll(), everyMs);
      }
    };
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [everyMs, load, round]);
  const refresh = useCallback(() => setRound((value) => value + 1), []);
  const isCurrent = state.source === load;
  return {
    data: isCurrent ? state.data : null,
    error: isCurrent ? state.error : null,
    refresh,
  };
}
