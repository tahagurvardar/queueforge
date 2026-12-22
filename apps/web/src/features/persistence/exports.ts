import { stableStringify } from "@queueforge/sim-core";

import { EXPORT_FORMAT_VERSION } from "./constants";
import type {
  QuarantinedRecord,
  SavedRunRecord,
  SavedScenarioRecord,
} from "./types";
import {
  validateSavedRunRecord,
  validateSavedScenarioRecord,
} from "./validation";

export const MAX_EXPORT_BYTES = 2 * 1024 * 1024;

export interface DownloadableExport {
  readonly filename: string;
  readonly mimeType: string;
  readonly content: string;
}

export class ExportError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "ExportError";
  }
}

function readableStableJson(value: unknown): string {
  return `${JSON.stringify(JSON.parse(stableStringify(value)), null, 2)}\n`;
}

function assertExportSize(content: string): void {
  if (new TextEncoder().encode(content).byteLength > MAX_EXPORT_BYTES) {
    throw new ExportError("The export exceeds QueueForge's 2 MB safety limit.");
  }
}

export function safeFilenamePart(value: string): string {
  const safe = value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72);
  return safe.length === 0 ? "queueforge" : safe;
}

export function createScenarioJsonExport(
  recordInput: SavedScenarioRecord,
  exportedAt = new Date().toISOString(),
): DownloadableExport {
  const record = validateSavedScenarioRecord(recordInput);
  const content = readableStableJson({
    kind: "queueforge-scenario",
    exportVersion: EXPORT_FORMAT_VERSION,
    exportedAt,
    recordVersion: record.recordVersion,
    recordId: record.id,
    configDigest: record.configDigest,
    config: record.config,
  });
  assertExportSize(content);
  return {
    filename: `${safeFilenamePart(record.config.name)}-scenario.json`,
    mimeType: "application/json;charset=utf-8",
    content,
  };
}

export function createRunJsonExport(
  recordInput: SavedRunRecord,
  exportedAt = new Date().toISOString(),
): DownloadableExport {
  const record = validateSavedRunRecord(recordInput);
  const content = readableStableJson({
    kind: "queueforge-run",
    exportVersion: EXPORT_FORMAT_VERSION,
    exportedAt,
    record,
  });
  assertExportSize(content);
  return {
    filename: `${safeFilenamePart(record.config.name)}-${record.summary.strategy.toLowerCase()}-run.json`,
    mimeType: "application/json;charset=utf-8",
    content,
  };
}

/** Exports the stored value as it is, without the checks that it failed. */
export function createQuarantinedJsonExport(
  record: QuarantinedRecord,
  exportedAt = new Date().toISOString(),
): DownloadableExport {
  let content: string;
  try {
    content = `${JSON.stringify(
      {
        kind: "queueforge-quarantined-record",
        exportVersion: EXPORT_FORMAT_VERSION,
        exportedAt,
        store: record.store,
        key: record.key,
        reason: record.reason,
        raw: record.raw,
      },
      null,
      2,
    )}\n`;
  } catch {
    throw new ExportError("This record holds data that JSON cannot represent.");
  }
  return {
    filename: `${safeFilenamePart(String(record.key))}-quarantined.json`,
    mimeType: "application/json;charset=utf-8",
    content,
  };
}

const RUN_CSV_HEADERS = [
  "record_id",
  "saved_at",
  "scenario_name",
  "source_type",
  "comparison_group_id",
  "config_digest",
  "engine_run_id",
  "engine_version",
  "strategy",
  "status",
  "termination_reason",
  "is_complete",
  "simulated_duration_ms",
  "workload_digest",
  "operational_event_digest",
  "final_state_digest",
  "processed_scheduled_events",
  "emitted_event_count",
  "arrived_customers",
  "completed_customers",
  "abandoned_customers",
  "abandonment_rate",
  "throughput_per_hour",
  "order_wait_mean_ms",
  "order_wait_maximum_ms",
  "order_wait_p95_ms",
  "kitchen_wait_mean_ms",
  "kitchen_wait_maximum_ms",
  "kitchen_wait_p95_ms",
  "pickup_wait_mean_ms",
  "pickup_wait_maximum_ms",
  "pickup_wait_p95_ms",
  "preparation_duration_mean_ms",
  "preparation_duration_maximum_ms",
  "preparation_duration_p95_ms",
  "lead_time_mean_ms",
  "lead_time_maximum_ms",
  "lead_time_p95_ms",
  "ordering_queue_average",
  "ordering_queue_maximum",
  "kitchen_queue_average",
  "kitchen_queue_maximum",
  "pickup_queue_average",
  "pickup_queue_maximum",
  "order_station_utilisation",
  "kitchen_worker_utilisation",
  "pickup_station_utilisation",
  "bottleneck_candidate",
] as const;

function protectFormula(value: string | number | boolean | null): string {
  const text = value === null ? "" : String(value);
  return typeof value === "string" && /^\s*[=+\-@]/.test(text)
    ? `'${text}`
    : text;
}

export function escapeCsvCell(value: string | number | boolean | null): string {
  const text = protectFormula(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function runCsvRow(
  recordInput: SavedRunRecord,
): readonly (string | number | boolean | null)[] {
  const record = validateSavedRunRecord(recordInput);
  const metrics = record.summary.metrics;
  return [
    record.id,
    record.savedAt,
    record.config.name,
    record.source.type,
    record.comparisonGroupId,
    record.configDigest,
    record.engineRunId,
    record.engineVersion,
    record.summary.strategy,
    record.summary.status,
    record.summary.terminationReason,
    record.summary.isComplete,
    record.summary.simulatedDurationMs,
    record.summary.workloadDigest,
    record.summary.operationalEventDigest,
    record.summary.finalStateDigest,
    record.summary.processedScheduledEvents,
    record.summary.emittedEventCount,
    metrics.arrivedCustomers,
    metrics.completedCustomers,
    metrics.abandonedCustomers,
    metrics.abandonmentRate,
    metrics.throughputPerHour,
    metrics.orderWait.meanMs,
    metrics.orderWait.maximumMs,
    metrics.orderWait.p95Ms,
    metrics.kitchenWait.meanMs,
    metrics.kitchenWait.maximumMs,
    metrics.kitchenWait.p95Ms,
    metrics.pickupWait.meanMs,
    metrics.pickupWait.maximumMs,
    metrics.pickupWait.p95Ms,
    metrics.preparationDuration.meanMs,
    metrics.preparationDuration.maximumMs,
    metrics.preparationDuration.p95Ms,
    metrics.leadTime.meanMs,
    metrics.leadTime.maximumMs,
    metrics.leadTime.p95Ms,
    metrics.queue.ordering.averageLength,
    metrics.queue.ordering.maximumLength,
    metrics.queue.kitchen.averageLength,
    metrics.queue.kitchen.maximumLength,
    metrics.queue.pickup.averageLength,
    metrics.queue.pickup.maximumLength,
    metrics.utilisation.ORDER_STATION,
    metrics.utilisation.KITCHEN_WORKER,
    metrics.utilisation.PICKUP_STATION,
    metrics.bottleneckCandidate,
  ];
}

export function createRunsCsvExport(
  recordsInput: readonly SavedRunRecord[],
): DownloadableExport {
  const rows = recordsInput.map(runCsvRow);
  const content = [
    RUN_CSV_HEADERS.map(escapeCsvCell).join(","),
    ...rows.map((row) => row.map(escapeCsvCell).join(",")),
  ].join("\r\n");
  const completeContent = `${content}\r\n`;
  assertExportSize(completeContent);
  return {
    filename:
      recordsInput.length === 1
        ? `${safeFilenamePart(recordsInput[0]?.config.name ?? "queueforge")}-run.csv`
        : "queueforge-runs.csv",
    mimeType: "text/csv;charset=utf-8",
    content: completeContent,
  };
}

export function downloadExport(file: DownloadableExport): void {
  const blob = new Blob([file.content], { type: file.mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  try {
    anchor.href = url;
    anchor.download = file.filename;
    anchor.hidden = true;
    document.body.append(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    URL.revokeObjectURL(url);
  }
}
