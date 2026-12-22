import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { runSweepBatch, SWEEP_BATCH, SWEEP_SIZE } from "./v1-sweep.js";

const path = fileURLToPath(new URL("./v1-sweep.json", import.meta.url));
const batches = Array.from(
  { length: SWEEP_SIZE / SWEEP_BATCH },
  (_, index) => index,
);

if (!existsSync(path) && process.env.QUEUEFORGE_FREEZE_GOLDEN === "1") {
  writeFileSync(
    path,
    `${JSON.stringify(
      batches.map((batch) => runSweepBatch(batch).digest),
      null,
      2,
    )}\n`,
  );
}

const golden = JSON.parse(readFileSync(path, "utf8")) as readonly string[];

describe(`V1 correctness sweep over ${SWEEP_SIZE} random scenarios`, () => {
  it.each(batches)(
    "batch %i holds every property and matches V1",
    { timeout: 60_000 },
    (batch) => {
      const result = runSweepBatch(batch);
      expect(result.violations).toEqual([]);
      expect(result.digest).toBe(golden[batch]);
    },
  );
});
