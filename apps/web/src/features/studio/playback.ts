import type { SerialEvent } from "@queueforge/sim-core";

import type { RunOutput } from "./protocol";

export interface Service {
  readonly entity: number;
  readonly startedAt: number;
  /** Null when the run stopped before the work was done. */
  readonly endsAt: number | null;
}

export interface StageFrame {
  readonly queue: readonly number[];
  readonly servers: readonly (Service | null)[];
}

/** State of the line after a number of events. */
export interface Frame {
  readonly index: number;
  readonly at: number;
  readonly arrived: number;
  readonly completed: number;
  readonly abandoned: number;
  readonly stages: readonly StageFrame[];
}

interface MutableFrame {
  index: number;
  arrived: number;
  completed: number;
  abandoned: number;
  stages: { queue: number[]; servers: (Service | null)[] }[];
}

const CHECKPOINT_EVERY = 1_000;

const copy = (frame: MutableFrame): MutableFrame => ({
  ...frame,
  stages: frame.stages.map(({ queue, servers }) => ({
    queue: [...queue],
    servers: [...servers],
  })),
});

/**
 * Rebuilds the state at any moment from the recorded events. The engine has
 * already finished, so moving through time never changes a result.
 */
export class Playback {
  public readonly events: readonly SerialEvent[];
  public readonly durationMs: number;
  private readonly endsAt = new Map<string, number>();
  private readonly checkpoints: MutableFrame[] = [];
  private cursor: MutableFrame;

  public constructor({ scenario, result, recording }: RunOutput) {
    if (recording === null) {
      throw new Error("This run was not recorded.");
    }
    this.events = recording.events;
    this.durationMs = result.simulatedMs;
    for (const { type, entity, stage, at } of this.events) {
      if (type === "SERVED") {
        this.endsAt.set(`${entity}:${stage}`, at);
      }
    }
    this.cursor = {
      index: 0,
      arrived: 0,
      completed: 0,
      abandoned: 0,
      stages: scenario.stages.map(({ capacity }) => ({
        queue: [],
        servers: Array.from({ length: capacity }, () => null),
      })),
    };
    this.checkpoints.push(copy(this.cursor));
  }

  /** Number of events that have happened at the given time. */
  public indexAt(at: number): number {
    let low = 0;
    let high = this.events.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if ((this.events[middle] as SerialEvent).at <= at) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    return low;
  }

  public frame(requested: number): Frame {
    const index = Math.min(Math.max(0, requested), this.events.length);
    if (index < this.cursor.index) {
      this.cursor = copy(
        this.checkpoints[Math.floor(index / CHECKPOINT_EVERY)] as MutableFrame,
      );
    }
    while (this.cursor.index < index) {
      this.apply(this.events[this.cursor.index] as SerialEvent);
      this.cursor.index += 1;
      if (
        this.cursor.index % CHECKPOINT_EVERY === 0 &&
        this.checkpoints.length === this.cursor.index / CHECKPOINT_EVERY
      ) {
        this.checkpoints.push(copy(this.cursor));
      }
    }
    return { ...copy(this.cursor), at: this.events[index - 1]?.at ?? 0 };
  }

  /** Everything that happened to one entity. */
  public journey(entity: number): readonly SerialEvent[] {
    return this.events.filter((event) => event.entity === entity);
  }

  /** Longest queue in each of `buckets` equal parts of the run. */
  public queueTrace(stage: number, buckets: number): readonly number[] {
    const trace = new Array<number>(buckets).fill(0);
    const bucketOf = (at: number): number =>
      Math.min(
        buckets - 1,
        Math.floor((at / Math.max(1, this.durationMs)) * buckets),
      );
    let bucket = 0;
    let length = 0;
    const moveTo = (next: number): void => {
      while (bucket < next) {
        bucket += 1;
        trace[bucket] = length;
      }
    };
    for (const event of this.events) {
      if (event.stage === stage && event.queueLength !== null) {
        moveTo(bucketOf(event.at));
        length = event.queueLength;
        trace[bucket] = Math.max(trace[bucket] as number, length);
      }
    }
    moveTo(buckets - 1);
    return trace;
  }

  /** First moment at which the queue of a stage is longest. */
  public peakAt(stage: number): number {
    let longest = 0;
    let at = 0;
    for (const event of this.events) {
      if (event.stage === stage && (event.queueLength ?? 0) > longest) {
        longest = event.queueLength ?? 0;
        at = event.at;
      }
    }
    return at;
  }

  private apply({ type, entity, stage, server, at }: SerialEvent): void {
    const { cursor } = this;
    if (entity === null) {
      return;
    }
    if (type === "COMPLETED") {
      cursor.completed += 1;
      return;
    }
    const place = cursor.stages[stage ?? 0];
    if (place === undefined) {
      return;
    }
    if (type === "QUEUED") {
      place.queue.push(entity);
      cursor.arrived += stage === 0 ? 1 : 0;
    } else if (type === "SERVED") {
      place.servers[server ?? 0] = null;
    } else {
      place.queue.splice(place.queue.indexOf(entity), 1);
      if (type === "STARTED") {
        place.servers[server ?? 0] = {
          entity,
          startedAt: at,
          endsAt: this.endsAt.get(`${entity}:${stage}`) ?? null,
        };
      } else {
        cursor.abandoned += 1;
      }
    }
  }
}
