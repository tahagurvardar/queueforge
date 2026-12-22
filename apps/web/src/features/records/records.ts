import {
  digest,
  parseExperimentSpec,
  parseSerialScenario,
  SERIAL_ENGINE_VERSION,
  type ExperimentReport,
  type ExperimentSpec,
  type ReplicationResult,
  type SerialResult,
  type SerialScenario,
} from "@queueforge/sim-core";

export const RECORD_VERSION = 1;

export type StoreName = "scenarios" | "runs" | "experiments";

interface BaseRecord {
  readonly recordVersion: typeof RECORD_VERSION;
  readonly id: string;
  readonly savedAt: string;
  /** Digest of all other fields. Finds damage, not manipulation. */
  readonly digest: string;
}

export interface ScenarioRecord extends BaseRecord {
  readonly scenario: SerialScenario;
}

export interface RunRecord extends BaseRecord {
  readonly scenario: SerialScenario;
  readonly result: SerialResult;
}

/** Which computer did the work. Imported results are not verified here. */
export type ExperimentSource = "BROWSER" | "SERVICE" | "IMPORTED";

export interface ExperimentRecord extends BaseRecord {
  readonly source: ExperimentSource;
  readonly spec: ExperimentSpec;
  readonly replications: readonly ReplicationResult[];
  readonly report: ExperimentReport;
}

export interface RecordTypes {
  readonly scenarios: ScenarioRecord;
  readonly runs: RunRecord;
  readonly experiments: ExperimentRecord;
}

/** A stored entry that this version cannot read. It is never changed. */
export interface UnreadableRecord {
  readonly store: StoreName;
  readonly key: string;
  readonly reason: "NEWER_VERSION" | "DAMAGED";
  readonly raw: unknown;
}

const PREFIX: Readonly<Record<StoreName, string>> = {
  scenarios: "s2",
  runs: "r2",
  experiments: "e2",
};

export function newRecordId(store: StoreName): string {
  return `${PREFIX[store]}-${crypto.randomUUID()}`;
}

export const isRunRecordId = (id: string): boolean =>
  id.startsWith(`${PREFIX.runs}-`);

export function sealRecord<Name extends StoreName>(
  content: Omit<RecordTypes[Name], "digest" | "recordVersion">,
): RecordTypes[Name] {
  const record = { ...content, recordVersion: RECORD_VERSION };
  return {
    ...record,
    digest: digest(record),
  } as unknown as RecordTypes[Name];
}

/** Checks a stored entry completely before any page sees it. */
export function readRecord<Name extends StoreName>(
  store: Name,
  key: string,
  raw: unknown,
): RecordTypes[Name] | UnreadableRecord {
  const unreadable = (
    reason: UnreadableRecord["reason"],
  ): UnreadableRecord => ({ store, key, reason, raw });
  const record = (raw ?? {}) as Partial<ExperimentRecord & RunRecord>;
  if (
    typeof record.recordVersion === "number" &&
    record.recordVersion > RECORD_VERSION
  ) {
    return unreadable("NEWER_VERSION");
  }
  try {
    const { digest: stored, ...content } = record;
    if (record.id !== key || stored !== digest(content)) {
      return unreadable("DAMAGED");
    }
    if (store === "experiments") {
      parseExperimentSpec(record.spec);
      if (record.report?.engineVersion !== SERIAL_ENGINE_VERSION) {
        return unreadable("NEWER_VERSION");
      }
    } else {
      parseSerialScenario(record.scenario);
    }
    return raw as RecordTypes[Name];
  } catch {
    return unreadable("DAMAGED");
  }
}

export const isUnreadable = (
  record: RecordTypes[StoreName] | UnreadableRecord,
): record is UnreadableRecord => "reason" in record;
