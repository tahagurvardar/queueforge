import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { openDatabase } from "../src/database.js";
// The worker starts its thread from a file beside it, so these come from the
// compiled service, which the global setup builds.
import { JobWorker } from "../dist/job-worker.js";
import { SqliteStore, StoreError } from "../dist/store.js";
import { experiment, temporaryDirectory } from "./fixtures.js";

const CONFIG = {
  concurrency: 1,
  leaseMs: 60_000,
  heartbeatMs: 20_000,
  pollMs: 10,
  backoffMs: 1,
  maxBackoffMs: 1,
  attemptTimeoutMs: 30_000,
};

let directory: ReturnType<typeof temporaryDirectory>;
let store: SqliteStore;
let worker: JobWorker;

beforeEach(() => {
  vi.spyOn(process.stdout, "write").mockReturnValue(true);
  directory = temporaryDirectory();
  store = new SqliteStore(openDatabase(directory.database));
});

afterEach(async () => {
  await worker.stop();
  store.close();
  directory.remove();
  vi.restoreAllMocks();
});

/** Runs one job with the given worker settings until it is over. */
async function runJob(config: Partial<typeof CONFIG> = {}) {
  const { experiment: stored } = await store.createExperiment(
    experiment({ replications: 3 }),
    10,
  );
  const { job } = await store.submitJob(stored.id, "key-00000001", {
    maxAttempts: 2,
    maxActiveJobs: 5,
    maxJobs: 10,
  });
  worker = new JobWorker(store, { ...CONFIG, ...config });
  worker.start();
  return vi.waitFor(
    async () => {
      const current = await store.getJob(job.id);
      expect(current.finishedAt).not.toBeNull();
      return current;
    },
    { timeout: 30_000, interval: 20 },
  );
}

describe("job worker failures", () => {
  it("tries again after a write that fails once", async () => {
    vi.spyOn(store, "saveReplication").mockRejectedValueOnce(
      new Error("database is locked"),
    );
    const job = await runJob();
    expect([job.state, job.attempts, job.completed]).toEqual([
      "SUCCEEDED",
      2,
      3,
    ]);
  });

  it("gives up after the last attempt", async () => {
    vi.spyOn(store, "saveReplication").mockRejectedValue(
      new Error("disk is full"),
    );
    const job = await runJob();
    expect([job.state, job.attempts, job.error?.code]).toEqual([
      "DEAD",
      2,
      "STORAGE_ERROR",
    ]);
  });

  it("does not repeat a result that differs from the stored one", async () => {
    vi.spyOn(store, "saveReplication").mockRejectedValue(
      new StoreError("NONDETERMINISTIC_RESULT", "The result differs."),
    );
    const job = await runJob();
    expect([job.state, job.attempts, job.error?.code]).toEqual([
      "FAILED",
      1,
      "NONDETERMINISTIC_RESULT",
    ]);
  });

  it("ends an attempt that takes too long", async () => {
    const job = await runJob({ attemptTimeoutMs: 1 });
    expect([job.state, job.error?.code]).toEqual(["DEAD", "TIMEOUT"]);
  });

  it("keeps polling when the store cannot be read", async () => {
    vi.spyOn(store, "claimNext").mockRejectedValueOnce(new Error("locked"));
    expect((await runJob()).state).toBe("SUCCEEDED");
  });
});
