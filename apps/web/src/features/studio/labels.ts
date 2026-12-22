import type {
  QueueDiscipline,
  SerialScenario,
  SerialStopReason,
} from "@queueforge/sim-core";

import { formatDuration } from "@/lib/format";

export const DISCIPLINE_NAMES: Readonly<
  Record<QueueDiscipline["type"], string>
> = {
  FIFO: "First come, first served",
  SEPT_AGING: "Shortest work first",
  PRIORITY_AGING: "Highest priority first",
};

export function describeDiscipline(discipline: QueueDiscipline): string {
  const name = DISCIPLINE_NAMES[discipline.type];
  return discipline.type === "FIFO"
    ? name
    : `${name}, at most ${formatDuration(discipline.maxWaitMs)} wait`;
}

export const STOP_REASONS: Readonly<Record<SerialStopReason, string>> = {
  COMPLETED: "Everything was finished",
  MANUAL_STOP: "Stopped by hand",
  EVENT_LIMIT: "Stopped at the event limit",
  TIME_LIMIT: "Stopped at the time limit",
  FAILED: "Failed",
};

export function describeScenario(scenario: SerialScenario): string {
  const rate = scenario.arrival.ratePerHour.toLocaleString("en-US");
  return `${rate} ${scenario.entities} per hour for ${formatDuration(scenario.arrival.horizonMs)}, ${scenario.stages
    .map(({ name, capacity }) => `${capacity} at ${name.toLowerCase()}`)
    .join(", ")}`;
}
