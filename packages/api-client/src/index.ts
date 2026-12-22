import type {
  ExperimentFile,
  ExperimentReport,
  ExperimentSpec,
  ReplicationResult,
  SerialScenario,
} from "@queueforge/sim-core";

export type JobState =
  "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED" | "CANCELLED" | "DEAD";

export type JobOrigin = "COMPUTED" | "IMPORTED";

export interface JobView {
  readonly id: string;
  readonly experimentId: string;
  readonly state: JobState;
  readonly origin: JobOrigin;
  readonly attempts: number;
  readonly maxAttempts: number;
  readonly completed: number;
  readonly total: number;
  readonly cancelRequested: boolean;
  readonly error: { readonly code: string; readonly message: string } | null;
  readonly createdAt: string;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
}

export interface JobEventView {
  readonly at: string;
  readonly type: string;
  readonly detail: Readonly<Record<string, unknown>>;
}

export interface ScenarioView {
  readonly id: string;
  readonly revision: number;
  readonly scenario: SerialScenario;
  readonly digest: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ExperimentSummaryView {
  readonly id: string;
  readonly name: string;
  readonly replications: number;
  readonly variants: number;
  readonly digest: string;
  readonly createdAt: string;
  readonly latestJob: JobView | null;
}

export interface ExperimentView extends ExperimentSummaryView {
  readonly spec: ExperimentSpec;
}

export interface JobResultView {
  readonly job: JobView;
  readonly report: ExperimentReport;
  readonly replications: readonly ReplicationResult[];
}

export interface Page<T> {
  readonly items: readonly T[];
  /** Pass as `before` for the next page. */
  readonly next: string | null;
}

export interface ServiceInfo {
  readonly apiVersion: 1;
  readonly engineVersion: string;
  readonly limits: {
    readonly maxBodyBytes: number;
    readonly maxActiveJobs: number;
    readonly maxWork: number;
  };
}

export interface Readiness {
  readonly status: "ready" | "unavailable";
  readonly schemaVersion: number;
  /** Worker processes seen recently. Without one, jobs stay queued. */
  readonly liveWorkers: number;
}

export interface ServiceMetrics {
  readonly jobs: Readonly<Record<JobState, number>>;
  /** How long the job at the front of the queue has been ready to run. */
  readonly oldestWaitingMs: number | null;
  readonly liveWorkers: number;
  /** Attempts that ended with an error, and attempts whose worker was lost. */
  readonly failedAttempts: number;
  readonly lostAttempts: number;
  /** The latest jobs that the service computed to the end, at most 100. */
  readonly recent: {
    readonly jobs: number;
    readonly medianQueuedMs: number | null;
    readonly medianRunMs: number | null;
  };
}

export class ApiError extends Error {
  public constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details: readonly string[] = [],
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface PageOptions {
  readonly limit?: number;
  readonly before?: string;
}

export class QueueForgeClient {
  public constructor(
    private readonly baseUrl: string,
    private readonly send: typeof fetch = (...input) => fetch(...input),
  ) {}

  public info(): Promise<ServiceInfo> {
    return this.request("GET", "/v1");
  }

  public ready(): Promise<Readiness> {
    return this.request("GET", "/ready");
  }

  public metrics(): Promise<ServiceMetrics> {
    return this.request("GET", "/v1/metrics");
  }

  public listScenarios(options?: PageOptions): Promise<Page<ScenarioView>> {
    return this.request("GET", `/v1/scenarios${query(options)}`);
  }

  public createScenario(scenario: SerialScenario): Promise<ScenarioView> {
    return this.request("POST", "/v1/scenarios", { scenario });
  }

  public getScenario(id: string): Promise<ScenarioView> {
    return this.request("GET", `/v1/scenarios/${encodeURIComponent(id)}`);
  }

  public updateScenario(
    id: string,
    revision: number,
    scenario: SerialScenario,
  ): Promise<ScenarioView> {
    return this.request("PUT", `/v1/scenarios/${encodeURIComponent(id)}`, {
      revision,
      scenario,
    });
  }

  public deleteScenario(id: string): Promise<void> {
    return this.request("DELETE", `/v1/scenarios/${encodeURIComponent(id)}`);
  }

  public listExperiments(
    options?: PageOptions,
  ): Promise<Page<ExperimentSummaryView>> {
    return this.request("GET", `/v1/experiments${query(options)}`);
  }

  public createExperiment(spec: ExperimentSpec): Promise<ExperimentView> {
    return this.request("POST", "/v1/experiments", { spec });
  }

  public getExperiment(id: string): Promise<ExperimentView> {
    return this.request("GET", `/v1/experiments/${encodeURIComponent(id)}`);
  }

  public deleteExperiment(id: string): Promise<void> {
    return this.request("DELETE", `/v1/experiments/${encodeURIComponent(id)}`);
  }

  public exportExperiment(id: string): Promise<ExperimentFile> {
    return this.request(
      "GET",
      `/v1/experiments/${encodeURIComponent(id)}/export`,
    );
  }

  public importExperiment(file: unknown): Promise<ExperimentView> {
    return this.request("POST", "/v1/imports", file);
  }

  /** Repeating a call with the same key returns the job it created first. */
  public submitJob(
    experimentId: string,
    idempotencyKey: string,
  ): Promise<JobView> {
    return this.request(
      "POST",
      `/v1/experiments/${encodeURIComponent(experimentId)}/jobs`,
      {},
      { "idempotency-key": idempotencyKey },
    );
  }

  public listJobs(options?: PageOptions): Promise<Page<JobView>> {
    return this.request("GET", `/v1/jobs${query(options)}`);
  }

  public getJob(id: string): Promise<JobView> {
    return this.request("GET", `/v1/jobs/${encodeURIComponent(id)}`);
  }

  public cancelJob(id: string): Promise<JobView> {
    return this.request(
      "POST",
      `/v1/jobs/${encodeURIComponent(id)}/cancel`,
      {},
    );
  }

  public getResult(id: string): Promise<JobResultView> {
    return this.request("GET", `/v1/jobs/${encodeURIComponent(id)}/result`);
  }

  public getJobEvents(id: string): Promise<Page<JobEventView>> {
    return this.request("GET", `/v1/jobs/${encodeURIComponent(id)}/events`);
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<T> {
    const response = await this.send(`${this.baseUrl}${path}`, {
      method,
      headers: {
        ...headers,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (response.status === 204) {
      return undefined as T;
    }
    const payload = (await response.json().catch(() => null)) as {
      error?: { code: string; message: string; details?: string[] };
    } | null;
    if (!response.ok) {
      throw new ApiError(
        response.status,
        payload?.error?.code ?? "UNKNOWN",
        payload?.error?.message ?? "The service returned an unreadable error.",
        payload?.error?.details,
      );
    }
    return payload as T;
  }
}

function query(options: PageOptions = {}): string {
  const parameters = new URLSearchParams();
  if (options.limit !== undefined) {
    parameters.set("limit", String(options.limit));
  }
  if (options.before !== undefined) {
    parameters.set("before", options.before);
  }
  const text = parameters.toString();
  return text === "" ? "" : `?${text}`;
}
