"use client";

import { useState, type ReactNode } from "react";
import type { DomainEvent } from "@queueforge/sim-core";

import { Button, Panel } from "@/components/ui";

import {
  describeEvent,
  filterRecentEvents,
  formatSimulatedTime,
  type EventFilter,
} from "../selectors";

const FILTERS = [
  ["ALL", "All"],
  ["CUSTOMER", "Customer"],
  ["ORDERING", "Ordering"],
  ["KITCHEN", "Kitchen"],
  ["PICKUP", "Pickup"],
  ["LIFECYCLE", "Lifecycle"],
] as const satisfies readonly [EventFilter, string][];

export function EventTimeline({
  events,
}: {
  readonly events: readonly DomainEvent[];
}): ReactNode {
  const [filter, setFilter] = useState<EventFilter>("ALL");
  const visibleEvents = filterRecentEvents(events, filter);
  return (
    <Panel
      className="timeline-panel"
      eyebrow="Bounded incremental delivery"
      title="Recent event timeline"
    >
      <div className="event-filters" aria-label="Event timeline filters">
        {FILTERS.map(([value, label]) => (
          <Button
            aria-pressed={filter === value}
            className={filter === value ? "event-filter--active" : ""}
            key={value}
            onClick={() => {
              setFilter(value);
            }}
            type="button"
          >
            {label}
          </Button>
        ))}
      </div>
      {visibleEvents.length === 0 ? (
        <p className="empty-state">
          {events.length === 0
            ? "No domain events delivered yet."
            : `No ${filter.toLowerCase()} events are present in the recent window.`}
        </p>
      ) : (
        <ol
          aria-label="Scrollable recent simulation events"
          className="event-list"
          data-testid="filtered-event-list"
          tabIndex={0}
        >
          {visibleEvents.map((event) => {
            const description = describeEvent(event);
            return (
              <li key={event.eventId}>
                <span className="event-list__sequence">#{event.sequence}</span>
                <span>
                  <strong>{description.label}</strong>
                  <small>
                    {formatSimulatedTime(event.simulatedAt)}
                    {description.entityId === null
                      ? ""
                      : ` · ${description.entityId}`}
                    {description.detail === null
                      ? ""
                      : ` · ${description.detail}`}
                  </small>
                </span>
              </li>
            );
          })}
        </ol>
      )}
      <p className="projection-disclaimer">
        Showing {visibleEvents.length} of {events.length} events in the bounded
        recent window. Filtering never deletes source events.
      </p>
    </Panel>
  );
}
