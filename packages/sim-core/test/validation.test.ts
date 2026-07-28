import { describe, expect, it } from "vitest";
import {
  ConfigurationError,
  PUBLIC_LIMITS,
  validateScenario,
} from "../src/index.js";
import { makeScenario } from "./fixtures.js";

describe("scenario validation", () => {
  it("returns a defensive frozen copy", () => {
    const input = makeScenario();
    const validated = validateScenario(input);
    expect(validated).not.toBe(input);
    expect(Object.isFrozen(validated)).toBe(true);
    expect(Object.isFrozen(validated.resources)).toBe(true);
  });

  it.each([
    ["zero resources", { orderStations: 0 }],
    ["unsupported strategy", { strategy: "BAD" }],
    ["non-finite event bound", { maxEvents: Number.NaN }],
    ["time below horizon", { maxSimulatedTimeMs: 999 }],
  ])("rejects %s", (_label, overrides) => {
    const config = makeScenario(
      overrides as Parameters<typeof makeScenario>[0],
    );
    expect(() => validateScenario(config)).toThrow(ConfigurationError);
  });

  it("rejects invalid probability totals", () => {
    const config = makeScenario();
    const invalid = {
      ...config,
      complexity: {
        ...config.complexity,
        SIMPLE: { ...config.complexity.SIMPLE, probability: 0.5 },
      },
    };
    expect(() => validateScenario(invalid)).toThrow(/validation failed/);
  });

  it("rejects malformed serialised input with typed validation errors", () => {
    expect(() => validateScenario(null)).toThrow(ConfigurationError);
    expect(() => validateScenario({ schemaVersion: 1 })).toThrow(
      ConfigurationError,
    );
  });

  it("enforces stricter public resource and customer limits", () => {
    const config = makeScenario({
      horizonMs: PUBLIC_LIMITS.maxHorizonMs,
      maxCustomers: PUBLIC_LIMITS.maxCustomers + 1,
    });
    try {
      validateScenario(config, "public");
      expect.fail("Expected public validation to fail.");
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigurationError);
      expect((error as ConfigurationError).details).toContainEqual(
        expect.stringContaining("arrival.maxCustomers"),
      );
    }
  });
});
