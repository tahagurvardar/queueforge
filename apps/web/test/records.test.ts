import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";

import {
  RECORD_LIMITS,
  RecordDatabase,
} from "../src/features/records/database";
import {
  experimentCsv,
  experimentFile,
  readExportFile,
  scenarioFile,
} from "../src/features/records/files";
import {
  newRecordId,
  readRecord,
  sealRecord,
  type ScenarioRecord,
} from "../src/features/records/records";
import { experiment, support } from "./studio-fixtures";

const scenarioRecord = (savedAt = "2026-01-01T00:00:00.000Z"): ScenarioRecord =>
  sealRecord<"scenarios">({
    id: newRecordId("scenarios"),
    savedAt,
    scenario: support,
  });

async function writeRaw(store: string, value: unknown): Promise<void> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("queueforge-studio");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(store, "readwrite");
    transaction.objectStore(store).put(value);
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
  database.close();
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

describe("record store", () => {
  it("returns saved records, newest first, after reopening", async () => {
    const database = new RecordDatabase();
    const older = scenarioRecord("2026-01-01T00:00:00.000Z");
    const newer = scenarioRecord("2026-01-02T00:00:00.000Z");
    const saved = sealRecord<"experiments">({
      id: newRecordId("experiments"),
      savedAt: newer.savedAt,
      source: "BROWSER",
      ...experiment(),
    });
    await database.put("scenarios", older);
    await database.put("scenarios", newer);
    await database.put("experiments", saved);
    database.close();

    const records = await new RecordDatabase().load();
    expect(records.scenarios).toEqual([newer, older]);
    expect(records.experiments).toEqual([saved]);
    expect(records.unreadable).toEqual([]);
  });

  it("sets damaged and newer records aside without changing them", async () => {
    const database = new RecordDatabase();
    const good = scenarioRecord();
    await database.put("scenarios", good);
    const damaged = {
      ...scenarioRecord(),
      scenario: { ...support, name: "Altered" },
    };
    const newer = { id: "s2-newer", recordVersion: 2, content: "unknown" };
    await writeRaw("scenarios", damaged);
    await writeRaw("scenarios", newer);

    const records = await database.load();
    expect(records.scenarios).toEqual([good]);
    expect(
      new Map(records.unreadable.map(({ key, reason }) => [key, reason])),
    ).toEqual(
      new Map([
        [damaged.id, "DAMAGED"],
        ["s2-newer", "NEWER_VERSION"],
      ]),
    );
    expect(records.unreadable.map(({ raw }) => raw)).toEqual(
      expect.arrayContaining([damaged, newer]),
    );
    await database.remove("scenarios", damaged.id);
    expect((await database.load()).unreadable).toHaveLength(1);
  });

  it("stops at the limit, but still replaces a record", async () => {
    const database = new RecordDatabase();
    const first = scenarioRecord();
    await database.put("scenarios", first);
    for (let count = 1; count < RECORD_LIMITS.scenarios; count += 1) {
      await writeRaw("scenarios", { id: `filler-${count}` });
    }
    await expect(database.put("scenarios", scenarioRecord())).rejects.toThrow(
      /already holds 100 scenarios/,
    );
    await expect(database.put("scenarios", first)).resolves.toBeUndefined();
  });

  it("explains a database from a newer version", async () => {
    await new Promise<void>((resolve) => {
      const request = indexedDB.open("queueforge-studio", 9);
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
    });
    await expect(new RecordDatabase().load()).rejects.toThrow(
      /newer QueueForge version/,
    );
  });

  it("does not accept a record stored under another key", () => {
    const record = scenarioRecord();
    expect(readRecord("scenarios", record.id, record)).toBe(record);
    expect(readRecord("scenarios", "other", record)).toMatchObject({
      reason: "DAMAGED",
    });
  });
});

describe("files", () => {
  const data = experiment();
  const blob = (content: string): Blob => new Blob([content]);

  it("imports what it exported", async () => {
    await expect(
      readExportFile(blob(scenarioFile(support).content)),
    ).resolves.toEqual({ kind: "queueforge-scenario", scenario: support });
    await expect(
      readExportFile(blob(experimentFile(data).content)),
    ).resolves.toEqual({
      kind: "queueforge-experiment",
      spec: data.spec,
      result: { replications: data.replications, report: data.report },
    });
  });

  it("explains invalid, oversized and unsupported files", async () => {
    await expect(readExportFile(blob("{"))).rejects.toThrow("not valid JSON");
    await expect(readExportFile(blob("[]"))).rejects.toThrow(
      "not a QueueForge export file",
    );
    await expect(
      readExportFile(blob(" ".repeat(8 * 1_024 * 1_024 + 1))),
    ).rejects.toThrow("larger than 8 MB");
    const file = JSON.parse(scenarioFile(support).content) as object;
    await expect(
      readExportFile(blob(JSON.stringify({ ...file, exportVersion: 1 }))),
    ).rejects.toThrow("Only export version 2");
    await expect(
      readExportFile(
        blob(JSON.stringify({ ...file, scenario: { ...support, stages: [] } })),
      ),
    ).rejects.toThrow(/invalid content: stages/);
  });

  it("writes one safe CSV row per replication and variant", () => {
    const { content } = experimentCsv(
      experiment({ name: '=HYPERLINK("http://example.test")' }),
    );
    const rows = content.trimEnd().split("\r\n");
    expect(rows).toHaveLength(1 + 6 * 2);
    expect(rows[0]).toContain("synthetic");
    for (const row of rows.slice(1)) {
      expect(row.startsWith(`"'=HYPERLINK(""http`)).toBe(true);
    }
  });
});
