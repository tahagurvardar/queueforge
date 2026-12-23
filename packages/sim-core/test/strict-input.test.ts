import { describe, expect, it } from "vitest";

import {
  ConfigurationError,
  createSimulation,
  DEFAULT_SCENARIO,
  parseNewScenario,
  parseSerialScenario,
  SERIAL_TEMPLATES,
  validateScenario,
} from "../src/index.js";
import { makeScenario } from "./fixtures.js";

function detailsOf(action: () => unknown): readonly string[] {
  try {
    action();
  } catch (error) {
    if (error instanceof ConfigurationError) {
      return error.details;
    }
    throw error;
  }
  throw new Error("Expected a configuration error.");
}

describe("new scenario input", () => {
  it.each([-1, 4_294_967_296, -0, 1.5, Number.NaN, "", " ", null])(
    "rejects the ambiguous or invalid seed %s",
    (seed) => {
      expect(
        detailsOf(() => parseNewScenario({ ...makeScenario(), seed })),
      ).toContainEqual(expect.stringMatching(/^seed must be/));
    },
  );

  it.each([0, 4_294_967_295, "any text"])("accepts the seed %s", (seed) => {
    expect(parseNewScenario({ ...makeScenario(), seed }).seed).toBe(seed);
  });

  it.each([-1, 4_294_967_296, 1.5])(
    "rejects the seed %s in a serial scenario",
    (seed) => {
      expect(
        detailsOf(() =>
          parseSerialScenario({ ...SERIAL_TEMPLATES[0]?.scenario, seed }),
        ),
      ).toContainEqual(expect.stringMatching(/^seed must be/));
    },
  );

  it("names unknown fields at every depth", () => {
    const scenario = makeScenario();
    expect(
      detailsOf(() =>
        parseNewScenario({
          ...scenario,
          note: "x",
          arrival: { ...scenario.arrival, burst: 2 },
          complexity: {
            ...scenario.complexity,
            SIMPLE: { ...scenario.complexity.SIMPLE, toString: 1 },
          },
        }),
      ),
    ).toEqual([
      "arrival.burst is not a known field.",
      "complexity.SIMPLE.toString is not a known field.",
      "note is not a known field.",
    ]);
  });

  it("still opens version 1 records that the strict rules would reject", () => {
    const legacy = { ...makeScenario(), seed: -1, note: "x" };
    expect(validateScenario(legacy).seed).toBe(-1);
  });
});

describe("engine failure", () => {
  it("ends as FAILED even when the resources cannot be released", () => {
    const simulation = createSimulation(DEFAULT_SCENARIO);
    simulation.start();
    const internals = simulation as unknown as {
      resources: { state: string; busySince: number | null }[];
    };
    const [resource] = internals.resources;
    if (resource === undefined) {
      throw new Error("Expected a resource.");
    }
    resource.state = "BUSY";
    resource.busySince = null;
    expect(() => simulation.advance(1)).toThrow(/inconsistent busy state/);
    expect(simulation.getSummary()).toMatchObject({
      status: "FAILED",
      terminationReason: "FAILED",
      isComplete: false,
    });
    expect(simulation.getEvents().at(-1)?.type).toBe("SimulationFailed");
  });
});
