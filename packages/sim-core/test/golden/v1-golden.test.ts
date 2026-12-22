import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { ENGINE_VERSION } from "../../src/index.js";
import { computeGolden, type GoldenRecord } from "./v1-cases.js";

const path = fileURLToPath(new URL("./v1-golden.json", import.meta.url));

/**
 * The file was generated once from the untouched v1.0.0 engine. It is never
 * regenerated: a difference means saved V1 runs would no longer replay, so the
 * change belongs in a new engine version instead.
 */
if (!existsSync(path) && process.env.QUEUEFORGE_FREEZE_GOLDEN === "1") {
  writeFileSync(
    path,
    `${JSON.stringify({ engineVersion: ENGINE_VERSION, records: computeGolden() }, null, 2)}\n`,
  );
}

const golden = JSON.parse(readFileSync(path, "utf8")) as {
  readonly engineVersion: string;
  readonly records: Readonly<Record<string, GoldenRecord>>;
};

describe("frozen V1 engine output", () => {
  const actual = computeGolden();

  it("covers the same cases and engine version", () => {
    expect(ENGINE_VERSION).toBe(golden.engineVersion);
    expect(Object.keys(actual)).toEqual(Object.keys(golden.records));
  });

  it.each(Object.keys(golden.records))("%s", (name) => {
    expect(actual[name]).toEqual(golden.records[name]);
  });
});
