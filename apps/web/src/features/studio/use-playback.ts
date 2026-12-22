"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { Playback, type Frame } from "./playback";
import type { RunOutput } from "./protocol";

/** Seconds in which the whole run plays. */
export const SPEEDS = [
  { id: "slow", name: "Slow", seconds: 300 },
  { id: "normal", name: "Normal", seconds: 90 },
  { id: "fast", name: "Fast", seconds: 30 },
  { id: "fastest", name: "Fastest", seconds: 10 },
] as const;

export type SpeedId = (typeof SPEEDS)[number]["id"];

const FRAME_MS = 1_000 / 40;

export interface PlaybackControls {
  readonly playback: Playback | null;
  readonly frame: Frame | null;
  readonly at: number;
  readonly playing: boolean;
  readonly speed: SpeedId;
  readonly setSpeed: (speed: SpeedId) => void;
  readonly play: () => void;
  readonly pause: () => void;
  readonly seek: (at: number) => void;
  /** Moves to the next (1) or previous (-1) event. */
  readonly step: (direction: 1 | -1) => void;
}

interface Position {
  readonly output: RunOutput | null;
  readonly at: number;
  /** Set when stepping, because several events can share one time. */
  readonly index: number | null;
}

export function usePlayback(
  output: RunOutput | null,
  options: { readonly autoPlay?: boolean; readonly speed?: SpeedId } = {},
): PlaybackControls {
  const playback = useMemo(
    () =>
      output === null || output.recording === null
        ? null
        : new Playback(output),
    [output],
  );
  const [speed, setSpeed] = useState<SpeedId>(options.speed ?? "normal");
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState<Position>({
    output,
    at: 0,
    index: null,
  });
  if (position.output !== output) {
    // A new run starts at its beginning.
    setPosition({ output, at: 0, index: null });
    setPlaying(options.autoPlay === true && playback !== null);
  }
  const { at } = position;
  const latestAt = useRef(at);
  useEffect(() => {
    latestAt.current = at;
  }, [at]);

  const duration = playback?.durationMs ?? 0;
  useEffect(() => {
    if (!playing || duration === 0) {
      return;
    }
    const seconds = SPEEDS.find(({ id }) => id === speed)?.seconds ?? 90;
    const rate = duration / (seconds * 1_000);
    let previous = performance.now();
    let request = requestAnimationFrame(function tick(now) {
      if (now - previous >= FRAME_MS) {
        // After a hidden tab, continue instead of jumping ahead.
        const elapsed = Math.min(250, now - previous);
        previous = now;
        const next = Math.min(duration, latestAt.current + elapsed * rate);
        latestAt.current = next;
        setPosition((current) => ({ ...current, at: next, index: null }));
        if (next >= duration) {
          setPlaying(false);
          return;
        }
      }
      request = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(request);
  }, [duration, playing, speed]);

  const index = position.index ?? playback?.indexAt(at) ?? 0;
  const frame = useMemo(
    () => playback?.frame(index) ?? null,
    [index, playback],
  );

  const moveTo = (next: number, nextIndex: number | null): void => {
    latestAt.current = next;
    setPosition({ output, at: next, index: nextIndex });
  };
  return {
    playback,
    frame,
    at,
    playing,
    speed,
    setSpeed,
    play: () => {
      if (at >= duration) {
        moveTo(0, null);
      }
      setPlaying(playback !== null);
    },
    pause: () => setPlaying(false),
    seek: (next) => moveTo(Math.min(Math.max(0, next), duration), null),
    step: (direction) => {
      if (playback === null) {
        return;
      }
      setPlaying(false);
      const next = Math.min(
        Math.max(0, index + direction),
        playback.events.length,
      );
      moveTo(playback.events[next - 1]?.at ?? 0, next);
    },
  };
}
