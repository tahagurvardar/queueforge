import { describe, expect, it } from "vitest";

import {
  ConfigurationError,
  parseExperimentSpec,
  runExperiment,
  runReplication,
  SERIAL_TEMPLATES,
  SerialSimulation,
  summariseExperiment,
  type ExperimentSpec,
  type SerialScenario,
} from "../src/index.js";

const support = SERIAL_TEMPLATES.find(({ id }) => id === "customer-service")
  ?.scenario as SerialScenario;

function withCapacity(stageId: string, change: number): SerialScenario {
  return {
    ...support,
    stages: support.stages.map((stage) =>
      stage.id === stageId
        ? { ...stage, capacity: stage.capacity + change }
        : stage,
    ),
  };
}

function spec(overrides: Partial<ExperimentSpec> = {}): ExperimentSpec {
  return {
    schemaVersion: 1,
    name: "More agents",
    seed: "experiment",
    replications: 12,
    confidence: 0.95,
    variants: [
      { id: "current", name: "Current", scenario: support },
      {
        id: "two-more",
        name: "Two more",
        scenario: withCapacity("resolution", 2),
      },
    ],
    ...overrides,
  };
}

describe("experiments", () => {
  it("finds a real improvement on shared demand", async () => {
    const { status, report } = await runExperiment(spec());
    const [comparison] = report.comparisons;
    expect(status).toBe("COMPLETED");
    expect(comparison?.sharedWorkload).toBe(true);
    const byId = new Map(
      comparison?.metrics.map((metric) => [metric.metricId, metric]),
    );
    expect(byId.get("resolution:wait-mean")?.verdict).toBe("LOWER");
    expect(byId.get("resolution:utilisation")?.verdict).toBe("LOWER");
  });

  it("does not invent a difference between identical variants", async () => {
    const { report } = await runExperiment(
      spec({
        variants: [
          { id: "a", name: "A", scenario: support },
          { id: "b", name: "B", scenario: support },
        ],
      }),
    );
    for (const { verdict, difference } of report.comparisons[0]?.metrics ??
      []) {
      expect(verdict).toBe("INCONCLUSIVE");
      expect(difference).toMatchObject({ mean: 0, halfWidth: 0 });
    }
  });

  it("measures how unevenly the types wait", () => {
    const [current] = spec().variants;
    if (current === undefined) {
      throw new Error("Expected a variant.");
    }
    const gaps = (scenario: SerialScenario): readonly unknown[] => {
      const parsed = parseExperimentSpec(
        spec({ variants: [{ ...current, scenario }] }),
      );
      const { metrics } = runReplication(parsed, 0).runs[0] ?? {};
      const { seed } = runReplication(parsed, 0);
      const stage = new SerialSimulation({ ...scenario, seed })
        .run()
        .metrics.stages.find(({ stageId }) => stageId === "resolution");
      const means = Object.values(stage?.waitByClass ?? {}).map(
        ({ mean }) => mean ?? Number.NaN,
      );
      return [
        metrics?.["resolution:wait-gap"],
        means.length < 2 ? null : Math.max(...means) - Math.min(...means),
      ];
    };
    const [measured, expected] = gaps(support);
    expect(measured).toBeGreaterThan(0);
    expect(measured).toBe(expected);

    // With a single type there is nobody to compare with.
    const [only] = support.classes;
    expect(
      gaps({
        ...support,
        classes: only === undefined ? [] : [{ ...only, probability: 1 }],
        stages: support.stages.map((stage) => ({
          ...stage,
          service: Object.fromEntries(
            Object.entries(stage.service).filter(([id]) => id === only?.id),
          ),
        })),
      }),
    ).toEqual([null, null]);
  });

  it("does not depend on the order in which replications finish", async () => {
    const parsed = parseExperimentSpec(spec());
    const { report } = await runExperiment(parsed);
    const reversed = Array.from({ length: parsed.replications }, (_, index) =>
      runReplication(parsed, parsed.replications - 1 - index),
    );
    expect(summariseExperiment(parsed, reversed)).toEqual(report);
  });

  it("gives every replication its own demand", () => {
    const parsed = parseExperimentSpec(spec());
    const digests = [0, 1, 2].map(
      (index) => runReplication(parsed, index).runs[0]?.workloadDigest,
    );
    expect(new Set(digests).size).toBe(3);
  });

  it("stops between replications and reports only finished ones", async () => {
    const signal = { aborted: false };
    const { status, results, report } = await runExperiment(spec(), {
      signal,
      onProgress: (completed) => {
        signal.aborted = completed === 3;
      },
    });
    expect(status).toBe("CANCELLED");
    expect(results).toHaveLength(3);
    expect(report).toMatchObject({
      requestedReplications: 12,
      completedReplications: 3,
    });
    // Three runs are fewer than the minimum, so nothing is claimed.
    expect(report.comparisons[0]?.metrics[0]?.verdict).toBe("INSUFFICIENT");
  });

  it("widens intervals when several variants meet one baseline", async () => {
    const [current] = spec().variants;
    if (current === undefined) {
      throw new Error("Expected a variant.");
    }
    const { report } = await runExperiment(
      spec({
        replications: 5,
        variants: [
          current,
          { id: "one", name: "One", scenario: withCapacity("resolution", 1) },
          { id: "two", name: "Two", scenario: withCapacity("resolution", 2) },
        ],
      }),
    );
    expect(report.comparisonConfidence).toBeCloseTo(0.975, 12);
  });

  it("reports missing values and incomplete runs", () => {
    const parsed = parseExperimentSpec(
      spec({
        variants: [
          {
            id: "cut",
            name: "Cut short",
            scenario: {
              ...support,
              safety: { ...support.safety, maxEvents: 3 },
            },
          },
        ],
      }),
    );
    const report = summariseExperiment(parsed, [
      runReplication(parsed, 0),
      runReplication(parsed, 1),
    ]);
    expect(report.variants[0]?.incompleteRuns).toBe(2);
    expect(report.variants[0]?.estimates[0]).toMatchObject({
      metricId: "lead-time-mean",
      missing: 2,
      mean: { status: "INSUFFICIENT" },
    });
  });

  it("rejects duplicate results and invalid specifications", () => {
    const parsed = parseExperimentSpec(spec());
    const first = runReplication(parsed, 0);
    expect(() => summariseExperiment(parsed, [first, first])).toThrow(/twice/);
    for (const invalid of [
      null,
      spec({ replications: 0 }),
      spec({ confidence: 1 }),
      spec({ variants: [] }),
      { ...spec(), extra: true },
      spec({ variants: [...spec().variants, ...spec().variants] }),
    ]) {
      expect(() => parseExperimentSpec(invalid)).toThrow(ConfigurationError);
    }
  });
});

describe("variant identifiers", () => {
  it.each([undefined, null, 1, true, {}])("rejects the id %s", (id) => {
    const input = spec();
    expect(() =>
      parseExperimentSpec({
        ...input,
        variants: [{ ...input.variants[0], id }],
      }),
    ).toThrow(ConfigurationError);
  });
});
