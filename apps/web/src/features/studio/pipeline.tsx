"use client";

import type { SerialScenario } from "@queueforge/sim-core";
import {
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from "react";

import { describeDiscipline } from "./labels";
import styles from "./pipeline.module.css";
import type { Frame } from "./playback";

const MAX_TOKENS = 60;
const MOVE_MS = 220;
/** Above this many events per frame, movement would only flicker. */
const MAX_ANIMATED_STEP = 12;

/** One shape per class. Colour is reserved for waiting and working. */
const SHAPES: readonly ReactNode[] = [
  <circle cx="7" cy="7" key="0" r="5.5" />,
  <rect height="10.5" key="1" width="10.5" x="1.75" y="1.75" />,
  <path d="M7 1l6 11.5H1z" key="2" />,
  <path d="M7 .5L13.500 7 7 13.500 .5 7z" key="3" />,
  <path
    d="M4.700 1h4.600v3.700H13v4.600H9.300V13H4.700V9.300H1V4.700h3.700z"
    key="4"
  />,
  <path d="M1 3h12v8H1z" key="5" />,
];

function Shape({ classIndex }: { readonly classIndex: number }): ReactNode {
  return (
    <svg aria-hidden="true" fill="currentColor" viewBox="0 0 14 14">
      {SHAPES[classIndex % SHAPES.length]}
    </svg>
  );
}

function prefersReducedMotion(): boolean {
  return (
    typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Slides every token from its previous place to its new one. */
function useTokenMotion(index: number) {
  const root = useRef<HTMLOListElement>(null);
  const places = useRef(new Map<string, DOMRect>());
  const previousIndex = useRef(index);
  useLayoutEffect(() => {
    const step = Math.abs(index - previousIndex.current);
    previousIndex.current = index;
    const before = places.current;
    const next = new Map<string, DOMRect>();
    const animate =
      step > 0 && step <= MAX_ANIMATED_STEP && !prefersReducedMotion();
    if (step > MAX_ANIMATED_STEP) {
      places.current = next;
      return;
    }
    for (const token of root.current?.querySelectorAll<HTMLElement>(
      "[data-entity]",
    ) ?? []) {
      const id = token.dataset.entity ?? "";
      const place = token.getBoundingClientRect();
      next.set(id, place);
      const old = before.get(id);
      if (!animate || old === undefined) {
        continue;
      }
      const x = old.left - place.left;
      const y = old.top - place.top;
      if (Math.abs(x) + Math.abs(y) > 1) {
        token.animate(
          [{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }],
          { duration: MOVE_MS, easing: "cubic-bezier(.3,.7,.3,1)" },
        );
      }
    }
    places.current = next;
  }, [index]);
  return root;
}

/** How the servers of a stage are drawn, in CSS pixels. */
function serverGrid(capacity: number): {
  readonly rows: number;
  readonly cell: number;
  readonly width: number;
} {
  const rows = Math.min(capacity, capacity <= 4 ? 4 : capacity <= 20 ? 5 : 8);
  const cell = capacity <= 20 ? 30 : 20;
  return { rows, cell, width: Math.ceil(capacity / rows) * (cell + 4) };
}

/** Padding of a stage and the smallest useful waiting line. */
const STAGE_MARGIN = 110;
const NARROWEST_STAGE = 176;

export function ClassLegend({
  scenario,
}: {
  readonly scenario: SerialScenario;
}): ReactNode {
  return (
    <ul aria-label="Shapes" className={styles.legend}>
      {scenario.classes.map(({ id, name }, index) => (
        <li key={id}>
          <Shape classIndex={index} />
          {name}
        </li>
      ))}
    </ul>
  );
}

export function Pipeline({
  scenario,
  frame,
  at,
  classOf,
  selected = null,
  onSelect,
}: {
  readonly scenario: SerialScenario;
  /** Null before the first run. */
  readonly frame: Frame | null;
  readonly at: number;
  readonly classOf: readonly number[];
  readonly selected?: number | null;
  readonly onSelect?: (entity: number) => void;
}): ReactNode {
  const root = useTokenMotion(frame?.index ?? 0);
  const token = (entity: number, tone: string | undefined): ReactNode => (
    <span
      className={`${styles.token} ${entity === selected ? styles.selected : tone}`}
      data-entity={entity}
      key={entity}
    >
      <Shape classIndex={classOf[entity] ?? 0} />
    </span>
  );
  const select = (event: MouseEvent): void => {
    const target = (event.target as Element).closest<HTMLElement>(
      "[data-entity]",
    );
    if (target !== null) {
      onSelect?.(Number(target.dataset.entity));
    }
  };
  return (
    // The event list offers the same selection to the keyboard.
    <ol
      aria-label="Stages"
      className={styles.pipeline}
      onClick={onSelect === undefined ? undefined : select}
      ref={root}
      style={
        {
          "--narrowest": `${Math.max(
            NARROWEST_STAGE,
            ...scenario.stages.map(
              ({ capacity }) => serverGrid(capacity).width + STAGE_MARGIN,
            ),
          )}px`,
        } as CSSProperties
      }
    >
      {scenario.stages.map((stage, index) => {
        const state = frame?.stages[index];
        const queue = state?.queue ?? [];
        const servers =
          state?.servers ?? Array.from({ length: stage.capacity }, () => null);
        const busy = servers.filter((server) => server !== null).length;
        const { rows, cell } = serverGrid(stage.capacity);
        return (
          <li className={styles.stage} key={stage.id}>
            <div className={styles.name}>
              <h3>{stage.name}</h3>
              <p>{describeDiscipline(stage.discipline)}</p>
            </div>
            <div aria-hidden="true" className={styles.floor}>
              <div className={styles.lane}>
                {queue
                  .slice(0, MAX_TOKENS)
                  .map((entity) => token(entity, styles.waiting))}
                {queue.length > MAX_TOKENS ? (
                  <span className={styles.more}>
                    +{queue.length - MAX_TOKENS}
                  </span>
                ) : null}
              </div>
              <div
                className={styles.servers}
                style={
                  {
                    "--rows": rows,
                    "--cell": `${cell}px`,
                  } as CSSProperties
                }
              >
                {servers.map((server, number) => {
                  const done =
                    server === null || server.endsAt === null
                      ? 0
                      : (at - server.startedAt) /
                        Math.max(1, server.endsAt - server.startedAt);
                  return (
                    <span
                      className={`${styles.server} ${server === null ? styles.idle : ""}`}
                      key={number}
                    >
                      {server === null ? null : (
                        <>
                          <span
                            className={styles.done}
                            style={{
                              height: `${100 * Math.min(1, Math.max(0, done))}%`,
                            }}
                          />
                          {token(server.entity, styles.busy)}
                        </>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
            <dl className={styles.counts}>
              <div>
                <dt>waiting</dt>
                <dd data-testid={`waiting-${stage.id}`}>{queue.length}</dd>
              </div>
              <div>
                <dt>of {stage.capacity} working</dt>
                <dd data-testid={`working-${stage.id}`}>{busy}</dd>
              </div>
            </dl>
          </li>
        );
      })}
    </ol>
  );
}
