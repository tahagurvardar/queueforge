import { runExperiment, type ExperimentSpec } from "@queueforge/sim-core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { experiment, template, temporaryDirectory } from "./fixtures.js";
import { Service, until, untilJob } from "./service.js";

let directory: ReturnType<typeof temporaryDirectory>;
let service: Service;

beforeEach(() => {
  directory = temporaryDirectory();
  service = new Service({
    QUEUEFORGE_DATABASE: directory.database,
    QUEUEFORGE_LEASE_MS: "1000",
    QUEUEFORGE_HEARTBEAT_MS: "200",
    QUEUEFORGE_POLL_MS: "50",
    QUEUEFORGE_BACKOFF_MS: "50",
  });
});

afterEach(async () => {
  await service.stopAll();
  directory.remove();
});

/** Long enough to be interrupted: some seconds in small steps. */
function longSpec(replications = 200): ExperimentSpec {
  const scenario = template("warehouse");
  return experiment({
    replications,
    variants: [
      { id: "a", name: "A", scenario },
      { id: "b", name: "B", scenario: { ...scenario, name: "Same" } },
    ],
  });
}

describe("real processes", () => {
  it("computes the same result as sim-core in this process", async () => {
    const { client } = await service.both();
    const spec = experiment({ replications: 12 });
    const { id } = await client.createExperiment(spec);
    const job = await client.submitJob(id, "equal-0001");
    await untilJob(
      client,
      job.id,
      ({ state }) => state === "SUCCEEDED",
      "success",
    );
    const { report } = await client.getResult(job.id);
    expect(report).toEqual((await runExperiment(spec)).report);
  });

  it("finishes a job after its worker was killed", async () => {
    const { client } = await service.api();
    const spec = longSpec();
    const { id } = await client.createExperiment(spec);
    const { id: jobId } = await client.submitJob(id, "killed-0001");
    const first = service.worker();
    await untilJob(
      client,
      jobId,
      ({ completed }) => completed >= 5,
      "progress",
    );
    await first.kill();
    const interrupted = await client.getJob(jobId);
    expect(interrupted.state).toBe("RUNNING");
    expect(interrupted.completed).toBeLessThan(spec.replications);

    service.worker();
    const done = await untilJob(
      client,
      jobId,
      ({ state }) => state === "SUCCEEDED",
      "success after the kill",
    );
    expect(done.attempts).toBe(2);
    const events = (await client.getJobEvents(jobId)).items;
    expect(events.map(({ type }) => type)).toEqual([
      "QUEUED",
      "STARTED",
      "LEASE_EXPIRED",
      "RETRY_SCHEDULED",
      "STARTED",
      "SUCCEEDED",
    ]);
    // The second attempt continued instead of starting again.
    expect(events[4]?.detail.resumedFrom).toBeGreaterThanOrEqual(5);
    const { report } = await client.getResult(jobId);
    expect(report).toEqual((await runExperiment(spec)).report);
  });

  it("loses and repeats nothing while workers keep dying", async () => {
    service = new Service({
      QUEUEFORGE_DATABASE: directory.database,
      QUEUEFORGE_LEASE_MS: "500",
      QUEUEFORGE_HEARTBEAT_MS: "100",
      QUEUEFORGE_POLL_MS: "50",
      QUEUEFORGE_BACKOFF_MS: "10",
      QUEUEFORGE_MAX_ATTEMPTS: "20",
      QUEUEFORGE_CONCURRENCY: "1",
    });
    const { client } = await service.api();
    const specs = [0, 1, 2, 3].map((number) => ({
      ...longSpec(60),
      seed: `crash-${number}`,
    }));
    const jobs = await Promise.all(
      specs.map(async (spec, number) => {
        const { id } = await client.createExperiment(spec);
        return (await client.submitJob(id, `crash-000${number}`)).id;
      }),
    );
    // One worker with one job at a time, so a running job is certainly held by
    // the worker that is killed next.
    let worker = service.worker();
    let lost = 0;
    while (lost < 4) {
      await until(
        () => client.metrics(),
        ({ jobs: { RUNNING }, lostAttempts }) =>
          RUNNING > 0 && lostAttempts === lost,
        `a running job after ${lost} lost attempts`,
      );
      await worker.kill();
      // No worker is left, so this cannot change. The job may just have ended.
      lost += (await client.metrics()).jobs.RUNNING;
      worker = service.worker();
    }
    for (const [number, jobId] of jobs.entries()) {
      await untilJob(
        client,
        jobId,
        ({ state }) => state === "SUCCEEDED",
        `success of job ${number}`,
      );
      const { report, replications } = await client.getResult(jobId);
      expect(replications.map(({ index }) => index)).toEqual(
        Array.from({ length: 60 }, (_, index) => index),
      );
      const direct = await runExperiment(specs[number] as ExperimentSpec);
      expect(report).toEqual(direct.report);
    }
    expect((await client.metrics()).lostAttempts).toBe(4);
  });

  it("keeps the lease while one replication outlasts it", async () => {
    const { client } = await service.api();
    const heavy = {
      ...template("computing"),
      arrival: {
        ratePerHour: 72_000,
        horizonMs: 1_000_000,
        maxEntities: 20_000,
      },
      safety: { maxEvents: 1_000_000, maxSimulatedTimeMs: 7_200_000 },
    };
    const { id } = await client.createExperiment(
      experiment({
        replications: 1,
        variants: ["a", "b", "c", "d", "e", "f"].map((variant) => ({
          id: variant,
          name: variant,
          scenario: heavy,
        })),
      }),
    );
    const { id: jobId } = await client.submitJob(id, "heavy-0001");
    service.worker({
      QUEUEFORGE_LEASE_MS: "500",
      QUEUEFORGE_HEARTBEAT_MS: "100",
    });
    const job = await untilJob(
      client,
      jobId,
      ({ finishedAt }) => finishedAt !== null,
      "the heavy job",
    );
    expect(job).toMatchObject({ state: "SUCCEEDED", attempts: 1 });
    const busyMs =
      Date.parse(job.finishedAt ?? "") - Date.parse(job.startedAt ?? "");
    expect(busyMs).toBeGreaterThan(500);
  });

  it("interrupts a running simulation when the job is cancelled", async () => {
    const { client } = await service.api();
    service.worker();
    const { id } = await client.createExperiment(longSpec(400));
    const { id: jobId } = await client.submitJob(id, "cancel-0001");
    await untilJob(
      client,
      jobId,
      ({ completed }) => completed >= 1,
      "progress",
    );
    await client.cancelJob(jobId);
    const job = await untilJob(
      client,
      jobId,
      ({ finishedAt }) => finishedAt !== null,
      "the cancellation",
    );
    expect(job.state).toBe("CANCELLED");
    expect(job.completed).toBeLessThan(400);
  });

  it("gives up after the allowed attempts", async () => {
    const { client } = await service.api();
    service.worker({
      QUEUEFORGE_ATTEMPT_TIMEOUT_MS: "100",
    });
    const { id } = await client.createExperiment(longSpec(400));
    const { id: jobId } = await client.submitJob(id, "timeout-001");
    const job = await untilJob(
      client,
      jobId,
      ({ finishedAt }) => finishedAt !== null,
      "the last attempt",
    );
    expect(job).toMatchObject({
      state: "DEAD",
      attempts: 3,
      error: { code: "TIMEOUT" },
    });
  });

  it("runs at most the configured number of jobs at once", async () => {
    const { client } = await service.api();
    const { id } = await client.createExperiment(longSpec(60));
    const jobs = await Promise.all(
      [1, 2, 3, 4].map((number) => client.submitJob(id, `limit-000${number}`)),
    );
    service.worker({ QUEUEFORGE_CONCURRENCY: "2" });
    let most = 0;
    await until(
      async () => (await client.listJobs()).items,
      (items) => {
        most = Math.max(
          most,
          items.filter(({ state }) => state === "RUNNING").length,
        );
        return items.every(({ state }) => state === "SUCCEEDED");
      },
      "all jobs",
    );
    expect(jobs).toHaveLength(4);
    expect(most).toBe(2);
  });

  it("returns jobs to the queue on an orderly stop", async () => {
    const { client } = await service.api();
    const worker = service.worker();
    const { id } = await client.createExperiment(longSpec(400));
    const { id: jobId } = await client.submitJob(id, "orderly-001");
    await untilJob(
      client,
      jobId,
      ({ completed }) => completed >= 1,
      "progress",
    );
    expect(await worker.stop()).toBe(0);
    expect(await client.getJob(jobId)).toMatchObject({
      state: "QUEUED",
      attempts: 0,
    });
    expect((await client.ready()).liveWorkers).toBe(0);
  });

  it("keeps history and unfinished work when everything is killed", async () => {
    const first = await service.api();
    const worker = service.worker();
    const quick = await first.client.createExperiment(experiment());
    const finished = await first.client.submitJob(quick.id, "history-001");
    await untilJob(
      first.client,
      finished.id,
      ({ state }) => state === "SUCCEEDED",
      "the first job",
    );
    const before = await first.client.getResult(finished.id);
    const slow = await first.client.createExperiment(longSpec(80));
    const open = await first.client.submitJob(slow.id, "history-002");
    await untilJob(
      first.client,
      open.id,
      ({ completed }) => completed >= 1,
      "progress",
    );
    await Promise.all([first.process.kill(), worker.kill()]);

    const second = await service.api();
    expect(await second.client.getResult(finished.id)).toEqual(before);
    expect(
      (await second.client.listExperiments()).items.map(({ id }) => id),
    ).toEqual([slow.id, quick.id]);
    service.worker();
    const resumed = await untilJob(
      second.client,
      open.id,
      ({ finishedAt }) => finishedAt !== null,
      "the interrupted job",
    );
    expect(resumed).toMatchObject({ state: "SUCCEEDED", completed: 80 });
  });
});
