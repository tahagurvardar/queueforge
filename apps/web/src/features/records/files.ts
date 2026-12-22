import {
  EXPORT_VERSION,
  ConfigurationError,
  digest,
  MAX_EXPORT_BYTES,
  parseExportFile,
  parseSerialScenario,
  type ExperimentFile,
  type ExperimentReport,
  type ExperimentSpec,
  type ReplicationResult,
  type ScenarioFile,
  type SerialResult,
  type SerialScenario,
} from "@queueforge/sim-core";

import {
  escapeCsvCell,
  safeFilenamePart,
  type DownloadableExport,
} from "@/features/persistence/exports";

import type { RunRecord, UnreadableRecord } from "./records";

const json = (name: string, value: unknown): DownloadableExport => ({
  filename: name,
  mimeType: "application/json;charset=utf-8",
  content: `${JSON.stringify(value)}\n`,
});

const now = (): string => new Date().toISOString();

export function scenarioFile(scenario: SerialScenario): DownloadableExport {
  return json(`${safeFilenamePart(scenario.name)}-scenario.json`, {
    kind: "queueforge-scenario",
    exportVersion: EXPORT_VERSION,
    exportedAt: now(),
    scenario,
  } satisfies ScenarioFile);
}

export function runFile(record: RunRecord): DownloadableExport {
  return json(`${safeFilenamePart(record.scenario.name)}-run.json`, {
    kind: "queueforge-run",
    exportVersion: EXPORT_VERSION,
    exportedAt: now(),
    synthetic: true,
    scenario: record.scenario,
    result: record.result,
  });
}

export function unreadableFile(record: UnreadableRecord): DownloadableExport {
  return json(`${safeFilenamePart(record.key)}-raw.json`, record.raw);
}

export interface ExperimentData {
  readonly spec: ExperimentSpec;
  readonly replications: readonly ReplicationResult[];
  readonly report: ExperimentReport;
}

export function experimentFile({
  spec,
  replications,
  report,
}: ExperimentData): DownloadableExport {
  return json(`${safeFilenamePart(spec.name)}-experiment.json`, {
    kind: "queueforge-experiment",
    exportVersion: EXPORT_VERSION,
    exportedAt: now(),
    spec,
    result: { replications, report },
  } satisfies ExperimentFile);
}

/** One row per replication and variant. Cells cannot start a formula. */
export function experimentCsv({
  spec,
  replications,
  report,
}: ExperimentData): DownloadableExport {
  const header = [
    "experiment",
    "synthetic",
    "replication",
    "seed",
    "variant",
    "finished",
    "event_digest",
    ...report.metrics.map(({ id, unit }) => `${id} (${unit})`),
  ];
  const rows = replications.flatMap(({ index, seed, runs }) =>
    runs.map((run, variant) => [
      spec.name,
      true,
      index + 1,
      seed,
      spec.variants[variant]?.name ?? run.variantId,
      run.complete,
      run.eventDigest,
      ...report.metrics.map(({ id }) => run.metrics[id] ?? null),
    ]),
  );
  return {
    filename: `${safeFilenamePart(spec.name)}-replications.csv`,
    mimeType: "text/csv;charset=utf-8",
    content: `${[header, ...rows].map((row) => row.map(escapeCsvCell).join(",")).join("\r\n")}\r\n`,
  };
}

/** A run as its file claims it. Only a new run can confirm the result. */
export interface RunFile {
  readonly kind: "queueforge-run";
  readonly scenario: SerialScenario;
  readonly result: unknown;
}

function parseRunFile(input: unknown): RunFile | null {
  const file = (input ?? {}) as Partial<RunFile> & { exportVersion?: unknown };
  if (file.kind !== "queueforge-run") {
    return null;
  }
  if (file.exportVersion !== EXPORT_VERSION) {
    throw new Error(`Only export version ${EXPORT_VERSION} is supported.`);
  }
  return {
    kind: file.kind,
    scenario: parseSerialScenario(file.scenario),
    result: file.result,
  };
}

/** Whether a run gave what its file says. */
export const confirmsRun = (file: RunFile, result: SerialResult): boolean =>
  digest(JSON.parse(JSON.stringify(result))) === digest(file.result ?? null);

/** Reads a file that someone chose. Every problem becomes one clear message. */
export async function readExportFile(
  file: Blob,
): Promise<ReturnType<typeof parseExportFile> | RunFile> {
  if (file.size > MAX_EXPORT_BYTES) {
    throw new Error(
      `The file is larger than ${MAX_EXPORT_BYTES / 1_024 / 1_024} MB, which no QueueForge export reaches.`,
    );
  }
  let input: unknown;
  try {
    input = JSON.parse(await file.text());
  } catch {
    throw new Error("The file is not valid JSON.");
  }
  try {
    return parseRunFile(input) ?? parseExportFile(input);
  } catch (error) {
    if (error instanceof ConfigurationError) {
      const [first = "", ...others] = error.details;
      throw new Error(
        `The file has invalid content: ${first}${others.length === 0 ? "" : ` There are ${others.length} more problems.`}`,
      );
    }
    throw error;
  }
}
