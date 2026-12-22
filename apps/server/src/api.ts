import { randomUUID } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";

import type {
  ExperimentExport,
  Readiness,
  ServiceInfo,
} from "@queueforge/api-client";
import {
  ConfigurationError,
  digest,
  parseExperimentSpec,
  parseSerialScenario,
  SERIAL_ENGINE_VERSION,
  summariseExperiment,
  type ExperimentSpec,
  type ReplicationResult,
} from "@queueforge/sim-core";

import { isLoopback, type ServerConfig } from "./config.js";
import { log } from "./log.js";
import { StoreError, type PageRequest, type Store } from "./store.js";

class HttpError extends Error {
  public constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details: readonly string[] = [],
  ) {
    super(message);
  }
}

const STORE_STATUS = {
  NOT_FOUND: 404,
  REVISION_CONFLICT: 409,
  IDEMPOTENCY_CONFLICT: 409,
  JOB_ACTIVE: 409,
  TOO_MANY_JOBS: 429,
  STORAGE_LIMIT: 409,
  NONDETERMINISTIC_RESULT: 500,
} as const;

interface Reply {
  readonly status: number;
  readonly body?: unknown;
}

interface Context {
  readonly store: Store;
  readonly config: ServerConfig;
  readonly id: string;
  readonly query: URLSearchParams;
  readonly body: Readonly<Record<string, unknown>>;
  readonly headers: IncomingMessage["headers"];
}

const ok = (body: unknown, created = false): Reply => ({
  status: created ? 201 : 200,
  body,
});

function invalid(...details: string[]): HttpError {
  return new HttpError(
    400,
    "INVALID_REQUEST",
    "The request is not valid.",
    details,
  );
}

function requireFields(
  body: Readonly<Record<string, unknown>>,
  ...allowed: string[]
): void {
  const errors = [
    ...Object.keys(body)
      .filter((field) => !allowed.includes(field))
      .map((field) => `${field} is not a known field.`),
    ...allowed
      .filter((field) => !Object.hasOwn(body, field))
      .map((field) => `${field} is required.`),
  ];
  if (errors.length > 0) {
    throw invalid(...errors);
  }
}

function readPage(query: URLSearchParams): PageRequest {
  const limit = Number(query.get("limit") ?? "50");
  const before = query.get("before");
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw invalid("limit must be an integer between 1 and 100.");
  }
  if (before !== null && !/^[a-z]{3}_[a-z0-9]{1,40}$/.test(before)) {
    throw invalid("before must be an ID from a previous page.");
  }
  return { limit, before };
}

/** An upper bound for the simulation effort, known before anything runs. */
export function experimentWork(spec: ExperimentSpec): number {
  return (
    spec.replications *
    spec.variants.reduce(
      (sum, { scenario }) =>
        sum + scenario.arrival.maxEntities * scenario.stages.length,
      0,
    )
  );
}

function readSpec(input: unknown, config: ServerConfig): ExperimentSpec {
  const spec = parseExperimentSpec(input);
  const work = experimentWork(spec);
  if (work > config.maxWork) {
    throw new HttpError(
      422,
      "EXPERIMENT_TOO_LARGE",
      `The experiment needs ${work} work units and the limit is ${config.maxWork}. Reduce replications, variants or entities.`,
    );
  }
  return spec;
}

/**
 * The report is recomputed from the replications, so an import cannot carry a
 * report that its own data does not support. Whether the replications are
 * genuine can only be shown by running the experiment again, so the job is
 * marked as imported.
 */
function readImport(
  body: Readonly<Record<string, unknown>>,
  config: ServerConfig,
): {
  readonly spec: ExperimentSpec;
  readonly result: ExperimentExport["result"];
} {
  requireFields(body, "kind", "exportVersion", "exportedAt", "spec", "result");
  if (body.kind !== "queueforge-experiment" || body.exportVersion !== 2) {
    throw invalid(
      "Only QueueForge experiment exports, version 2, are supported.",
    );
  }
  const spec = readSpec(body.spec, config);
  if (body.result === null) {
    return { spec, result: null };
  }
  const { replications, report } = (body.result ?? {}) as {
    replications?: unknown;
    report?: { engineVersion?: unknown };
  };
  if (report?.engineVersion !== SERIAL_ENGINE_VERSION) {
    throw new HttpError(
      422,
      "UNSUPPORTED_VERSION",
      `Results must come from engine ${SERIAL_ENGINE_VERSION}.`,
    );
  }
  try {
    if (
      !Array.isArray(replications) ||
      replications.length !== spec.replications
    ) {
      throw new Error("Replications are missing.");
    }
    const results = replications as ReplicationResult[];
    const isPlausible = results.every(
      ({ index, seed, runs }, position) =>
        index === position &&
        seed === digest({ experimentSeed: spec.seed, replication: index }) &&
        runs.length === spec.variants.length,
    );
    const recomputed = summariseExperiment(spec, results);
    if (!isPlausible || digest(recomputed) !== digest(report)) {
      throw new Error("The report does not match its replications.");
    }
    return { spec, result: { replications: results, report: recomputed } };
  } catch (error) {
    throw invalid(
      `result: ${error instanceof Error ? error.message : "unreadable"}`,
    );
  }
}

type Handler = (context: Context) => Promise<Reply>;

/** Every route. `docs/api.md` documents them, and a test compares the two. */
export const ROUTES: Readonly<Record<string, Handler>> = {
  "GET /health": async () => ok({ status: "ok" }),

  "GET /ready": async ({ store, config }) => {
    try {
      return ok({
        status: "ready",
        schemaVersion: await store.schemaVersion(),
        liveWorkers: await store.countWorkers(
          Math.max(config.heartbeatMs, config.pollMs) * 4,
        ),
      } satisfies Readiness);
    } catch {
      return {
        status: 503,
        body: {
          status: "unavailable",
          schemaVersion: 0,
          liveWorkers: 0,
        } satisfies Readiness,
      };
    }
  },

  "GET /v1": async ({ config }) =>
    ok({
      apiVersion: 1,
      engineVersion: SERIAL_ENGINE_VERSION,
      limits: {
        maxBodyBytes: config.maxBodyBytes,
        maxActiveJobs: config.maxActiveJobs,
        maxWork: config.maxWork,
      },
    } satisfies ServiceInfo),

  "GET /v1/scenarios": async ({ store, query }) =>
    ok(await store.listScenarios(readPage(query))),

  "POST /v1/scenarios": async ({ store, config, body }) => {
    requireFields(body, "scenario");
    return ok(
      await store.createScenario(
        parseSerialScenario(body.scenario),
        config.maxScenarios,
      ),
      true,
    );
  },

  "GET /v1/scenarios/:id": async ({ store, id }) =>
    ok(await store.getScenario(id)),

  "PUT /v1/scenarios/:id": async ({ store, id, body }) => {
    requireFields(body, "revision", "scenario");
    if (!Number.isInteger(body.revision)) {
      throw invalid("revision must be the integer that you last read.");
    }
    return ok(
      await store.updateScenario(
        id,
        body.revision as number,
        parseSerialScenario(body.scenario),
      ),
    );
  },

  "DELETE /v1/scenarios/:id": async ({ store, id }) => {
    await store.deleteScenario(id);
    return { status: 204 };
  },

  "GET /v1/experiments": async ({ store, query }) =>
    ok(await store.listExperiments(readPage(query))),

  "POST /v1/experiments": async ({ store, config, body }) => {
    requireFields(body, "spec");
    const { experiment, created } = await store.createExperiment(
      readSpec(body.spec, config),
      config.maxExperiments,
    );
    return ok(experiment, created);
  },

  "GET /v1/experiments/:id": async ({ store, id }) =>
    ok(await store.getExperiment(id)),

  "DELETE /v1/experiments/:id": async ({ store, id }) => {
    await store.deleteExperiment(id);
    return { status: 204 };
  },

  "GET /v1/experiments/:id/export": async ({ store, id }) => {
    const { spec, latestJob } = await store.getExperiment(id);
    const report =
      latestJob === null ? null : await store.getReport(latestJob.id);
    return ok({
      kind: "queueforge-experiment",
      exportVersion: 2,
      exportedAt: new Date().toISOString(),
      spec,
      result:
        latestJob === null || report === null
          ? null
          : { replications: await store.getReplications(latestJob.id), report },
    } satisfies ExperimentExport);
  },

  "POST /v1/imports": async ({ store, config, body }) => {
    const { spec, result } = readImport(body, config);
    const { experiment, created } = await store.importExperiment(
      spec,
      result,
      config.maxExperiments,
    );
    return ok(experiment, created);
  },

  "POST /v1/experiments/:id/jobs": async ({
    store,
    config,
    id,
    headers,
    body,
  }) => {
    requireFields(body);
    const key = headers["idempotency-key"];
    if (typeof key !== "string" || !/^[\w.-]{8,100}$/.test(key)) {
      throw invalid(
        "The Idempotency-Key header must be 8-100 letters, digits, dots, hyphens or underscores.",
      );
    }
    const { job, created } = await store.submitJob(id, key, config);
    return { status: created ? 202 : 200, body: job };
  },

  "GET /v1/jobs": async ({ store, query }) =>
    ok(await store.listJobs(readPage(query))),

  "GET /v1/jobs/:id": async ({ store, id }) => ok(await store.getJob(id)),

  "POST /v1/jobs/:id/cancel": async ({ store, id, body }) => {
    requireFields(body);
    return ok(await store.requestCancel(id));
  },

  "GET /v1/jobs/:id/result": async ({ store, id }) => {
    const job = await store.getJob(id);
    const report = await store.getReport(id);
    if (report === null) {
      throw new HttpError(
        409,
        "RESULT_NOT_AVAILABLE",
        `The job is ${job.state.toLowerCase()} and has no result.`,
      );
    }
    return ok({ job, report });
  },

  "GET /v1/jobs/:id/events": async ({ store, id }) =>
    ok({ items: await store.listJobEvents(id), next: null }),
};

const COMPILED = Object.entries(ROUTES).map(([route, handler]) => {
  const [method = "", path = ""] = route.split(" ");
  return {
    method,
    pattern: new RegExp(
      `^${path.replace(":id", "(?<id>[a-z]{3}_[a-z0-9]{1,40})")}$`,
    ),
    handler,
  };
});

async function readBody(
  request: IncomingMessage,
  maximum: number,
): Promise<Readonly<Record<string, unknown>>> {
  // Browsers send this type only after a CORS preflight, which blocks
  // cross-site form posts.
  const type = request.headers["content-type"]?.split(";")[0]?.trim();
  if (type?.toLowerCase() !== "application/json") {
    throw new HttpError(
      415,
      "UNSUPPORTED_MEDIA_TYPE",
      "Send the request body as application/json.",
    );
  }
  const tooLarge = new HttpError(
    413,
    "BODY_TOO_LARGE",
    `The request body must not exceed ${maximum} bytes.`,
  );
  if (Number(request.headers["content-length"] ?? 0) > maximum) {
    throw tooLarge;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > maximum) {
      throw tooLarge;
    }
    chunks.push(chunk);
  }
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw invalid("The body is not valid JSON.");
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw invalid("The body must be a JSON object.");
  }
  return body as Record<string, unknown>;
}

/** Stops DNS rebinding: a foreign name that resolves to this machine. */
function assertLocalHost(request: IncomingMessage): void {
  const host = request.headers.host ?? "";
  const url = `http://${host}`;
  const name = URL.canParse(url)
    ? new URL(url).hostname.replace(/^\[|\]$/g, "")
    : "";
  if (!isLoopback(name)) {
    throw new HttpError(
      421,
      "UNKNOWN_HOST",
      "This service only answers to a loopback host name.",
    );
  }
}

async function handle(
  request: IncomingMessage,
  store: Store,
  config: ServerConfig,
): Promise<Reply> {
  assertLocalHost(request);
  const { origin } = request.headers;
  if (origin !== undefined && !config.allowedOrigins.includes(origin)) {
    throw new HttpError(
      403,
      "ORIGIN_NOT_ALLOWED",
      "This origin may not use the service.",
    );
  }
  const { method = "" } = request;
  if (method === "OPTIONS") {
    return { status: 204 };
  }
  const url = new URL(request.url ?? "/", "http://localhost");
  const matching = COMPILED.filter(({ pattern }) => pattern.test(url.pathname));
  if (matching.length === 0) {
    throw new HttpError(404, "NOT_FOUND", "There is no such resource.");
  }
  const route = matching.find((candidate) => candidate.method === method);
  if (route === undefined) {
    throw new HttpError(405, "METHOD_NOT_ALLOWED", `${method} is not allowed.`);
  }
  return route.handler({
    store,
    config,
    id: route.pattern.exec(url.pathname)?.groups?.id ?? "",
    query: url.searchParams,
    body:
      method === "POST" || method === "PUT"
        ? await readBody(request, config.maxBodyBytes)
        : {},
    headers: request.headers,
  });
}

function toHttpError(error: unknown, requestId: string): HttpError {
  if (error instanceof HttpError) {
    return error;
  }
  if (error instanceof StoreError) {
    return new HttpError(STORE_STATUS[error.code], error.code, error.message);
  }
  if (error instanceof ConfigurationError) {
    return new HttpError(
      422,
      "INVALID_SCENARIO",
      error.message,
      error.details.slice(0, 50),
    );
  }
  log("request-error", {
    request: requestId,
    message: error instanceof Error ? error.message : "Unknown error.",
  });
  return new HttpError(
    500,
    "INTERNAL_ERROR",
    `The service failed to answer. Request ID: ${requestId}.`,
  );
}

function respond(
  request: IncomingMessage,
  response: ServerResponse,
  config: ServerConfig,
  requestId: string,
  reply: Reply,
): void {
  const { origin } = request.headers;
  response.setHeader("x-request-id", requestId);
  response.setHeader("cache-control", "no-store");
  response.setHeader("x-content-type-options", "nosniff");
  response.setHeader("vary", "Origin");
  if (origin !== undefined && config.allowedOrigins.includes(origin)) {
    response.setHeader("access-control-allow-origin", origin);
    response.setHeader(
      "access-control-allow-methods",
      "GET, POST, PUT, DELETE",
    );
    response.setHeader(
      "access-control-allow-headers",
      "content-type, idempotency-key",
    );
    response.setHeader("access-control-max-age", "600");
  }
  if (!request.complete) {
    // Part of the body was not read, so the connection cannot be reused.
    response.setHeader("connection", "close");
  }
  response.statusCode = reply.status;
  if (reply.body === undefined) {
    response.end();
    return;
  }
  response.setHeader("content-type", "application/json; charset=utf-8");
  response.end(JSON.stringify(reply.body));
}

export function createApi(store: Store, config: ServerConfig): Server {
  const server = createServer((request, response) => {
    const requestId = randomUUID();
    const startedAt = performance.now();
    void handle(request, store, config)
      .catch((error: unknown): Reply => {
        const { status, code, message, details } = toHttpError(
          error,
          requestId,
        );
        return { status, body: { error: { code, message, details } } };
      })
      .then((reply) => {
        respond(request, response, config, requestId, reply);
        log("request", {
          request: requestId,
          method: request.method ?? "",
          path: (request.url ?? "").split("?")[0]?.slice(0, 200) ?? "",
          status: reply.status,
          ms: Math.round(performance.now() - startedAt),
        });
      });
  });
  server.maxConnections = 100;
  server.headersTimeout = 10_000;
  server.requestTimeout = 30_000;
  return server;
}
