import { IDBFactory } from "fake-indexeddb";
import {
  compareStrategies,
  createSimulation,
  digest,
  ENGINE_VERSION,
  parseSerialScenario,
  serialScenarioFromV1,
} from "@queueforge/sim-core";
import { beforeEach, describe, expect, it } from "vitest";

import {
  createRunJsonExport,
  createRunsCsvExport,
  createScenarioJsonExport,
} from "../src/features/persistence/exports";
import { IndexedDbQueueForgeRepository } from "../src/features/persistence/indexeddb-repository";
import type {
  SavedRunRecord,
  SavedScenarioRecord,
} from "../src/features/persistence/types";
import {
  assessReplayEligibility,
  verifyReplay,
} from "../src/features/replay/replay";
import fixture from "./fixtures/v1-records.json";

/** Written by the unmodified v1.0.0 release; see `generatedBy` in the file. */
const scenarios = fixture.scenarios as unknown as SavedScenarioRecord[];
const runs = fixture.runs as unknown as SavedRunRecord[];
const completed = runs.filter(({ summary }) => summary.isComplete);

let indexedDb: IDBFactory;
let repository: IndexedDbQueueForgeRepository;

function openDatabase(version?: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDb.open("queueforge", version);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readRaw(store: string): Promise<unknown[]> {
  const database = await openDatabase();
  const values = await new Promise<unknown[]>((resolve, reject) => {
    const request = database.transaction(store).objectStore(store).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  database.close();
  return values;
}

async function put(store: string, values: readonly unknown[]): Promise<void> {
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(store, "readwrite");
    values.forEach((value) => transaction.objectStore(store).put(value));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
  database.close();
}

beforeEach(async () => {
  indexedDb = new IDBFactory();
  repository = new IndexedDbQueueForgeRepository({ indexedDb });
  await repository.loadLibrary();
  await put("scenarios", scenarios);
  await put("runs", runs);
});

describe("version 1 records", () => {
  it("open without changes and without quarantine", async () => {
    const library = await repository.loadLibrary();
    expect(library.quarantined).toEqual([]);
    expect(new Set(library.scenarios)).toEqual(new Set(scenarios));
    expect(new Set(library.runs)).toEqual(new Set(runs));
  });

  it.each(completed.map((record) => [record.id, record] as const))(
    "replay to the saved digests: %s",
    (_, record) => {
      expect(assessReplayEligibility(record).status).toBe("VERIFIED");
      const simulation = createSimulation(record.config);
      const summary = simulation.runToCompletion();
      const snapshot = simulation.getSnapshot();
      expect(
        verifyReplay(record, summary, ENGINE_VERSION, snapshot),
      ).toMatchObject({ status: "VERIFIED", differences: [] });
      expect(summary.metrics).toEqual(record.summary.metrics);

      const [customer, ...others] = snapshot.customers;
      const altered = {
        ...snapshot,
        customers: [{ ...customer, orderPatienceMs: 1 }, ...others],
      } as typeof snapshot;
      const isLegacyHalf = record.engineRunId !== summary.runId;
      expect(
        verifyReplay(record, summary, ENGINE_VERSION, altered).status,
      ).toBe(isLegacyHalf ? "MISMATCH" : "VERIFIED");
    },
  );

  it("reproduce a saved comparison pair", () => {
    const pair = runs.filter(({ source }) => source.type === "COMPARISON");
    const [first] = pair;
    if (first === undefined) {
      throw new Error("Expected a comparison.");
    }
    // Version 1 ran both halves under the submitted scenario, here SEPT.
    const { fifo, septAging } = compareStrategies({
      ...first.config,
      kitchenStrategy: "SEPT_AGING",
    });
    expect(pair).toHaveLength(2);
    for (const { summary } of pair) {
      expect(summary).toEqual(summary.strategy === "FIFO" ? fifo : septAging);
    }
  });

  it("export byte for byte as version 1 did", () => {
    const { scenario, run } = fixture.exports;
    const saved = JSON.parse(scenario) as {
      exportedAt: string;
      record?: { id: string };
      id?: string;
    };
    const savedRun = JSON.parse(run) as {
      exportedAt: string;
      record: { id: string };
    };
    const matching = scenarios
      .map((record) => createScenarioJsonExport(record, saved.exportedAt))
      .filter(({ content }) => content === scenario);
    expect(matching).toHaveLength(1);
    const runRecord = runs.find(({ id }) => id === savedRun.record.id);
    if (runRecord === undefined) {
      throw new Error("Expected the exported run.");
    }
    expect(createRunJsonExport(runRecord, savedRun.exportedAt).content).toBe(
      run,
    );
    expect(createRunsCsvExport(runs).content.trim().split("\r\n")).toHaveLength(
      runs.length + 1,
    );
  });
});

describe("moving to version 2", () => {
  it("converts a copy and leaves the record alone", () => {
    for (const record of scenarios) {
      const before = digest(record);
      const converted = serialScenarioFromV1(record.config);
      expect(parseSerialScenario(converted)).toEqual(converted);
      expect(converted.stages.map(({ capacity }) => capacity)).toEqual([
        record.config.resources.orderStations,
        record.config.resources.kitchenWorkers,
        record.config.resources.pickupStations,
      ]);
      expect(digest(record)).toBe(before);
    }
  });

  it("never replays a run from another engine or schema", () => {
    const [record] = completed;
    if (record === undefined) {
      throw new Error("Expected a completed run.");
    }
    const other = { ...record, engineVersion: "2.0.0" };
    const newer = {
      ...record,
      config: { ...record.config, schemaVersion: 2 },
    } as unknown as SavedRunRecord;
    expect(assessReplayEligibility(other).status).toBe("INCOMPATIBLE");
    expect(assessReplayEligibility(newer).status).toBe("INCOMPATIBLE");
  });

  it("keeps the stored bytes and database version that version 1 needs", async () => {
    const before = [await readRaw("scenarios"), await readRaw("runs")];
    await repository.loadLibrary();
    await repository.getRun(runs[0]?.id ?? "");
    expect([await readRaw("scenarios"), await readRaw("runs")]).toEqual(before);
    // Version 1 opens the database with version 1, and a browser refuses that
    // once a newer version exists. Version 2 data needs its own database.
    const database = await openDatabase(1);
    expect(database.version).toBe(1);
    database.close();
  });

  it("quarantines newer records and keeps them for the version that wrote them", async () => {
    const future = {
      ...runs[0],
      id: "future",
      resultKey: "qf-future",
      recordVersion: 2,
    };
    await put("runs", [future]);
    const library = await repository.loadLibrary();
    expect(library.runs).toHaveLength(runs.length);
    expect(library.quarantined).toMatchObject([
      { key: "future", reason: "UNSUPPORTED_VERSION", raw: future },
    ]);
    expect(await readRaw("runs")).toContainEqual(future);
  });
});
