import type { MetricComparison, MetricDefinition } from "@queueforge/sim-core";
import { describe, expect, it } from "vitest";

import { readOneId } from "../src/config/query";
import { niceTicks } from "../src/features/experiments/charts";
import {
  describeChanges,
  describeComparison,
  effectOf,
  relativeChange,
} from "../src/features/experiments/conclusions";
import { parseServiceAddress } from "../src/features/service/service-provider";
import {
  formatClock,
  formatDifference,
  formatDuration,
  formatMetric,
} from "../src/lib/format";
import { support } from "./studio-fixtures";

const wait: MetricDefinition = {
  id: "wait",
  name: "Mean wait",
  unit: "ms",
  better: "LOWER",
} as MetricDefinition;
const names = { baseline: "Now", candidate: "Two more" };

const comparison = (
  lower: number,
  mean: number,
  upper: number,
): MetricComparison =>
  ({
    metricId: "wait",
    verdict: lower > 0 ? "HIGHER" : upper < 0 ? "LOWER" : "INCONCLUSIVE",
    difference: { status: "OK", lower, mean, upper, confidence: 0.95 },
  }) as unknown as MetricComparison;

describe("conclusions", () => {
  it("states a clear difference with one unit and one direction", () => {
    const lower = comparison(-150_000, -110_000, -80_000);
    expect(effectOf(wait, lower)).toBe("BETTER");
    expect(describeComparison(wait, lower, names)).toBe(
      'With "Two more", mean wait is 1.8 min lower on average than with "Now". The 95% interval runs from 1.3 min to 2.5 min lower.',
    );
  });

  it("does not claim anything when the interval includes zero", () => {
    const unclear = comparison(-20_000, 5_000, 30_000);
    expect(effectOf(wait, unclear)).toBe("UNCLEAR");
    const text = describeComparison(wait, unclear, names);
    expect(text).toContain("no clear difference");
    expect(text).toContain("-20 s to +30 s");
    expect(text).not.toMatch(/better|worse|lower on average/i);
  });

  it("asks for more runs and names equal results", () => {
    const few = {
      metricId: "wait",
      verdict: "INSUFFICIENT",
      difference: { status: "INSUFFICIENT", observations: 2, required: 5 },
    } as unknown as MetricComparison;
    expect(effectOf(wait, few)).toBe("TOO_FEW");
    expect(describeComparison(wait, few, names)).toContain("only 2 pairs");
    expect(describeComparison(wait, comparison(0, 0, 0), names)).toContain(
      "the same",
    );
  });

  it("judges only metrics that have a better direction", () => {
    const higher = comparison(1, 2, 3);
    expect(effectOf(wait, higher)).toBe("WORSE");
    expect(effectOf({ ...wait, better: null }, higher)).toBe("DIFFERENT");
  });

  it("puts tiny differences in proportion", () => {
    expect(relativeChange(wait, 0.4, 1_000)).toBe("under 0.1%");
    expect(relativeChange(wait, -250, 1_000)).toBe("-25%");
    expect(relativeChange(wait, 1, 0)).toBeNull();
    expect(relativeChange({ ...wait, unit: "ratio" }, 1, 2)).toBeNull();
  });

  it("lists what a variant changes", () => {
    const changed = {
      ...support,
      arrival: { ...support.arrival, ratePerHour: 60 },
      stages: support.stages.map((stage, index) =>
        index === 0 ? { ...stage, capacity: 3 } : stage,
      ),
    };
    expect(describeChanges(support, support, () => "")).toEqual([]);
    expect(describeChanges(support, changed, () => "")).toEqual([
      "arrivals 48 to 60 per hour",
      "triage servers 2 to 3",
    ]);
  });
});

describe("numbers", () => {
  it("uses round axis marks and never too many", () => {
    expect(niceTicks(10.8, 19.1)).toEqual([12, 14, 16, 18]);
    expect(niceTicks(-3, 3)).toEqual([-3, -2, -1, 0, 1, 2, 3]);
    expect(niceTicks(4, 4)).toEqual([4]);
    for (const [low, high] of [
      [0, 1e-6],
      [-7.3e8, 12],
      [99.5, 100],
    ] as const) {
      const ticks = niceTicks(low, high);
      expect(ticks.length).toBeGreaterThanOrEqual(2);
      expect(ticks.length).toBeLessThanOrEqual(7);
    }
  });

  it("chooses readable units and can share one", () => {
    expect(formatDuration(250)).toBe("250 ms");
    expect(formatDuration(90_000)).toBe("90 s");
    expect(formatDuration(12_000_000)).toBe("3 h 20 min");
    expect(formatDuration(-72_200, 150_000)).toBe("-1.2 min");
    expect(formatDuration(0, 150_000)).toBe("0 min");
    expect(formatDuration(1_200_000, 12_000_000)).toBe("20 min");
    expect(formatClock(11_860_000, 28_800_000)).toBe("03:17:40");
    expect(formatMetric(0.00123, "count")).toBe("0.0012");
    expect(formatDifference(0.082, "ratio")).toBe("+8.2 points");
  });
});

describe("addresses", () => {
  it("accepts one known ID and nothing else", () => {
    expect(readOneId({}, ["a", "b"])).toEqual({ a: null, b: null });
    expect(readOneId({ b: "x-1" }, ["a", "b"])).toEqual({ a: null, b: "x-1" });
    expect(readOneId({ a: "x", b: "y" }, ["a", "b"])).toBeNull();
    expect(readOneId({ other: "x" }, ["a", "b"])).toBeNull();
    expect(readOneId({ a: "<script>" }, ["a", "b"])).toBeNull();
  });

  it("connects only to this computer", () => {
    expect(parseServiceAddress("http://127.0.0.1:4310/")).toBe(
      "http://127.0.0.1:4310",
    );
    for (const address of [
      "",
      "https://127.0.0.1:4310",
      "http://example.test",
      "http://127.0.0.1.example.test",
      "http://user@127.0.0.1:4310",
      "http://127.0.0.1:4310/path",
    ]) {
      expect(() => parseServiceAddress(address), address).toThrow();
    }
  });
});
