import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { ApiError, type QueueForgeClient } from "@queueforge/api-client";
import {
  parseExperimentSpec,
  SERIAL_TEMPLATES,
  type ExperimentSpec,
} from "@queueforge/sim-core";

import { Service, until, type ServiceProcess } from "../test/service.js";

/**
 * Measures the real API and worker processes with a temporary database.
 * Build the workspace first. Takes about a minute.
 */
function spec(seed: string, replications: number): ExperimentSpec {
  const scenario = SERIAL_TEMPLATES.find(
    ({ id }) => id === "warehouse",
  )?.scenario;
  return parseExperimentSpec({
    schemaVersion: 1,
    name: `Benchmark ${seed}`,
    seed,
    replications,
    confidence: 0.95,
    variants: [
      { id: "a", name: "A", scenario },
      { id: "b", name: "B", scenario },
    ],
  });
}

function residentMb({ child }: ServiceProcess): number {
  const pid = String(child.pid);
  if (process.platform === "win32") {
    const row = execFileSync(
      "tasklist",
      ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"],
      { encoding: "utf8" },
    );
    const memory = /"([^"]*)"\s*$/.exec(row.trim())?.[1] ?? "";
    return Math.round(Number(memory.replace(/\D/g, "")) / 1_024);
  }
  const status = readFileSync(`/proc/${pid}/status`, "utf8");
  return Math.round(Number(/VmRSS:\s+(\d+)/.exec(status)?.[1]) / 1_024);
}

const quantile = (values: readonly number[], share: number): number =>
  Number(
    (
      [...values].sort((left, right) => left - right)[
        Math.min(values.length - 1, Math.floor(values.length * share))
      ] ?? Number.NaN
    ).toFixed(1),
  );

async function submit(
  client: QueueForgeClient,
  seed: string,
  replications: number,
): Promise<string> {
  const { id } = await client.createExperiment(spec(seed, replications));
  return (await client.submitJob(id, `bench-${seed}-0001`)).id;
}

const idle = (client: QueueForgeClient): Promise<unknown> =>
  until(
    () => client.metrics(),
    ({ jobs }) => jobs.QUEUED + jobs.RUNNING === 0,
    "all jobs finished",
    120_000,
  );

async function withService<T>(
  concurrency: number,
  measure: (
    client: QueueForgeClient,
    api: ServiceProcess,
    worker: ServiceProcess,
  ) => Promise<T>,
): Promise<T> {
  const directory = mkdtempSync(path.join(os.tmpdir(), "queueforge-bench-"));
  const service = new Service({
    QUEUEFORGE_DATABASE: path.join(directory, "bench.db"),
    QUEUEFORGE_CONCURRENCY: String(concurrency),
    QUEUEFORGE_POLL_MS: "50",
  });
  try {
    const { client, process: api } = await service.api();
    const worker = service.worker();
    await until(
      () => client.ready(),
      ({ liveWorkers }) => liveWorkers === 1,
      "worker start",
    );
    return await measure(client, api, worker);
  } finally {
    await service.stopAll();
    rmSync(directory, { recursive: true, force: true, maxRetries: 10 });
  }
}

const throughput: unknown[] = [];
for (const concurrency of [1, 2, 4]) {
  throughput.push(
    await withService(concurrency, async (client) => {
      const jobs = 4;
      const replications = 100;
      const begun = performance.now();
      for (let job = 0; job < jobs; job += 1) {
        await submit(client, `load-${job}`, replications);
      }
      await idle(client);
      const seconds = (performance.now() - begun) / 1_000;
      return {
        concurrency,
        jobs,
        replicationsPerJob: replications,
        simulationRuns: jobs * replications * 2,
        seconds: Number(seconds.toFixed(2)),
        replicationsPerSecond: Math.round((jobs * replications) / seconds),
      };
    }),
  );
}

const saturation = await withService(2, async (client) => {
  // 60 submissions at once, while at most 20 jobs may be active.
  const outcomes = await Promise.all(
    Array.from({ length: 60 }, (_, index) =>
      submit(client, `burst-${index}`, 40).then(
        () => "accepted",
        (error: unknown) =>
          error instanceof ApiError ? String(error.status) : "failed",
      ),
    ),
  );
  const latencies: number[] = [];
  for (let request = 0; request < 200; request += 1) {
    const begun = performance.now();
    await client.listJobs({ limit: 50 });
    latencies.push(performance.now() - begun);
  }
  const { jobs } = await client.metrics();
  const count = (outcome: string): number =>
    outcomes.filter((candidate) => candidate === outcome).length;
  await idle(client);
  const after = await client.metrics();
  return {
    submitted: outcomes.length,
    accepted: count("accepted"),
    refusedWith429: count("429"),
    otherOutcomes: outcomes.length - count("accepted") - count("429"),
    activeWhileMeasuring: jobs.QUEUED + jobs.RUNNING,
    listJobsMs: {
      p50: quantile(latencies, 0.5),
      p95: quantile(latencies, 0.95),
      max: quantile(latencies, 1),
    },
    succeededInTheEnd: after.jobs.SUCCEEDED,
  };
});

const memory = await withService(2, async (client, api, worker) => {
  const samples: unknown[] = [];
  for (let round = 1; round <= 60; round += 1) {
    await submit(client, `round-${round}`, 10);
    await idle(client);
    if (round === 1 || round % 10 === 0) {
      samples.push({
        jobsDone: round,
        apiMb: residentMb(api),
        workerMb: residentMb(worker),
      });
    }
  }
  return samples;
});

process.stdout.write(
  `${JSON.stringify(
    {
      measuredAt: new Date().toISOString(),
      environment: {
        node: process.version,
        platform: `${process.platform} ${os.release()}`,
        cpu: os.cpus()[0]?.model.trim(),
        logicalCpus: os.cpus().length,
        totalMemoryMb: Math.round(os.totalmem() / 1_048_576),
        freeMemoryMb: Math.round(os.freemem() / 1_048_576),
      },
      throughput,
      saturation,
      memory,
    },
    null,
    2,
  )}\n`,
);
