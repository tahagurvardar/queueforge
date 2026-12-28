import { beforeAll, describe, expect, it } from "vitest";

import {
  ConfigurationError,
  EXPORT_VERSION,
  ExportFileError,
  expectedLoads,
  parseExperimentSpec,
  parseExportFile,
  runExperiment,
  SERIAL_TEMPLATES,
  summariseExperiment,
  type ExperimentFile,
  type SerialScenario,
} from "../src/index.js";
import { singleStage } from "./serial/fixtures.js";

const scenario = SERIAL_TEMPLATES[0]?.scenario as SerialScenario;
const spec = parseExperimentSpec({
  schemaVersion: 1,
  name: "Export",
  seed: "export",
  replications: 5,
  confidence: 0.95,
  variants: [
    { id: "a", name: "A", scenario },
    { id: "b", name: "B", scenario },
  ],
});
let file: ExperimentFile;

/** What a reader gets: the text of the file, not the objects behind it. */
const reread = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

type Mutable = Record<string, unknown> & {
  result: { replications: Record<string, unknown>[]; report: unknown };
};
const altered = (change: (copy: Mutable) => void): unknown => {
  const copy = reread(file) as Mutable;
  change(copy);
  return copy;
};

const codeOf = (input: unknown): string => {
  try {
    parseExportFile(input);
  } catch (error) {
    return error instanceof ExportFileError
      ? error.code
      : error instanceof ConfigurationError
        ? "CONFIGURATION"
        : `unexpected ${String(error)}`;
  }
  return "accepted";
};

beforeAll(async () => {
  const { results, report } = await runExperiment(spec);
  file = {
    kind: "queueforge-experiment",
    exportVersion: EXPORT_VERSION,
    exportedAt: "2026-01-01T00:00:00.000Z",
    spec,
    result: { replications: results, report },
  };
});

describe("export files", () => {
  it("reads back every template unchanged", () => {
    for (const template of SERIAL_TEMPLATES) {
      expect(
        parseExportFile(
          reread({
            kind: "queueforge-scenario",
            exportVersion: EXPORT_VERSION,
            exportedAt: "2026-01-01T00:00:00.000Z",
            scenario: template.scenario,
          }),
        ),
      ).toEqual({ kind: "queueforge-scenario", scenario: template.scenario });
    }
  });

  it("reads back an experiment with and without a result", () => {
    expect(parseExportFile(reread(file))).toEqual({
      kind: "queueforge-experiment",
      spec: file.spec,
      result: file.result,
    });
    expect(parseExportFile(reread({ ...file, result: null }))).toEqual({
      kind: "queueforge-experiment",
      spec: file.spec,
      result: null,
    });
  });

  it("refuses other content, versions and unknown fields", () => {
    for (const input of [null, [], "text", 1, {}, { kind: "other" }]) {
      expect(codeOf(input)).toBe("INVALID_FILE");
    }
    expect(codeOf(altered((copy) => (copy.exportVersion = 1)))).toBe(
      "UNSUPPORTED_VERSION",
    );
    expect(codeOf(altered((copy) => (copy.extra = 1)))).toBe("CONFIGURATION");
    expect(
      codeOf(altered((copy) => delete (copy as { result?: unknown }).result)),
    ).toBe("CONFIGURATION");
  });

  it("refuses a result that does not support its report", () => {
    const [first] = (reread(file) as Mutable).result.replications;
    expect(codeOf(altered(({ result }) => result.replications.pop()))).toBe(
      "INVALID_FILE",
    );
    expect(
      codeOf(
        altered(({ result }) => {
          result.replications[1] = first as Record<string, unknown>;
        }),
      ),
    ).toBe("INVALID_FILE");
    expect(
      codeOf(
        altered(({ result }) => {
          const { runs } = result.replications[0] as {
            runs: { metrics: Record<string, number> }[];
          };
          (runs[0] as (typeof runs)[0]).metrics["lead-time-mean"] = 1;
        }),
      ),
    ).toBe("INVALID_FILE");
    expect(
      codeOf(
        altered(({ result }) => {
          (result.report as { engineVersion: string }).engineVersion = "9.0.0";
        }),
      ),
    ).toBe("UNSUPPORTED_VERSION");
  });

  it("refuses malformed inner replication payloads even with a recomputed report", () => {
    const mutateAndResummarise = (change: (copy: Mutable) => void): unknown =>
      altered((copy) => {
        change(copy);
        copy.result.report = summariseExperiment(
          spec,
          copy.result.replications as unknown as NonNullable<
            ExperimentFile["result"]
          >["replications"],
        );
      });
    const firstRun = (copy: Mutable): Record<string, unknown> =>
      (copy.result.replications[0] as { runs: Record<string, unknown>[] })
        .runs[0] as Record<string, unknown>;

    const cases: ((copy: Mutable) => void)[] = [
      (copy) => {
        (copy.result.replications[0] as Record<string, unknown>).extra = 1;
      },
      (copy) => {
        firstRun(copy).extra = 1;
      },
      (copy) => {
        firstRun(copy).workloadDigest = 12345;
        firstRun(copy).eventDigest = { bogus: true };
      },
      (copy) => {
        firstRun(copy).complete = "yes";
      },
      (copy) => {
        (firstRun(copy).metrics as Record<string, unknown>).evil = "x";
      },
      (copy) => {
        for (const rep of copy.result.replications) {
          const runs = (rep as { runs: { metrics: Record<string, number> }[] })
            .runs;
          for (const run of runs) {
            run.metrics["lead-time-mean"] = 1e308;
          }
        }
      },
    ];
    for (const mutate of cases) {
      expect(codeOf(mutateAndResummarise(mutate))).toBe("INVALID_FILE");
    }
  });
});

describe("expected load", () => {
  it("divides the arriving work by the capacity", () => {
    const half = singleStage({ kind: "EXPONENTIAL", meanMs: 60_000 }, 2);
    expect(expectedLoads(half)).toEqual([0.5]);
    const uneven = singleStage({ kind: "UNIFORM", minMs: 0, maxMs: 1 }, 1, {
      classes: [
        { id: "a", name: "A", probability: 0.25, priority: 0 },
        { id: "b", name: "B", probability: 0.75, priority: 0 },
      ],
      stages: [
        {
          id: "work",
          name: "Work",
          capacity: 1,
          discipline: { type: "FIFO" },
          service: {
            a: { kind: "UNIFORM", minMs: 30_000, maxMs: 50_000 },
            b: { kind: "ESTIMATE", estimatedMs: 20_000, variation: 0.5 },
          },
        },
      ],
    });
    // 0.25 * 40 s + 0.75 * 20 s = 25 s of work each minute.
    expect(expectedLoads(uneven)[0]).toBeCloseTo(25 / 60, 12);
  });
});
