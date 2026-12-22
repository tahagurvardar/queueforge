import {
  copyFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openDatabase } from "../src/database.js";
import { backup, restore } from "../src/maintenance.js";
import { SqliteStore } from "../src/store.js";
import { experiment, temporaryDirectory } from "./fixtures.js";

let directory: ReturnType<typeof temporaryDirectory>;
let copy: string;

beforeEach(() => {
  directory = temporaryDirectory();
  copy = join(directory.path, "backups", "copy.db");
});

afterEach(() => directory.remove());

async function names(): Promise<readonly string[]> {
  const store = new SqliteStore(openDatabase(directory.database));
  const { items } = await store.listExperiments({ limit: 10, before: null });
  store.close();
  return items.map(({ name }) => name).sort();
}

describe("backup and restore", () => {
  it("copies a database in use and brings it back", async () => {
    const store = new SqliteStore(openDatabase(directory.database));
    await store.createExperiment(experiment({ name: "First" }), 10);
    await backup(directory.database, copy);
    await store.createExperiment(experiment({ name: "Second" }), 10);
    expect(readdirSync(join(directory.path, "backups"))).toEqual(["copy.db"]);

    expect(() => restore(copy, directory.database)).toThrow(
      /service is running/,
    );
    store.close();
    expect(await names()).toEqual(["First", "Second"]);

    const kept = restore(copy, directory.database);
    expect(await names()).toEqual(["First"]);
    // The replaced data still exists and can be restored in turn.
    expect(restore(kept ?? "", directory.database)).not.toBe(kept);
    expect(await names()).toEqual(["First", "Second"]);
  });

  it("restores over a damaged database and keeps the damaged file", async () => {
    const store = new SqliteStore(openDatabase(directory.database));
    await store.createExperiment(experiment({ name: "First" }), 10);
    await backup(directory.database, copy);
    store.close();
    writeFileSync(directory.database, "damaged ".repeat(1_000));
    const kept = restore(copy, directory.database);
    expect(await names()).toEqual(["First"]);
    expect(readFileSync(kept ?? "", "utf8")).toContain("damaged");
  });

  it("changes nothing when a file cannot be used", async () => {
    openDatabase(directory.database).close();
    const before = readFileSync(directory.database);
    writeFileSync(join(directory.path, "text.db"), "no database");
    expect(() =>
      restore(join(directory.path, "text.db"), directory.database),
    ).toThrow(/cannot be used/);
    expect(() =>
      restore(join(directory.path, "missing.db"), directory.database),
    ).toThrow(/does not exist/);
    copyFileSync(directory.database, join(directory.path, "taken.db"));
    await expect(
      backup(directory.database, join(directory.path, "taken.db")),
    ).rejects.toThrow(/already exists/);
    expect(readFileSync(directory.database)).toEqual(before);
    expect(existsSync(copy)).toBe(false);
  });
});
