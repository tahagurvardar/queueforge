import { describe, expect, it } from "vitest";

import {
  describeSample,
  DeterministicRandom,
  meanConfidenceInterval,
  nearestRank,
  pairedDifferenceInterval,
  studentTCritical,
} from "../src/index.js";
import { portableLn } from "../src/portable-ln.js";

const sequence = (count: number): number[] =>
  Array.from({ length: count }, (_, index) => index + 1);

describe("Student t critical values", () => {
  // Two-sided values from published t tables.
  it.each([
    [0.95, 1, 12.7062047],
    [0.95, 4, 2.7764451],
    [0.95, 10, 2.2281389],
    [0.95, 29, 2.0452296],
    [0.95, 120, 1.9799304],
    [0.99, 9, 3.2498355],
    [0.9, 5, 2.0150484],
    [0.95, 2, 4.3026527],
    [0.99, 1, 63.6567412],
  ])("confidence %s with %s degrees of freedom", (confidence, df, expected) => {
    expect(studentTCritical(confidence, df)).toBeCloseTo(expected, 6);
  });
});

describe("confidence intervals", () => {
  it("matches a hand-computed interval", () => {
    // Mean 5, squared deviations 32, s = sqrt(32 / 7), t(7) = 2.3646243.
    const interval = meanConfidenceInterval([2, 4, 4, 4, 5, 5, 7, 9]);
    expect(interval).toMatchObject({ status: "OK", mean: 5, observations: 8 });
    if (interval.status === "OK") {
      expect(interval.standardDeviation).toBeCloseTo(2.1380899, 7);
      expect(interval.lower).toBeCloseTo(3.2125121, 6);
      expect(interval.upper).toBeCloseTo(6.7874879, 6);
    }
  });

  it("uses the differences of matched pairs", () => {
    // Differences 2, 3, 1, 2: mean 2, s = sqrt(2 / 3), t(3) = 3.1824463.
    const interval = pairedDifferenceInterval(
      [10, 12, 9, 11],
      [12, 15, 10, 13],
    );
    expect(interval).toMatchObject({ status: "OK", mean: 2 });
    if (interval.status === "OK") {
      expect(interval.halfWidth).toBeCloseTo(1.299228, 6);
    }
  });

  it("reports small samples instead of an interval", () => {
    expect(meanConfidenceInterval([4])).toEqual({
      status: "INSUFFICIENT",
      observations: 1,
      required: 2,
    });
    expect(meanConfidenceInterval([1, 2, 3], 0.95, 5).status).toBe(
      "INSUFFICIENT",
    );
  });

  it("covers the true mean about as often as it claims", () => {
    const random = new DeterministicRandom(20_260_101);
    const trials = 2_000;
    let covered = 0;
    for (let trial = 0; trial < trials; trial += 1) {
      const interval = meanConfidenceInterval(
        Array.from({ length: 10 }, () => random.next()),
      );
      if (
        interval.status === "OK" &&
        interval.lower <= 0.5 &&
        interval.upper >= 0.5
      ) {
        covered += 1;
      }
    }
    expect(covered / trials).toBeGreaterThan(0.935);
    expect(covered / trials).toBeLessThan(0.965);
  });

  it("rejects unmatched and non-finite samples", () => {
    expect(() => pairedDifferenceInterval([1, 2], [1])).toThrow(RangeError);
    expect(() => meanConfidenceInterval([1, Number.NaN])).toThrow(RangeError);
  });
});

describe("sample description", () => {
  it("computes the median and nearest-rank percentiles", () => {
    expect(describeSample([3, 1, 2]).median).toBe(2);
    expect(describeSample([4, 1, 3, 2]).median).toBe(2.5);
    const hundred = describeSample(sequence(100).reverse(), 3);
    expect(hundred).toMatchObject({
      observations: 100,
      censored: 3,
      mean: 50.5,
      minimum: 1,
      median: 50.5,
      p95: 95,
      p99: 99,
      maximum: 100,
    });
    expect(nearestRank(sequence(20), 0.95)).toBe(19);
  });

  it("withholds a percentile that could only be the maximum", () => {
    expect(describeSample(sequence(19)).p95).toBeNull();
    expect(describeSample(sequence(20)).p95).toBe(19);
    expect(describeSample(sequence(99)).p99).toBeNull();
    expect(describeSample([]).mean).toBeNull();
    expect(describeSample([7]).standardDeviation).toBeNull();
  });
});

describe("portable logarithm", () => {
  it("agrees with Math.log to the last digits", () => {
    const random = new DeterministicRandom(7);
    for (let index = 0; index < 20_000; index += 1) {
      const value =
        (random.next() + Number.EPSILON) * 2 ** random.integer(-40, 40);
      const expected = Math.log(value);
      expect(
        Math.abs(portableLn(value) - expected) <=
          4 * Number.EPSILON * Math.max(Math.abs(expected), Number.EPSILON),
      ).toBe(true);
    }
  });

  it("is exact at known points and rejects the rest", () => {
    expect(portableLn(1)).toBe(0);
    expect(portableLn(2)).toBe(Math.LN2);
    expect(portableLn(2 ** -32)).toBe(-32 * Math.LN2);
    for (const value of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => portableLn(value)).toThrow(RangeError);
    }
  });
});
