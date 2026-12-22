"use client";

import type { SerialScenario } from "@queueforge/sim-core";
import { useMemo, type PointerEvent, type ReactNode } from "react";

import { formatClock } from "@/lib/format";

import type { Playback } from "./playback";
import styles from "./transport.module.css";
import { SPEEDS, type PlaybackControls, type SpeedId } from "./use-playback";

const BUCKETS = 400;
const ICONS = {
  start: "M2 2h2v12H2zM14 2v12L5 8z",
  back: "M11 2v12L3 8zM12 2h2v12h-2z",
  play: "M3 1.500v13L14 8z",
  pause: "M3 2h4v12H3zM9 2h4v12H9z",
  next: "M5 2v12l8-6zM2 2h2v12H2z",
  end: "M12 2h2v12h-2zM2 2v12l9-6z",
} as const;

function Icon({ name }: { readonly name: keyof typeof ICONS }): ReactNode {
  return (
    <svg aria-hidden="true" fill="currentColor" viewBox="0 0 16 16">
      <path d={ICONS[name]} />
    </svg>
  );
}

/** Queue length over the whole run, like the paper of a strip-chart recorder. */
function Strip({
  playback,
  stage,
  name,
  at,
  onSeek,
}: {
  readonly playback: Playback;
  readonly stage: number;
  readonly name: string;
  readonly at: number;
  readonly onSeek: (at: number) => void;
}): ReactNode {
  const { path, peak } = useMemo(() => {
    const trace = playback.queueTrace(stage, BUCKETS);
    const highest = Math.max(...trace);
    const y = (length: number): number =>
      38 - (36 * length) / Math.max(1, highest);
    return {
      peak: highest,
      path: `M0 38${trace.map((length, x) => `V${y(length).toFixed(2)}H${x + 1}`).join("")}V38Z`,
    };
  }, [playback, stage]);
  const x = (BUCKETS * at) / Math.max(1, playback.durationMs);
  const seek = (event: PointerEvent<SVGSVGElement>): void => {
    if (event.buttons === 1) {
      const box = event.currentTarget.getBoundingClientRect();
      onSeek(
        ((event.clientX - box.left) / Math.max(1, box.width)) *
          playback.durationMs,
      );
    }
  };
  return (
    <div className={styles.strip}>
      <span className={styles.stripName} title={name}>
        {name}
      </span>
      <svg
        aria-hidden="true"
        className={styles.paper}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          seek(event);
        }}
        onPointerMove={seek}
        preserveAspectRatio="none"
        viewBox={`0 0 ${BUCKETS} 40`}
      >
        <path
          className={styles.trace}
          d={path}
          vectorEffect="non-scaling-stroke"
        />
        <rect
          className={styles.ahead}
          height="40"
          width={BUCKETS}
          x={x}
          y="0"
        />
        <line
          className={styles.needle}
          vectorEffect="non-scaling-stroke"
          x1={x}
          x2={x}
          y1="0"
          y2="40"
        />
      </svg>
      <button
        aria-label={`Go to the longest queue at ${name}, ${peak} waiting`}
        className={styles.stripPeak}
        disabled={peak === 0}
        onClick={() => onSeek(playback.peakAt(stage))}
        type="button"
      >
        peak {peak}
      </button>
    </div>
  );
}

export function Transport({
  controls,
  scenario,
}: {
  readonly controls: PlaybackControls;
  readonly scenario: SerialScenario;
}): ReactNode {
  const { playback, frame, at, playing, seek, step } = controls;
  const duration = playback?.durationMs ?? 0;
  const disabled = playback === null;
  const clock = formatClock(at, duration);
  return (
    <div aria-label="Playback" className={styles.transport} role="group">
      <div className={styles.controls}>
        <div className={styles.buttons}>
          <button
            aria-label="Go to start"
            className={styles.icon}
            disabled={disabled || at === 0}
            onClick={() => {
              controls.pause();
              seek(0);
            }}
            type="button"
          >
            <Icon name="start" />
          </button>
          <button
            aria-label="Previous event"
            className={styles.icon}
            disabled={disabled || frame?.index === 0}
            onClick={() => step(-1)}
            type="button"
          >
            <Icon name="back" />
          </button>
          <button
            className={`${styles.icon} ${styles.play}`}
            disabled={disabled}
            onClick={playing ? controls.pause : controls.play}
            type="button"
          >
            <Icon name={playing ? "pause" : "play"} />
            {playing ? "Pause" : "Play"}
          </button>
          <button
            aria-label="Next event"
            className={styles.icon}
            disabled={disabled || frame?.index === playback.events.length}
            onClick={() => step(1)}
            type="button"
          >
            <Icon name="next" />
          </button>
          <button
            aria-label="Go to end"
            className={styles.icon}
            disabled={disabled || at === duration}
            onClick={() => {
              controls.pause();
              seek(duration);
            }}
            type="button"
          >
            <Icon name="end" />
          </button>
        </div>
        <output
          aria-label="Simulated time"
          aria-live="off"
          className={styles.clock}
          data-testid="clock"
        >
          {clock}
        </output>
        <label className={styles.speed}>
          Speed
          <select
            onChange={(event) =>
              controls.setSpeed(event.target.value as SpeedId)
            }
            value={controls.speed}
          >
            {SPEEDS.map(({ id, name, seconds }) => (
              <option key={id} value={id}>
                {duration === 0
                  ? name
                  : `${name}, ${Math.max(1, Math.round(duration / seconds / 1_000)).toLocaleString("en-US")}x`}
              </option>
            ))}
          </select>
        </label>
        <p className={styles.counts}>
          <strong data-testid="arrived">{frame?.arrived ?? 0}</strong> arrived,{" "}
          <strong data-testid="completed">{frame?.completed ?? 0}</strong>{" "}
          finished
          {scenario.patienceMs === null ? null : (
            <>
              , <strong data-testid="abandoned">{frame?.abandoned ?? 0}</strong>{" "}
              left
            </>
          )}
        </p>
      </div>
      {playback === null ? null : (
        <div className={styles.recorder}>
          {scenario.stages.map(({ id, name }, index) => (
            <Strip
              at={at}
              key={id}
              name={name}
              onSeek={(next) => {
                controls.pause();
                seek(next);
              }}
              playback={playback}
              stage={index}
            />
          ))}
          <div className={styles.scrub}>
            <label htmlFor="playback-position">Position</label>
            <input
              aria-valuetext={clock}
              id="playback-position"
              max={1_000}
              min={0}
              onChange={(event) =>
                seek((Number(event.target.value) / 1_000) * duration)
              }
              type="range"
              value={Math.round((1_000 * at) / Math.max(1, duration))}
            />
          </div>
        </div>
      )}
    </div>
  );
}
