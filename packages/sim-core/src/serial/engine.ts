import { digest, RunningDigest } from "../digest.js";
import { InvalidCommandError, InvariantError } from "../errors.js";
import { PriorityQueue } from "../priority-queue.js";
import { describeSample } from "../statistics.js";
import {
  SERIAL_ENGINE_VERSION,
  type SerialEntity,
  type SerialEntityState,
  type SerialEvent,
  type SerialEventType,
  type SerialMetrics,
  type SerialResult,
  type SerialScenario,
  type SerialSnapshot,
  type SerialStageMetrics,
  type SerialStatus,
  type SerialStopReason,
  type SerialWorkload,
  type ServiceTime,
} from "./types.js";
import { parseSerialScenario } from "./validation.js";
import {
  assertSerialWorkload,
  expectedServiceMs,
  generateSerialWorkload,
} from "./workload.js";

type ScheduledType = "SERVICE_END" | "ARRIVAL" | "PATIENCE_END";

interface Scheduled {
  readonly type: ScheduledType;
  readonly at: number;
  readonly sequence: number;
  readonly entity: number;
  readonly stage: number;
  readonly server: number;
}

/** At equal times: free servers first, then arrivals, then abandonments. */
const PRECEDENCE: Readonly<Record<ScheduledType, number>> = {
  SERVICE_END: 0,
  ARRIVAL: 1,
  PATIENCE_END: 2,
};

interface EntityRecord {
  readonly id: string;
  readonly classIndex: number;
  state: SerialEntityState;
  stage: number;
  arrivedAt: number | null;
  finishedAt: number | null;
  readonly queuedAt: number[];
  readonly startedAt: number[];
  readonly servedAt: number[];
}

interface StageRecord {
  /** In joining order, which is also the order of queuedAt. */
  readonly queue: number[];
  readonly servers: (number | null)[];
  busy: number;
  changedAt: number;
  queueArea: number;
  busyArea: number;
  nonEmptyMs: number;
  maximumQueue: number;
  readonly waits: number[];
  readonly waitsByClass: number[][];
  readonly services: number[];
  /** Selection key by class; lower goes first. Null for FIFO. */
  readonly keys: readonly number[] | null;
  readonly maxWaitMs: number;
}

export interface SerialOptions {
  /** Keep events for playback. The event digest is the same either way. */
  readonly recordEvents?: boolean;
  /**
   * Check every entity after every event, not only at the end. The constant-time
   * conservation checks always run.
   */
  readonly fullAudit?: boolean;
}

function get<T>(values: readonly T[], index: number): T {
  const value = values[index];
  if (value === undefined) {
    throw new InvariantError(`Index ${index} is out of range.`);
  }
  return value;
}

export class SerialSimulation {
  public readonly scenario: SerialScenario;
  public readonly workload: SerialWorkload;
  public readonly runId: string;

  private status: SerialStatus = "RUNNING";
  private stopReason: SerialStopReason | null = null;
  private now = 0;
  private processed = 0;
  private scheduleSequence = 0;
  private eventSequence = 0;
  private arrived = 0;
  private completed = 0;
  private abandoned = 0;
  private inSystemArea = 0;
  private readonly scenarioDigest: string;
  private readonly calendar = new PriorityQueue<Scheduled>(
    (left, right) =>
      left.at - right.at ||
      PRECEDENCE[left.type] - PRECEDENCE[right.type] ||
      left.sequence - right.sequence,
  );
  private readonly entities: readonly EntityRecord[];
  private readonly stages: readonly StageRecord[];
  private readonly leadTimes: number[] = [];
  private readonly events: SerialEvent[] = [];
  private readonly eventDigest = new RunningDigest();
  private readonly options: SerialOptions;

  public constructor(
    scenario: SerialScenario,
    workload: SerialWorkload = generateSerialWorkload(scenario),
    options: SerialOptions = {},
  ) {
    this.scenario = parseSerialScenario(scenario);
    assertSerialWorkload(workload, this.scenario);
    this.workload = workload;
    this.options = options;
    this.scenarioDigest = digest(this.scenario);
    this.runId = digest({
      engineVersion: SERIAL_ENGINE_VERSION,
      scenario: this.scenarioDigest,
      workload: workload.digest,
    });
    this.entities = workload.entities.map(({ classIndex }, index) => ({
      id: `${index + 1}`.padStart(5, "0"),
      classIndex,
      state: "SCHEDULED",
      stage: 0,
      arrivedAt: null,
      finishedAt: null,
      queuedAt: [],
      startedAt: [],
      servedAt: [],
    }));
    this.stages = this.scenario.stages.map((stage) => {
      const { discipline } = stage;
      return {
        queue: [],
        servers: Array.from({ length: stage.capacity }, () => null),
        busy: 0,
        changedAt: 0,
        queueArea: 0,
        busyArea: 0,
        nonEmptyMs: 0,
        maximumQueue: 0,
        waits: [],
        waitsByClass: this.scenario.classes.map(() => []),
        services: [],
        keys:
          discipline.type === "FIFO"
            ? null
            : this.scenario.classes.map(({ id, priority }) =>
                discipline.type === "PRIORITY_AGING"
                  ? priority
                  : expectedServiceMs(stage.service[id] as ServiceTime),
              ),
        maxWaitMs: discipline.type === "FIFO" ? 0 : discipline.maxWaitMs,
      };
    });
    this.scheduleArrival(0);
  }

  /** Processes up to `maxEvents` scheduled events and returns how many ran. */
  public advance(maxEvents = Number.POSITIVE_INFINITY): number {
    if (
      maxEvents !== Number.POSITIVE_INFINITY &&
      !(Number.isInteger(maxEvents) && maxEvents >= 1)
    ) {
      throw new RangeError("advance requires a positive whole event count.");
    }
    let count = 0;
    while (this.status === "RUNNING" && count < maxEvents) {
      if (!this.processNext()) {
        break;
      }
      count += 1;
    }
    return count;
  }

  public run(): SerialResult {
    this.advance();
    return this.result();
  }

  public stop(): void {
    if (this.status !== "RUNNING") {
      throw new InvalidCommandError("STOP", this.status);
    }
    this.finish("STOPPED", "MANUAL_STOP");
  }

  /** Recorded events with a sequence above the given one. */
  public eventsAfter(sequence: number, limit?: number): readonly SerialEvent[] {
    return this.events.slice(
      sequence,
      limit === undefined ? undefined : sequence + limit,
    );
  }

  public getEntities(): readonly SerialEntity[] {
    return structuredClone(this.entities);
  }

  public snapshot(): SerialSnapshot {
    return {
      status: this.status,
      at: this.now,
      processedEvents: this.processed,
      latestSequence: this.eventSequence,
      arrived: this.arrived,
      completed: this.completed,
      abandoned: this.abandoned,
      total: this.entities.length,
      stages: this.stages.map(({ queue, servers }) => ({
        queue: [...queue],
        servers: [...servers],
      })),
    };
  }

  public result(): SerialResult {
    return {
      engineVersion: SERIAL_ENGINE_VERSION,
      scenarioDigest: this.scenarioDigest,
      workloadDigest: this.workload.digest,
      runId: this.runId,
      status: this.status,
      stopReason: this.stopReason,
      simulatedMs: this.now,
      processedEvents: this.processed,
      emittedEvents: this.eventSequence,
      eventDigest: this.eventDigest.value(),
      metrics: this.metrics(),
    };
  }

  private processNext(): boolean {
    if (this.completed + this.abandoned === this.entities.length) {
      this.finish("COMPLETED", "COMPLETED");
      return false;
    }
    if (this.processed >= this.scenario.safety.maxEvents) {
      this.finish("STOPPED", "EVENT_LIMIT");
      return false;
    }
    try {
      const next = this.calendar.peek();
      if (next === undefined || next.at < this.now) {
        throw new InvariantError("The event calendar cannot advance the run.");
      }
      if (next.at > this.scenario.safety.maxSimulatedTimeMs) {
        this.moveTo(this.scenario.safety.maxSimulatedTimeMs);
        this.finish("STOPPED", "TIME_LIMIT");
        return false;
      }
      this.calendar.pop();
      this.moveTo(next.at);
      this.processed += 1;
      this.handle(next);
      this.stages.forEach((_, stage) => this.dispatch(stage));
      this.checkConservation();
      if (this.options.fullAudit === true) {
        this.auditEntities();
      }
      if (this.completed + this.abandoned === this.entities.length) {
        this.finish("COMPLETED", "COMPLETED");
      }
      return true;
    } catch (error) {
      this.status = "FAILED";
      this.stopReason = "FAILED";
      throw error;
    }
  }

  private moveTo(at: number): void {
    this.inSystemArea +=
      (this.arrived - this.completed - this.abandoned) * (at - this.now);
    this.now = at;
  }

  private handle(event: Scheduled): void {
    const entity = get(this.entities, event.entity);
    if (event.type === "ARRIVAL") {
      this.arrived += 1;
      entity.arrivedAt = this.now;
      this.join(event.entity, 0);
      const { patienceMs } = get(this.workload.entities, event.entity);
      if (patienceMs !== null) {
        this.schedule("PATIENCE_END", this.now + patienceMs, event.entity);
      }
      this.scheduleArrival(event.entity + 1);
      return;
    }
    if (event.type === "PATIENCE_END") {
      if (entity.state !== "QUEUED" || entity.stage !== 0) {
        return;
      }
      const stage = get(this.stages, 0);
      const position = stage.queue.indexOf(event.entity);
      if (position < 0) {
        throw new InvariantError(`${entity.id} is waiting but not queued.`);
      }
      this.accrue(stage);
      stage.queue.splice(position, 1);
      entity.state = "ABANDONED";
      entity.finishedAt = this.now;
      this.abandoned += 1;
      this.emit(
        "ABANDONED",
        event.entity,
        0,
        null,
        stage.queue.length,
        this.now - get(entity.queuedAt, 0),
      );
      return;
    }

    const stage = get(this.stages, event.stage);
    if (stage.servers[event.server] !== event.entity) {
      throw new InvariantError(`${entity.id} finished on the wrong server.`);
    }
    this.accrue(stage);
    stage.servers[event.server] = null;
    stage.busy -= 1;
    const serviceMs = this.now - get(entity.startedAt, event.stage);
    stage.services.push(serviceMs);
    entity.servedAt.push(this.now);
    this.emit(
      "SERVED",
      event.entity,
      event.stage,
      event.server,
      null,
      serviceMs,
    );
    if (event.stage + 1 < this.stages.length) {
      this.join(event.entity, event.stage + 1);
      return;
    }
    entity.state = "COMPLETED";
    entity.finishedAt = this.now;
    this.completed += 1;
    const leadMs = this.now - (entity.arrivedAt ?? this.now);
    this.leadTimes.push(leadMs);
    this.emit("COMPLETED", event.entity, null, null, null, leadMs);
  }

  private join(index: number, stageIndex: number): void {
    const entity = get(this.entities, index);
    const stage = get(this.stages, stageIndex);
    this.accrue(stage);
    entity.state = "QUEUED";
    entity.stage = stageIndex;
    entity.queuedAt.push(this.now);
    stage.queue.push(index);
    stage.maximumQueue = Math.max(stage.maximumQueue, stage.queue.length);
    this.emit("QUEUED", index, stageIndex, null, stage.queue.length, null);
  }

  private dispatch(stageIndex: number): void {
    const stage = get(this.stages, stageIndex);
    while (stage.queue.length > 0 && stage.busy < stage.servers.length) {
      const server = stage.servers.indexOf(null);
      const index = get(stage.queue, this.select(stage, stageIndex));
      const entity = get(this.entities, index);
      this.accrue(stage);
      stage.queue.splice(stage.queue.indexOf(index), 1);
      stage.servers[server] = index;
      stage.busy += 1;
      entity.state = "IN_SERVICE";
      entity.startedAt.push(this.now);
      const waitedMs = this.now - get(entity.queuedAt, stageIndex);
      stage.waits.push(waitedMs);
      get(stage.waitsByClass, entity.classIndex).push(waitedMs);
      this.emit(
        "STARTED",
        index,
        stageIndex,
        server,
        stage.queue.length,
        waitedMs,
      );
      const { serviceMs } = get(this.workload.entities, index);
      this.schedule(
        "SERVICE_END",
        this.now + get(serviceMs, stageIndex),
        index,
        stageIndex,
        server,
      );
    }
  }

  /** Queue position to serve next. The queue is always in joining order. */
  private select(stage: StageRecord, stageIndex: number): number {
    if (stage.keys === null) {
      return 0;
    }
    const oldest = get(this.entities, get(stage.queue, 0));
    if (this.now - get(oldest.queuedAt, stageIndex) >= stage.maxWaitMs) {
      return 0;
    }
    let best = 0;
    let bestKey = Number.POSITIVE_INFINITY;
    stage.queue.forEach((index, position) => {
      const key = get(
        stage.keys as readonly number[],
        get(this.entities, index).classIndex,
      );
      if (key < bestKey) {
        best = position;
        bestKey = key;
      }
    });
    return best;
  }

  /** Adds the time since the last change to the stage's running totals. */
  private accrue(stage: StageRecord): void {
    const elapsed = this.now - stage.changedAt;
    stage.queueArea += stage.queue.length * elapsed;
    stage.busyArea += stage.busy * elapsed;
    if (stage.queue.length > 0) {
      stage.nonEmptyMs += elapsed;
    }
    stage.changedAt = this.now;
  }

  private scheduleArrival(index: number): void {
    const entity = this.workload.entities[index];
    if (entity !== undefined) {
      this.schedule("ARRIVAL", entity.arrivalAt, index);
    }
  }

  private schedule(
    type: ScheduledType,
    at: number,
    entity: number,
    stage = 0,
    server = 0,
  ): void {
    this.scheduleSequence += 1;
    this.calendar.push({
      type,
      at,
      sequence: this.scheduleSequence,
      entity,
      stage,
      server,
    });
  }

  private emit(
    type: SerialEventType,
    entity: number | null,
    stage: number | null,
    server: number | null,
    queueLength: number | null,
    durationMs: number | null,
  ): void {
    this.eventSequence += 1;
    this.eventDigest.update(
      `${this.now}|${type}|${entity}|${stage}|${server}|${queueLength}|${durationMs}\n`,
    );
    if (this.options.recordEvents === true) {
      this.events.push({
        sequence: this.eventSequence,
        at: this.now,
        type,
        entity,
        stage,
        server,
        queueLength,
        durationMs,
      });
    }
  }

  private finish(status: SerialStatus, reason: SerialStopReason): void {
    this.stages.forEach((stage) => this.accrue(stage));
    this.status = status;
    this.stopReason = reason;
    this.emit(
      status === "COMPLETED" ? "RUN_COMPLETED" : "RUN_STOPPED",
      null,
      null,
      null,
      null,
      null,
    );
    this.auditEntities();
  }

  /** Every arrived entity is in exactly one place. */
  private checkConservation(): void {
    let inside = 0;
    for (const { queue, servers, busy } of this.stages) {
      if (
        busy > servers.length ||
        (queue.length > 0 && busy < servers.length)
      ) {
        throw new InvariantError(
          "A stage left work waiting beside an idle server.",
        );
      }
      inside += queue.length + busy;
    }
    if (inside + this.completed + this.abandoned !== this.arrived) {
      throw new InvariantError("Entities were lost or duplicated.");
    }
  }

  /** Compares the state of every entity with the queues and servers. */
  private auditEntities(): void {
    const places = new Map<number, string>();
    const place = (index: number, description: string): void => {
      if (places.has(index)) {
        throw new InvariantError(`Entity ${index} is in two places.`);
      }
      places.set(index, description);
    };
    let queuedSince = 0;
    this.stages.forEach(({ queue, servers, busy }, stage) => {
      queuedSince = 0;
      for (const index of queue) {
        const at = get(get(this.entities, index).queuedAt, stage);
        if (at < queuedSince) {
          throw new InvariantError("A queue is out of joining order.");
        }
        queuedSince = at;
        place(index, `QUEUED:${stage}`);
      }
      const occupied = servers.filter((index) => index !== null);
      occupied.forEach((index) => place(index, `IN_SERVICE:${stage}`));
      if (occupied.length !== busy) {
        throw new InvariantError("The busy count does not match the servers.");
      }
    });
    this.entities.forEach((entity, index) => {
      const active = entity.state === "QUEUED" || entity.state === "IN_SERVICE";
      const expected = active ? `${entity.state}:${entity.stage}` : undefined;
      if (places.get(index) !== expected) {
        throw new InvariantError(`${entity.id} has an inconsistent location.`);
      }
    });
  }

  private metrics(): SerialMetrics {
    const elapsed = this.now;
    const ratio = (value: number, by: number): number =>
      by > 0 ? value / by : 0;
    let bottleneck: { id: string; area: number } | null = null;
    const stages = this.stages.map((stage, index): SerialStageMetrics => {
      const { id, capacity } = get(this.scenario.stages, index);
      // Time since the last change; zero once the run has finished.
      const open = elapsed - stage.changedAt;
      const queueArea = stage.queueArea + stage.queue.length * open;
      if (queueArea > (bottleneck?.area ?? 0)) {
        bottleneck = { id, area: queueArea };
      }
      const waiting = this.scenario.classes.map(
        (_, classIndex) =>
          stage.queue.filter(
            (entity) => get(this.entities, entity).classIndex === classIndex,
          ).length,
      );
      return {
        stageId: id,
        served: stage.services.length,
        utilisation: ratio(
          stage.busyArea + stage.busy * open,
          capacity * elapsed,
        ),
        averageQueue: ratio(queueArea, elapsed),
        maximumQueue: stage.maximumQueue,
        nonEmptyRatio: ratio(
          stage.nonEmptyMs + (stage.queue.length > 0 ? open : 0),
          elapsed,
        ),
        wait: describeSample(stage.waits, stage.queue.length),
        waitByClass: Object.fromEntries(
          this.scenario.classes.map((entry, classIndex) => [
            entry.id,
            describeSample(
              get(stage.waitsByClass, classIndex),
              get(waiting, classIndex),
            ),
          ]),
        ),
        service: describeSample(stage.services, stage.busy),
      };
    });
    const inSystem = this.arrived - this.completed - this.abandoned;
    return {
      arrived: this.arrived,
      completed: this.completed,
      abandoned: this.abandoned,
      inSystem,
      abandonmentRate: ratio(this.abandoned, this.arrived),
      throughputPerHour: ratio(this.completed * 3_600_000, elapsed),
      averageInSystem: ratio(this.inSystemArea, elapsed),
      leadTime: describeSample(this.leadTimes, inSystem),
      stages,
      bottleneckStageId:
        (bottleneck as { id: string; area: number } | null)?.id ?? null,
    };
  }
}
