import { resolve } from "node:path";

import { MAX_EXPORT_BYTES } from "@queueforge/sim-core";

export interface ServerConfig {
  readonly host: string;
  readonly port: number;
  readonly databasePath: string;
  readonly allowedOrigins: readonly string[];
  readonly maxBodyBytes: number;
  /** Queued and running jobs together. */
  readonly maxActiveJobs: number;
  readonly maxExperiments: number;
  readonly maxScenarios: number;
  /** Finished jobs count too, because their results stay stored. */
  readonly maxJobs: number;
  /** Replications x sum over variants of entities x stages. */
  readonly maxWork: number;
  readonly maxAttempts: number;
  readonly concurrency: number;
  readonly leaseMs: number;
  readonly heartbeatMs: number;
  readonly pollMs: number;
  readonly backoffMs: number;
  readonly maxBackoffMs: number;
  readonly attemptTimeoutMs: number;
}

const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"]);

export function isLoopback(host: string): boolean {
  return LOOPBACK.has(host);
}

export function readConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ServerConfig {
  const integer = (
    name: string,
    fallback: number,
    minimum: number,
    maximum: number,
  ): number => {
    const text = env[name];
    if (text === undefined || text === "") {
      return fallback;
    }
    const value = Number(text);
    if (!Number.isInteger(value) || value < minimum || value > maximum) {
      throw new Error(
        `${name} must be an integer between ${minimum} and ${maximum}.`,
      );
    }
    return value;
  };

  const host = env.QUEUEFORGE_HOST ?? "127.0.0.1";
  if (!isLoopback(host)) {
    throw new Error(
      "QUEUEFORGE_HOST must be a loopback address. The API has no authentication and must not be reachable from other machines.",
    );
  }
  const allowedOrigins = (
    env.QUEUEFORGE_ALLOWED_ORIGINS ??
    "http://127.0.0.1:3000,http://localhost:3000"
  )
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin !== "");
  for (const origin of allowedOrigins) {
    if (!URL.canParse(origin) || new URL(origin).origin !== origin) {
      throw new Error(`"${origin}" is not an exact origin.`);
    }
  }
  const leaseMs = integer("QUEUEFORGE_LEASE_MS", 15_000, 500, 600_000);
  const heartbeatMs = integer(
    "QUEUEFORGE_HEARTBEAT_MS",
    Math.floor(leaseMs / 5),
    50,
    200_000,
  );
  if (heartbeatMs * 3 > leaseMs) {
    throw new Error("The lease must last at least three heartbeats.");
  }
  return {
    host,
    port: integer("QUEUEFORGE_PORT", 4310, 0, 65_535),
    databasePath: resolve(env.QUEUEFORGE_DATABASE ?? ".data/queueforge.db"),
    allowedOrigins,
    maxBodyBytes: integer(
      "QUEUEFORGE_MAX_BODY_BYTES",
      MAX_EXPORT_BYTES,
      1_024,
      33_554_432,
    ),
    maxActiveJobs: integer("QUEUEFORGE_MAX_ACTIVE_JOBS", 20, 1, 1_000),
    maxExperiments: integer("QUEUEFORGE_MAX_EXPERIMENTS", 500, 1, 10_000),
    maxScenarios: integer("QUEUEFORGE_MAX_SCENARIOS", 500, 1, 10_000),
    maxJobs: integer("QUEUEFORGE_MAX_JOBS", 2_000, 1, 100_000),
    maxWork: integer("QUEUEFORGE_MAX_WORK", 10_000_000, 1, 1_000_000_000),
    maxAttempts: integer("QUEUEFORGE_MAX_ATTEMPTS", 3, 1, 20),
    concurrency: integer("QUEUEFORGE_CONCURRENCY", 2, 1, 16),
    leaseMs,
    heartbeatMs,
    pollMs: integer("QUEUEFORGE_POLL_MS", 300, 10, 60_000),
    backoffMs: integer("QUEUEFORGE_BACKOFF_MS", 1_000, 0, 600_000),
    maxBackoffMs: integer("QUEUEFORGE_MAX_BACKOFF_MS", 60_000, 0, 3_600_000),
    attemptTimeoutMs: integer(
      "QUEUEFORGE_ATTEMPT_TIMEOUT_MS",
      900_000,
      100,
      86_400_000,
    ),
  };
}
