"use client";

import type { SerialEvent, SerialScenario } from "@queueforge/sim-core";
import { useMemo, useState, type ReactNode } from "react";

import { formatClock, formatDuration } from "@/lib/format";

import styles from "./events.module.css";
import type { Playback } from "./playback";

const SHOWN = 80;

function describe(event: SerialEvent, scenario: SerialScenario): string {
  const stage = scenario.stages[event.stage ?? 0]?.name.toLowerCase() ?? "";
  const lasted = formatDuration(event.durationMs ?? 0);
  switch (event.type) {
    case "QUEUED":
      return event.stage === 0
        ? `arrived and waits for ${stage}`
        : `waits for ${stage}`;
    case "STARTED":
      return `started ${stage} after waiting ${lasted}`;
    case "SERVED":
      return `finished ${stage}, which took ${lasted}`;
    case "COMPLETED":
      return `is done, ${lasted} after arriving`;
    case "ABANDONED":
      return `gave up after waiting ${lasted}`;
    case "RUN_COMPLETED":
      return "Everything was finished";
    case "RUN_STOPPED":
      return "The run stopped at its limit";
  }
}

const TONES: Partial<Record<SerialEvent["type"], string | undefined>> = {
  QUEUED: styles.waiting,
  ABANDONED: styles.left,
  STARTED: styles.working,
};

function EventList({
  events,
  scenario,
  playback,
  onSelect,
  onSeek,
}: {
  readonly events: readonly SerialEvent[];
  readonly scenario: SerialScenario;
  readonly playback: Playback;
  readonly onSelect?: (entity: number) => void;
  readonly onSeek?: (at: number) => void;
}): ReactNode {
  return (
    <ol className={styles.list}>
      {events.map((event) => {
        const clock = formatClock(event.at, playback.durationMs);
        return (
          <li className={TONES[event.type]} key={event.sequence}>
            {onSeek === undefined ? (
              <span className={styles.time}>{clock}</span>
            ) : (
              <button
                className={styles.time}
                onClick={() => onSeek(event.at)}
                title="Go to this moment"
                type="button"
              >
                {clock}
              </button>
            )}
            <span>
              {event.entity === null ? null : onSelect === undefined ? (
                `${event.entity + 1} `
              ) : (
                <>
                  <button
                    aria-label={`Follow number ${event.entity + 1}`}
                    className={styles.entity}
                    onClick={() => onSelect(event.entity ?? 0)}
                    type="button"
                  >
                    {event.entity + 1}
                  </button>{" "}
                </>
              )}
              {describe(event, scenario)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** The latest events up to the playback position, newest first. */
export function EventTimeline({
  playback,
  scenario,
  index,
  onSelect,
  onSeek,
}: {
  readonly playback: Playback;
  readonly scenario: SerialScenario;
  readonly index: number;
  readonly onSelect: (entity: number) => void;
  readonly onSeek: (at: number) => void;
}): ReactNode {
  const [filter, setFilter] = useState("all");
  const events = useMemo(() => {
    const found: SerialEvent[] = [];
    for (let at = index - 1; at >= 0 && found.length < SHOWN; at -= 1) {
      const event = playback.events[at] as SerialEvent;
      if (
        filter === "all" ||
        (filter === "left"
          ? event.type === "ABANDONED"
          : scenario.stages[event.stage ?? -1]?.id === filter)
      ) {
        found.push(event);
      }
    }
    return found;
  }, [filter, index, playback, scenario]);
  return (
    <>
      <label className={styles.filter}>
        Show
        <select
          onChange={(event) => setFilter(event.target.value)}
          value={filter}
        >
          <option value="all">all events</option>
          {scenario.stages.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
          {scenario.patienceMs === null ? null : (
            <option value="left">those who gave up</option>
          )}
        </select>
      </label>
      {events.length === 0 ? (
        <p className={styles.none}>
          Nothing has happened yet. Press Play or move the position.
        </p>
      ) : (
        <EventList
          events={events}
          onSeek={onSeek}
          onSelect={onSelect}
          playback={playback}
          scenario={scenario}
        />
      )}
    </>
  );
}

/** Everything that happened to one entity during the whole run. */
export function Journey({
  playback,
  scenario,
  classOf,
  entity,
  onSelect,
  onSeek,
}: {
  readonly playback: Playback;
  readonly scenario: SerialScenario;
  readonly classOf: readonly number[];
  readonly entity: number | null;
  readonly onSelect: (entity: number | null) => void;
  readonly onSeek: (at: number) => void;
}): ReactNode {
  const events = useMemo(
    () => (entity === null ? [] : playback.journey(entity)),
    [entity, playback],
  );
  return (
    <>
      <label className={styles.filter}>
        Number
        <input
          inputMode="numeric"
          max={classOf.length}
          min={1}
          onChange={(event) => {
            const next = Number(event.target.value);
            onSelect(
              Number.isInteger(next) && next >= 1 && next <= classOf.length
                ? next - 1
                : null,
            );
          }}
          type="number"
          value={entity === null ? "" : entity + 1}
        />
        of {classOf.length.toLocaleString("en-US")}
      </label>
      {entity === null ? (
        <p className={styles.none}>
          Enter a number, or select a shape in the line, to follow it through
          every stage.
        </p>
      ) : events.length === 0 ? (
        <p className={styles.none}>
          Number {entity + 1} never arrived, because the run stopped first.
        </p>
      ) : (
        <>
          <p className={styles.none}>
            {scenario.classes[classOf[entity] ?? 0]?.name}
          </p>
          <EventList
            events={events}
            onSeek={onSeek}
            playback={playback}
            scenario={scenario}
          />
        </>
      )}
    </>
  );
}
