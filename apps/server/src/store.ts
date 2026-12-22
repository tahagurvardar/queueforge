import { randomBytes } from "node:crypto";

import type {
  ExperimentSummaryView,
  ExperimentView,
  JobEventView,
  JobState,
  JobView,
  Page,
  ScenarioView,
  ServiceMetrics,
} from "@queueforge/api-client";
import {
  digest,
  type ExperimentReport,
  type ExperimentSpec,
  type ReplicationResult,
  type SerialScenario,
} from "@queueforge/sim-core";
import type Database from "better-sqlite3";

export type StoreErrorCode =
  | "NOT_FOUND"
  | "REVISION_CONFLICT"
  | "IDEMPOTENCY_CONFLICT"
  | "JOB_ACTIVE"
  | "TOO_MANY_JOBS"
  | "STORAGE_LIMIT"
  | "NONDETERMINISTIC_RESULT";

export class StoreError extends Error {
  public constructor(
    public readonly code: StoreErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "StoreError";
  }
}

export interface PageRequest {
  readonly limit: number;
  readonly before: string | null;
}

export interface StorageLimits {
  readonly maxExperiments: number;
  readonly maxJobs: number;
}

export interface SubmitLimits {
  readonly maxAttempts: number;
  readonly maxActiveJobs: number;
  readonly maxJobs: number;
}

/** A claimed job. The fence identifies this claim and no later one. */
export interface Claim {
  readonly jobId: string;
  readonly fence: number;
  readonly spec: ExperimentSpec;
  /** Replications that earlier attempts already stored. */
  readonly done: readonly number[];
}

/**
 * LOST means that another claim, or a terminal state, has replaced this one.
 * The worker must drop its work and write nothing more.
 */
export type ClaimStatus = "HELD" | "CANCEL_REQUESTED" | "LOST";

export interface RetryPolicy {
  readonly backoffMs: number;
  readonly maxBackoffMs: number;
}

/**
 * Storage for the API and the worker. It is asynchronous so that a database
 * server can replace SQLite without changing any caller.
 */
export interface Store {
  createScenario(
    scenario: SerialScenario,
    limit: number,
  ): Promise<ScenarioView>;
  getScenario(id: string): Promise<ScenarioView>;
  listScenarios(page: PageRequest): Promise<Page<ScenarioView>>;
  updateScenario(
    id: string,
    revision: number,
    scenario: SerialScenario,
  ): Promise<ScenarioView>;
  deleteScenario(id: string): Promise<void>;

  /** Returns the stored experiment when an identical one exists. */
  createExperiment(
    spec: ExperimentSpec,
    limit: number,
  ): Promise<{
    readonly experiment: ExperimentView;
    readonly created: boolean;
  }>;
  importExperiment(
    spec: ExperimentSpec,
    result: {
      readonly replications: readonly ReplicationResult[];
      readonly report: ExperimentReport;
    } | null,
    limits: StorageLimits,
  ): Promise<{
    readonly experiment: ExperimentView;
    readonly created: boolean;
  }>;
  getExperiment(id: string): Promise<ExperimentView>;
  listExperiments(page: PageRequest): Promise<Page<ExperimentSummaryView>>;
  deleteExperiment(id: string): Promise<void>;

  submitJob(
    experimentId: string,
    idempotencyKey: string,
    options: SubmitLimits,
  ): Promise<{ readonly job: JobView; readonly created: boolean }>;
  getJob(id: string): Promise<JobView>;
  listJobs(page: PageRequest): Promise<Page<JobView>>;
  listJobEvents(id: string): Promise<readonly JobEventView[]>;
  /** The latest job of the experiment that has a result. */
  findFinishedJob(experimentId: string): Promise<string | null>;
  getReport(jobId: string): Promise<ExperimentReport | null>;
  getReplications(jobId: string): Promise<readonly ReplicationResult[]>;
  /** Terminal jobs stay as they are. */
  requestCancel(id: string): Promise<JobView>;

  /** Puts jobs with an expired lease back in the queue, or ends them. */
  recoverExpired(policy: RetryPolicy): Promise<number>;
  claimNext(workerId: string, leaseMs: number): Promise<Claim | null>;
  heartbeat(
    jobId: string,
    fence: number,
    leaseMs: number,
  ): Promise<ClaimStatus>;
  saveReplication(
    jobId: string,
    fence: number,
    result: ReplicationResult,
    leaseMs: number,
  ): Promise<ClaimStatus>;
  completeJob(
    jobId: string,
    fence: number,
    report: ExperimentReport,
  ): Promise<ClaimStatus>;
  failJob(
    jobId: string,
    fence: number,
    error: { readonly code: string; readonly message: string },
    retry: RetryPolicy | null,
  ): Promise<ClaimStatus>;
  acknowledgeCancel(jobId: string, fence: number): Promise<ClaimStatus>;
  /** Gives a job back at shutdown without using up an attempt. */
  releaseJob(jobId: string, fence: number): Promise<ClaimStatus>;

  reportWorker(workerId: string): Promise<void>;
  removeWorker(workerId: string): Promise<void>;
  countWorkers(seenWithinMs: number): Promise<number>;
  metrics(workerSeenWithinMs: number): Promise<ServiceMetrics>;
  schemaVersion(): Promise<number>;
  close(): void;
}

interface JobRow {
  readonly id: string;
  readonly experiment_id: string;
  readonly origin: JobView["origin"];
  readonly state: JobState;
  readonly attempts: number;
  readonly max_attempts: number;
  readonly fence: number;
  readonly cancel_requested: number;
  readonly completed: number;
  readonly total: number;
  readonly error_code: string | null;
  readonly error_message: string | null;
  readonly created_at: number;
  readonly started_at: number | null;
  readonly finished_at: number | null;
}

interface ScenarioRow {
  readonly id: string;
  readonly revision: number;
  readonly scenario: string;
  readonly digest: string;
  readonly created_at: number;
  readonly updated_at: number;
}

interface ExperimentRow {
  readonly id: string;
  readonly name: string;
  readonly replications: number;
  readonly variants: number;
  readonly spec: string;
  readonly digest: string;
  readonly created_at: number;
}

const iso = (at: number): string => new Date(at).toISOString();

function median(values: readonly number[]): number | null {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.floor((sorted.length - 1) / 2)] ?? null;
}

function jobView(row: JobRow): JobView {
  return {
    id: row.id,
    experimentId: row.experiment_id,
    state: row.state,
    origin: row.origin,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    completed: row.completed,
    total: row.total,
    cancelRequested: row.cancel_requested === 1,
    error:
      row.error_code === null
        ? null
        : { code: row.error_code, message: row.error_message ?? "" },
    createdAt: iso(row.created_at),
    startedAt: row.started_at === null ? null : iso(row.started_at),
    finishedAt: row.finished_at === null ? null : iso(row.finished_at),
  };
}

function scenarioView(row: ScenarioRow): ScenarioView {
  return {
    id: row.id,
    revision: row.revision,
    scenario: JSON.parse(row.scenario) as SerialScenario,
    digest: row.digest,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

export class SqliteStore implements Store {
  private lastIdTime = 0;
  private readonly statements = new Map<string, Database.Statement>();

  public constructor(
    private readonly database: Database.Database,
    private readonly now: () => number = Date.now,
  ) {}

  public async createScenario(
    scenario: SerialScenario,
    limit: number,
  ): Promise<ScenarioView> {
    return this.write(() => {
      this.requireRoom("scenarios", limit);
      const id = this.newId("scn");
      const at = this.now();
      this.run(
        `INSERT INTO scenarios (id, revision, scenario, digest, created_at, updated_at)
         VALUES (?, 1, ?, ?, ?, ?)`,
        id,
        JSON.stringify(scenario),
        digest(scenario),
        at,
        at,
      );
      return this.scenario(id);
    });
  }

  public async getScenario(id: string): Promise<ScenarioView> {
    return this.scenario(id);
  }

  public async listScenarios(page: PageRequest): Promise<Page<ScenarioView>> {
    return this.page<ScenarioRow, ScenarioView>(
      "scenarios",
      page,
      scenarioView,
    );
  }

  public async updateScenario(
    id: string,
    revision: number,
    scenario: SerialScenario,
  ): Promise<ScenarioView> {
    return this.write(() => {
      const current = this.scenario(id);
      if (current.revision !== revision) {
        throw new StoreError(
          "REVISION_CONFLICT",
          `The scenario is at revision ${current.revision}, not ${revision}.`,
        );
      }
      this.run(
        `UPDATE scenarios SET revision = revision + 1, scenario = ?, digest = ?, updated_at = ?
         WHERE id = ?`,
        JSON.stringify(scenario),
        digest(scenario),
        this.now(),
        id,
      );
      return this.scenario(id);
    });
  }

  public async deleteScenario(id: string): Promise<void> {
    if (this.run("DELETE FROM scenarios WHERE id = ?", id) === 0) {
      throw new StoreError("NOT_FOUND", "The scenario does not exist.");
    }
  }

  public async createExperiment(
    spec: ExperimentSpec,
    limit: number,
  ): Promise<{ experiment: ExperimentView; created: boolean }> {
    return this.write(() => this.insertExperiment(spec, limit));
  }

  public async importExperiment(
    spec: ExperimentSpec,
    result: {
      readonly replications: readonly ReplicationResult[];
      readonly report: ExperimentReport;
    } | null,
    { maxExperiments, maxJobs }: StorageLimits,
  ): Promise<{ experiment: ExperimentView; created: boolean }> {
    return this.write(() => {
      const { experiment, created } = this.insertExperiment(
        spec,
        maxExperiments,
      );
      const key = `import:${digest([experiment.id, result])}`;
      if (
        result === null ||
        this.get("SELECT 1 FROM jobs WHERE idempotency_key = ?", key) !==
          undefined
      ) {
        return { experiment, created };
      }
      this.requireRoom("jobs", maxJobs);
      const id = this.newId("job");
      const at = this.now();
      const total = result.replications.length;
      this.run(
        `INSERT INTO jobs (id, experiment_id, idempotency_key, origin, state, max_attempts,
           run_after, completed, total, created_at, finished_at)
         VALUES (?, ?, ?, 'IMPORTED', 'SUCCEEDED', 1, ?, ?, ?, ?, ?)`,
        id,
        experiment.id,
        key,
        at,
        total,
        total,
        at,
        at,
      );
      for (const replication of result.replications) {
        this.insertReplication(id, replication);
      }
      this.run(
        "INSERT INTO reports (job_id, report) VALUES (?, ?)",
        id,
        JSON.stringify(result.report),
      );
      this.record(id, "IMPORTED");
      return { experiment: this.experiment(experiment.id), created: true };
    });
  }

  public async getExperiment(id: string): Promise<ExperimentView> {
    return this.experiment(id);
  }

  public async listExperiments(
    page: PageRequest,
  ): Promise<Page<ExperimentSummaryView>> {
    return this.page<ExperimentRow, ExperimentSummaryView>(
      "experiments",
      page,
      (row) => this.experimentSummary(row),
    );
  }

  public async deleteExperiment(id: string): Promise<void> {
    this.write(() => {
      const active = this.get(
        "SELECT 1 FROM jobs WHERE experiment_id = ? AND state IN ('QUEUED', 'RUNNING')",
        id,
      );
      if (active !== undefined) {
        throw new StoreError(
          "JOB_ACTIVE",
          "Cancel the active job before deleting the experiment.",
        );
      }
      if (this.run("DELETE FROM experiments WHERE id = ?", id) === 0) {
        throw new StoreError("NOT_FOUND", "The experiment does not exist.");
      }
    });
  }

  public async submitJob(
    experimentId: string,
    idempotencyKey: string,
    options: SubmitLimits,
  ): Promise<{ job: JobView; created: boolean }> {
    return this.write(() => {
      const existing = this.get<JobRow>(
        "SELECT * FROM jobs WHERE idempotency_key = ?",
        idempotencyKey,
      );
      if (existing !== undefined) {
        if (existing.experiment_id !== experimentId) {
          throw new StoreError(
            "IDEMPOTENCY_CONFLICT",
            "This idempotency key was already used for another experiment.",
          );
        }
        return { job: jobView(existing), created: false };
      }
      const experiment = this.experiment(experimentId);
      const { active } = this.get<{ active: number }>(
        "SELECT count(*) AS active FROM jobs WHERE state IN ('QUEUED', 'RUNNING')",
      ) ?? { active: 0 };
      if (active >= options.maxActiveJobs) {
        throw new StoreError(
          "TOO_MANY_JOBS",
          `At most ${options.maxActiveJobs} jobs can be active. Wait for one to finish or cancel one.`,
        );
      }
      this.requireRoom("jobs", options.maxJobs);
      const id = this.newId("job");
      const at = this.now();
      this.run(
        `INSERT INTO jobs (id, experiment_id, idempotency_key, origin, state, max_attempts,
           run_after, total, created_at)
         VALUES (?, ?, ?, 'COMPUTED', 'QUEUED', ?, ?, ?, ?)`,
        id,
        experimentId,
        idempotencyKey,
        options.maxAttempts,
        at,
        experiment.replications,
        at,
      );
      this.record(id, "QUEUED");
      return { job: jobView(this.job(id)), created: true };
    });
  }

  public async getJob(id: string): Promise<JobView> {
    return jobView(this.job(id));
  }

  public async listJobs(page: PageRequest): Promise<Page<JobView>> {
    return this.page<JobRow, JobView>("jobs", page, jobView);
  }

  public async listJobEvents(id: string): Promise<readonly JobEventView[]> {
    this.job(id);
    return this.all<{ at: number; type: string; detail: string }>(
      "SELECT at, type, detail FROM job_events WHERE job_id = ? ORDER BY id",
      id,
    ).map(({ at, type, detail }) => ({
      at: iso(at),
      type,
      detail: JSON.parse(detail) as Record<string, unknown>,
    }));
  }

  public async findFinishedJob(experimentId: string): Promise<string | null> {
    return (
      this.get<{ id: string }>(
        "SELECT id FROM jobs WHERE experiment_id = ? AND state = 'SUCCEEDED' ORDER BY id DESC LIMIT 1",
        experimentId,
      )?.id ?? null
    );
  }

  public async getReport(jobId: string): Promise<ExperimentReport | null> {
    this.job(jobId);
    const row = this.get<{ report: string }>(
      "SELECT report FROM reports WHERE job_id = ?",
      jobId,
    );
    return row === undefined
      ? null
      : (JSON.parse(row.report) as ExperimentReport);
  }

  public async getReplications(
    jobId: string,
  ): Promise<readonly ReplicationResult[]> {
    return this.all<{ result: string }>(
      "SELECT result FROM replications WHERE job_id = ? ORDER BY position",
      jobId,
    ).map(({ result }) => JSON.parse(result) as ReplicationResult);
  }

  public async requestCancel(id: string): Promise<JobView> {
    return this.write(() => {
      const job = this.job(id);
      if (job.state === "QUEUED") {
        this.finish(id, "CANCELLED");
      } else if (job.state === "RUNNING" && job.cancel_requested === 0) {
        this.run("UPDATE jobs SET cancel_requested = 1 WHERE id = ?", id);
        this.record(id, "CANCEL_REQUESTED");
      }
      return jobView(this.job(id));
    });
  }

  public async recoverExpired(policy: RetryPolicy): Promise<number> {
    const expired = `SELECT * FROM jobs WHERE state = 'RUNNING' AND lease_expires_at <= ?`;
    // Most polls find nothing, so look before taking the write lock.
    if (this.get(expired, this.now()) === undefined) {
      return 0;
    }
    return this.write(() => {
      const jobs = this.all<JobRow>(expired, this.now());
      for (const job of jobs) {
        this.record(job.id, "LEASE_EXPIRED", { attempt: job.attempts });
        this.retryOrEnd(
          job,
          { code: "LEASE_EXPIRED", message: "The worker stopped responding." },
          policy,
        );
      }
      return jobs.length;
    });
  }

  public async claimNext(
    workerId: string,
    leaseMs: number,
  ): Promise<Claim | null> {
    const next = `SELECT * FROM jobs WHERE state = 'QUEUED' AND run_after <= ?
      ORDER BY run_after, id LIMIT 1`;
    if (this.get(next, this.now()) === undefined) {
      return null;
    }
    return this.write(() => {
      const job = this.get<JobRow>(next, this.now());
      if (job === undefined) {
        return null;
      }
      const at = this.now();
      const fence = job.fence + 1;
      this.run(
        `UPDATE jobs SET state = 'RUNNING', attempts = attempts + 1, fence = ?, lease_owner = ?,
           lease_expires_at = ?, started_at = coalesce(started_at, ?),
           error_code = NULL, error_message = NULL
         WHERE id = ?`,
        fence,
        workerId,
        at + leaseMs,
        at,
        job.id,
      );
      const done = this.all<{ position: number }>(
        "SELECT position FROM replications WHERE job_id = ? ORDER BY position",
        job.id,
      ).map(({ position }) => position);
      this.record(job.id, "STARTED", {
        attempt: job.attempts + 1,
        resumedFrom: done.length,
      });
      return {
        jobId: job.id,
        fence,
        spec: this.experiment(job.experiment_id).spec,
        done,
      };
    });
  }

  public async heartbeat(
    jobId: string,
    fence: number,
    leaseMs: number,
  ): Promise<ClaimStatus> {
    return this.write(() =>
      this.withClaim(jobId, fence, () => this.extendLease(jobId, leaseMs)),
    );
  }

  public async saveReplication(
    jobId: string,
    fence: number,
    result: ReplicationResult,
    leaseMs: number,
  ): Promise<ClaimStatus> {
    return this.write(() =>
      this.withClaim(jobId, fence, () => {
        this.insertReplication(jobId, result);
        this.run(
          `UPDATE jobs SET completed =
             (SELECT count(*) FROM replications WHERE job_id = jobs.id) WHERE id = ?`,
          jobId,
        );
        this.extendLease(jobId, leaseMs);
      }),
    );
  }

  public async completeJob(
    jobId: string,
    fence: number,
    report: ExperimentReport,
  ): Promise<ClaimStatus> {
    return this.write(() => {
      const status = this.withClaim(jobId, fence, (job) => {
        if (job.cancel_requested === 1) {
          // The user was told that the job is being cancelled. Keep to it.
          this.finish(jobId, "CANCELLED");
          return;
        }
        if (job.completed !== job.total) {
          throw new Error("A job cannot succeed with missing replications.");
        }
        this.run(
          "INSERT INTO reports (job_id, report) VALUES (?, ?)",
          jobId,
          JSON.stringify(report),
        );
        this.finish(jobId, "SUCCEEDED");
      });
      return status;
    });
  }

  public async failJob(
    jobId: string,
    fence: number,
    error: { readonly code: string; readonly message: string },
    retry: RetryPolicy | null,
  ): Promise<ClaimStatus> {
    return this.write(() =>
      this.withClaim(jobId, fence, (job) => {
        this.record(jobId, "ATTEMPT_FAILED", {
          attempt: job.attempts,
          code: error.code,
        });
        this.retryOrEnd(job, error, retry);
      }),
    );
  }

  public async acknowledgeCancel(
    jobId: string,
    fence: number,
  ): Promise<ClaimStatus> {
    return this.write(() =>
      this.withClaim(jobId, fence, () => this.finish(jobId, "CANCELLED")),
    );
  }

  public async releaseJob(jobId: string, fence: number): Promise<ClaimStatus> {
    return this.write(() =>
      this.withClaim(jobId, fence, (job) => {
        if (job.cancel_requested === 1) {
          this.finish(jobId, "CANCELLED");
          return;
        }
        this.requeue(jobId, this.now());
        this.run("UPDATE jobs SET attempts = attempts - 1 WHERE id = ?", jobId);
        this.record(jobId, "RELEASED");
      }),
    );
  }

  public async reportWorker(workerId: string): Promise<void> {
    this.write(() => {
      const at = this.now();
      this.run(
        `INSERT INTO workers (id, seen_at) VALUES (?, ?)
         ON CONFLICT (id) DO UPDATE SET seen_at = excluded.seen_at`,
        workerId,
        at,
      );
      this.run("DELETE FROM workers WHERE seen_at < ?", at - 86_400_000);
    });
  }

  public async removeWorker(workerId: string): Promise<void> {
    this.run("DELETE FROM workers WHERE id = ?", workerId);
  }

  public async countWorkers(seenWithinMs: number): Promise<number> {
    return (
      this.get<{ live: number }>(
        "SELECT count(*) AS live FROM workers WHERE seen_at > ?",
        this.now() - seenWithinMs,
      )?.live ?? 0
    );
  }

  public async metrics(workerSeenWithinMs: number): Promise<ServiceMetrics> {
    const jobs = {
      QUEUED: 0,
      RUNNING: 0,
      SUCCEEDED: 0,
      FAILED: 0,
      CANCELLED: 0,
      DEAD: 0,
    };
    for (const { state, count } of this.all<{ state: JobState; count: number }>(
      "SELECT state, count(*) AS count FROM jobs GROUP BY state",
    )) {
      jobs[state] = count;
    }
    const now = this.now();
    const { ready } = this.get<{ ready: number | null }>(
      "SELECT min(run_after) AS ready FROM jobs WHERE state = 'QUEUED' AND run_after <= ?",
      now,
    ) ?? { ready: null };
    const events = (type: string): number =>
      this.get<{ count: number }>(
        "SELECT count(*) AS count FROM job_events WHERE type = ?",
        type,
      )?.count ?? 0;
    const recent = this.all<JobRow>(
      `SELECT * FROM jobs WHERE state = 'SUCCEEDED' AND origin = 'COMPUTED'
       ORDER BY id DESC LIMIT 100`,
    );
    const durations = (
      from: "created_at" | "started_at",
      to: "started_at" | "finished_at",
    ): number | null =>
      median(recent.map((job) => (job[to] ?? 0) - (job[from] ?? 0)));
    return {
      jobs,
      oldestWaitingMs: ready === null ? null : now - ready,
      liveWorkers: await this.countWorkers(workerSeenWithinMs),
      failedAttempts: events("ATTEMPT_FAILED"),
      lostAttempts: events("LEASE_EXPIRED"),
      recent: {
        jobs: recent.length,
        medianQueuedMs: durations("created_at", "started_at"),
        medianRunMs: durations("started_at", "finished_at"),
      },
    };
  }

  public async schemaVersion(): Promise<number> {
    return this.database.pragma("user_version", { simple: true }) as number;
  }

  public close(): void {
    this.database.close();
  }

  // --- job transitions; always called inside a write transaction -----------

  /** Runs the change only while the fence still belongs to the running claim. */
  private withClaim(
    jobId: string,
    fence: number,
    change: (job: JobRow) => void,
  ): ClaimStatus {
    const job = this.get<JobRow>(
      "SELECT * FROM jobs WHERE id = ? AND fence = ? AND state = 'RUNNING'",
      jobId,
      fence,
    );
    if (job === undefined) {
      return "LOST";
    }
    change(job);
    return job.cancel_requested === 1 ? "CANCEL_REQUESTED" : "HELD";
  }

  private extendLease(jobId: string, leaseMs: number): void {
    this.run(
      "UPDATE jobs SET lease_expires_at = ? WHERE id = ?",
      this.now() + leaseMs,
      jobId,
    );
  }

  private requeue(jobId: string, runAfter: number): void {
    this.run(
      `UPDATE jobs SET state = 'QUEUED', run_after = ?, lease_owner = NULL, lease_expires_at = NULL
       WHERE id = ?`,
      runAfter,
      jobId,
    );
  }

  private finish(
    jobId: string,
    state: Exclude<JobState, "QUEUED" | "RUNNING">,
    error: { readonly code: string; readonly message: string } | null = null,
  ): void {
    this.run(
      `UPDATE jobs SET state = ?, lease_owner = NULL, lease_expires_at = NULL, finished_at = ?,
         error_code = ?, error_message = ?
       WHERE id = ?`,
      state,
      this.now(),
      error?.code ?? null,
      error?.message ?? null,
      jobId,
    );
    this.record(jobId, state);
  }

  private retryOrEnd(
    job: JobRow,
    error: { readonly code: string; readonly message: string },
    policy: RetryPolicy | null,
  ): void {
    if (job.cancel_requested === 1) {
      this.finish(job.id, "CANCELLED");
    } else if (policy === null) {
      this.finish(job.id, "FAILED", error);
    } else if (job.attempts >= job.max_attempts) {
      this.finish(job.id, "DEAD", error);
    } else {
      const delay = Math.min(
        policy.maxBackoffMs,
        policy.backoffMs * 2 ** (job.attempts - 1),
      );
      this.requeue(job.id, this.now() + delay);
      this.run(
        "UPDATE jobs SET error_code = ?, error_message = ? WHERE id = ?",
        error.code,
        error.message,
        job.id,
      );
      this.record(job.id, "RETRY_SCHEDULED", { delayMs: delay });
    }
  }

  /** Storing the same result again is harmless; a different one is an error. */
  private insertReplication(jobId: string, result: ReplicationResult): void {
    const text = JSON.stringify(result);
    const inserted = this.run(
      `INSERT INTO replications (job_id, position, result) VALUES (?, ?, ?)
       ON CONFLICT (job_id, position) DO NOTHING`,
      jobId,
      result.index,
      text,
    );
    if (inserted === 1) {
      return;
    }
    const stored = this.get<{ result: string }>(
      "SELECT result FROM replications WHERE job_id = ? AND position = ?",
      jobId,
      result.index,
    );
    if (stored?.result !== text) {
      throw new StoreError(
        "NONDETERMINISTIC_RESULT",
        `Replication ${result.index} gave a different result when repeated.`,
      );
    }
  }

  private record(
    jobId: string,
    type: string,
    detail: Readonly<Record<string, string | number>> = {},
  ): void {
    this.run(
      "INSERT INTO job_events (job_id, at, type, detail) VALUES (?, ?, ?, ?)",
      jobId,
      this.now(),
      type,
      JSON.stringify(detail),
    );
  }

  // --- reading -------------------------------------------------------------

  private job(id: string): JobRow {
    const row = this.get<JobRow>("SELECT * FROM jobs WHERE id = ?", id);
    if (row === undefined) {
      throw new StoreError("NOT_FOUND", "The job does not exist.");
    }
    return row;
  }

  private scenario(id: string): ScenarioView {
    const row = this.get<ScenarioRow>(
      "SELECT * FROM scenarios WHERE id = ?",
      id,
    );
    if (row === undefined) {
      throw new StoreError("NOT_FOUND", "The scenario does not exist.");
    }
    return scenarioView(row);
  }

  private experiment(id: string): ExperimentView {
    const row = this.get<ExperimentRow>(
      "SELECT * FROM experiments WHERE id = ?",
      id,
    );
    if (row === undefined) {
      throw new StoreError("NOT_FOUND", "The experiment does not exist.");
    }
    return {
      ...this.experimentSummary(row),
      spec: JSON.parse(row.spec) as ExperimentSpec,
    };
  }

  private experimentSummary(row: ExperimentRow): ExperimentSummaryView {
    const latest = this.get<JobRow>(
      "SELECT * FROM jobs WHERE experiment_id = ? ORDER BY id DESC LIMIT 1",
      row.id,
    );
    return {
      id: row.id,
      name: row.name,
      replications: row.replications,
      variants: row.variants,
      digest: row.digest,
      createdAt: iso(row.created_at),
      latestJob: latest === undefined ? null : jobView(latest),
    };
  }

  private insertExperiment(
    spec: ExperimentSpec,
    limit: number,
  ): { experiment: ExperimentView; created: boolean } {
    const specDigest = digest(spec);
    const existing = this.get<{ id: string }>(
      "SELECT id FROM experiments WHERE digest = ?",
      specDigest,
    );
    if (existing !== undefined) {
      return { experiment: this.experiment(existing.id), created: false };
    }
    this.requireRoom("experiments", limit);
    const id = this.newId("exp");
    this.run(
      `INSERT INTO experiments (id, name, replications, variants, spec, digest, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      id,
      spec.name,
      spec.replications,
      spec.variants.length,
      JSON.stringify(spec),
      specDigest,
      this.now(),
    );
    return { experiment: this.experiment(id), created: true };
  }

  private requireRoom(
    table: "scenarios" | "experiments" | "jobs",
    limit: number,
  ): void {
    const { stored } = this.get<{ stored: number }>(
      `SELECT count(*) AS stored FROM ${table}`,
    ) ?? { stored: 0 };
    if (stored >= limit) {
      throw new StoreError(
        "STORAGE_LIMIT",
        table === "jobs"
          ? `At most ${limit} jobs can be stored. Delete an experiment that you no longer need first.`
          : `At most ${limit} ${table} can be stored. Delete one first.`,
      );
    }
  }

  private page<Row extends { readonly id: string }, View>(
    table: "scenarios" | "experiments" | "jobs",
    { limit, before }: PageRequest,
    view: (row: Row) => View,
  ): Page<View> {
    const rows = this.all<Row>(
      `SELECT * FROM ${table} WHERE (? IS NULL OR id < ?) ORDER BY id DESC LIMIT ?`,
      before,
      before,
      limit + 1,
    );
    const items = rows.slice(0, limit);
    return {
      items: items.map(view),
      next: rows.length > limit ? (items.at(-1)?.id ?? null) : null,
    };
  }

  // --- database access -----------------------------------------------------

  /** Time-ordered IDs, so that sorting by ID sorts by creation. */
  private newId(prefix: string): string {
    this.lastIdTime = Math.max(this.now(), this.lastIdTime + 1);
    return `${prefix}_${this.lastIdTime.toString(36).padStart(9, "0")}${randomBytes(6).toString("hex")}`;
  }

  /** Takes the write lock at the start, so reads inside cannot go stale. */
  private write<T>(action: () => T): T {
    return this.database.transaction(action).immediate();
  }

  /**
   * Prepares each text once. New statements hold native memory until the
   * garbage collector finds them, which it rarely does in an idle worker.
   */
  private statement(sql: string): Database.Statement {
    const known = this.statements.get(sql);
    if (known !== undefined) {
      return known;
    }
    const prepared = this.database.prepare(sql);
    this.statements.set(sql, prepared);
    return prepared;
  }

  private run(sql: string, ...values: unknown[]): number {
    return this.statement(sql).run(...values).changes;
  }

  private get<T>(sql: string, ...values: unknown[]): T | undefined {
    return this.statement(sql).get(...values) as T | undefined;
  }

  private all<T>(sql: string, ...values: unknown[]): T[] {
    return this.statement(sql).all(...values) as T[];
  }
}
