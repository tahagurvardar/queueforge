import { randomUUID } from "node:crypto";
import { Worker } from "node:worker_threads";

import { summariseExperiment } from "@queueforge/sim-core";

import type { ServerConfig } from "./config.js";
import { log } from "./log.js";
import type { ThreadInput, ThreadMessage } from "./simulation-thread.js";
import { StoreError, type Claim, type Store } from "./store.js";

type WorkerConfig = Pick<
  ServerConfig,
  | "concurrency"
  | "leaseMs"
  | "heartbeatMs"
  | "pollMs"
  | "backoffMs"
  | "maxBackoffMs"
  | "attemptTimeoutMs"
>;

type Outcome =
  | { readonly type: "FINISHED" | "LOST" | "CANCELLED" | "SHUTDOWN" }
  | {
      readonly type: "ERROR";
      readonly code: string;
      readonly message: string;
      readonly retry: boolean;
    };

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : "Unknown error.";

/**
 * Claims jobs and runs each in its own thread. This thread only talks to the
 * database, so heartbeats continue while simulations use the processor.
 */
export class JobWorker {
  public readonly id = `worker-${randomUUID()}`;
  private readonly active = new Map<Promise<void>, () => void>();
  private stopping = false;
  private wake: () => void = () => undefined;
  private loop: Promise<void> | null = null;

  public constructor(
    private readonly store: Store,
    private readonly config: WorkerConfig,
  ) {}

  public start(): void {
    this.loop ??= this.poll();
  }

  /** Stops the running simulations and gives their jobs back to the queue. */
  public async stop(): Promise<void> {
    this.stopping = true;
    this.wake();
    for (const interrupt of this.active.values()) {
      interrupt();
    }
    await this.loop;
    await Promise.all(this.active.keys());
    await this.store.removeWorker(this.id);
  }

  private async poll(): Promise<void> {
    let reportedAt = 0;
    while (!this.stopping) {
      try {
        if (Date.now() - reportedAt >= this.config.heartbeatMs) {
          await this.store.reportWorker(this.id);
          reportedAt = Date.now();
        }
        const recovered = await this.store.recoverExpired(this.config);
        if (recovered > 0) {
          log("leases-recovered", { count: recovered });
        }
        while (!this.stopping && this.active.size < this.config.concurrency) {
          const claim = await this.store.claimNext(
            this.id,
            this.config.leaseMs,
          );
          if (claim === null) {
            break;
          }
          this.begin(claim);
        }
      } catch (error) {
        // For example a locked database. The next round tries again.
        log("poll-failed", { message: messageOf(error) });
      }
      if (!this.stopping) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, this.config.pollMs);
          this.wake = () => {
            clearTimeout(timer);
            resolve();
          };
        });
      }
    }
  }

  private begin(claim: Claim): void {
    let interrupt: () => void = () => undefined;
    const interrupted = new Promise<Outcome>((resolve) => {
      interrupt = () => resolve({ type: "SHUTDOWN" });
    });
    const run = this.process(claim, interrupted)
      .catch((error: unknown) =>
        // The lease expires and another claim takes over.
        log("job-abandoned", { job: claim.jobId, message: messageOf(error) }),
      )
      .finally(() => {
        this.active.delete(run);
        this.wake();
      });
    this.active.set(run, interrupt);
  }

  private async process(
    claim: Claim,
    interrupted: Promise<Outcome>,
  ): Promise<void> {
    const { jobId, fence } = claim;
    log("job-started", { job: jobId, fence, resumedFrom: claim.done.length });
    const outcome = await this.simulate(claim, interrupted);
    if (outcome.type === "FINISHED") {
      const results = await this.store.getReplications(jobId);
      await this.store.completeJob(
        jobId,
        fence,
        summariseExperiment(claim.spec, results),
      );
    } else if (outcome.type === "CANCELLED") {
      await this.store.acknowledgeCancel(jobId, fence);
    } else if (outcome.type === "SHUTDOWN") {
      await this.store.releaseJob(jobId, fence);
    } else if (outcome.type === "ERROR") {
      await this.store.failJob(
        jobId,
        fence,
        outcome,
        outcome.retry ? this.config : null,
      );
    }
    log("job-ended", { job: jobId, fence, outcome: outcome.type });
  }

  private async simulate(
    claim: Claim,
    interrupted: Promise<Outcome>,
  ): Promise<Outcome> {
    const { jobId, fence, spec } = claim;
    const { leaseMs, heartbeatMs, attemptTimeoutMs } = this.config;
    const done = new Set(claim.done);
    const pending = Array.from(
      { length: spec.replications },
      (_, index) => index,
    ).filter((index) => !done.has(index));
    if (pending.length === 0) {
      return { type: "FINISHED" };
    }

    const input: ThreadInput = { spec, pending };
    const thread = new Worker(
      new URL("./simulation-thread.js", import.meta.url),
      { workerData: input, resourceLimits: { maxOldGenerationSizeMb: 512 } },
    );
    let timers: NodeJS.Timeout[] = [];
    try {
      return await Promise.race([
        interrupted,
        new Promise<Outcome>((resolve) => {
          const check = (action: Promise<string>): Promise<void> =>
            action.then(
              (status) => {
                if (status === "LOST") {
                  resolve({ type: "LOST" });
                } else if (status === "CANCEL_REQUESTED") {
                  resolve({ type: "CANCELLED" });
                }
              },
              (error: unknown) => {
                const isPermanent =
                  error instanceof StoreError &&
                  error.code === "NONDETERMINISTIC_RESULT";
                resolve({
                  type: "ERROR",
                  code: isPermanent ? error.code : "STORAGE_ERROR",
                  message: messageOf(error),
                  retry: !isPermanent,
                });
              },
            );
          timers = [
            setInterval(
              () => void check(this.store.heartbeat(jobId, fence, leaseMs)),
              heartbeatMs,
            ),
            setTimeout(
              () =>
                resolve({
                  type: "ERROR",
                  code: "TIMEOUT",
                  message: `The attempt took longer than ${attemptTimeoutMs} ms.`,
                  retry: true,
                }),
              attemptTimeoutMs,
            ),
          ];
          // One write after the other, so that the thread's exit is handled last.
          let writes = Promise.resolve();
          thread.on("message", (message: ThreadMessage) => {
            if (message.type === "FAILED") {
              resolve({
                type: "ERROR",
                code: "SIMULATION_FAILED",
                message: message.message,
                retry: false,
              });
              return;
            }
            writes = writes.then(() =>
              check(
                this.store.saveReplication(
                  jobId,
                  fence,
                  message.result,
                  leaseMs,
                ),
              ),
            );
          });
          const crashed = (message: string): void =>
            resolve({
              type: "ERROR",
              code: "THREAD_CRASHED",
              message,
              retry: true,
            });
          thread.on("error", (error) => crashed(messageOf(error)));
          thread.on("exit", (code) => {
            void writes.then(() =>
              code === 0
                ? resolve({ type: "FINISHED" })
                : crashed(`The simulation thread ended with code ${code}.`),
            );
          });
        }),
      ]);
    } finally {
      timers.forEach((timer) => clearTimeout(timer));
      await thread.terminate();
    }
  }
}
