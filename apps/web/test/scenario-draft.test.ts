import {
  DEFAULT_SCENARIO,
  PUBLIC_LIMITS,
  validateScenario,
} from "@queueforge/sim-core";
import { describe, expect, it } from "vitest";

import {
  draftToScenario,
  scenarioToDraft,
  validateScenarioDraft,
  type ScenarioDraft,
} from "../src/features/simulation/builder/scenario-draft";
import { getPreset } from "../src/features/simulation/presets";

function validDraft(): ScenarioDraft {
  return scenarioToDraft(DEFAULT_SCENARIO);
}

function withDraft(
  draft: ScenarioDraft,
  patch: Partial<ScenarioDraft>,
): ScenarioDraft {
  return { ...draft, ...patch };
}

function withComplexity(
  draft: ScenarioDraft,
  complexity: keyof ScenarioDraft["complexity"],
  patch: Partial<ScenarioDraft["complexity"][typeof complexity]>,
): ScenarioDraft {
  return {
    ...draft,
    complexity: {
      ...draft.complexity,
      [complexity]: {
        ...draft.complexity[complexity],
        ...patch,
      },
    },
  };
}

describe("custom scenario drafts", () => {
  it("converts a scenario to editable units and round-trips through public validation", () => {
    const draft = scenarioToDraft(DEFAULT_SCENARIO);

    expect(draft.arrivalHorizonMinutes).toBe("60");
    expect(draft.complexity.SIMPLE.probabilityPercent).toBe("40");
    expect(draft.complexity.SIMPLE.estimatedWorkMinutes).toBe("2");
    expect(draft.complexity.SIMPLE.orderTakingMinimumSeconds).toBe("25");

    const scenario = draftToScenario(draft);
    expect(validateScenario(scenario, "public")).toEqual(DEFAULT_SCENARIO);
  });

  it("keeps blank fields representable and maps them to field errors", () => {
    const validation = validateScenarioDraft(
      withDraft(validDraft(), {
        name: "",
        arrivalRatePerHour: "",
        kitchenWorkers: "",
      }),
    );

    expect(validation.valid).toBe(false);
    expect(validation.fieldErrors).toMatchObject({
      name: expect.stringContaining("between 1 and 100"),
      arrivalRatePerHour: expect.stringContaining("required"),
      kitchenWorkers: expect.stringContaining("required"),
    });
  });

  it.each(["NaN", "Infinity", "-Infinity"])(
    "rejects the non-finite numeric text %s",
    (value) => {
      const validation = validateScenarioDraft(
        withDraft(validDraft(), { arrivalRatePerHour: value }),
      );
      expect(validation.valid).toBe(false);
      expect(validation.fieldErrors.arrivalRatePerHour).toContain("finite");
    },
  );

  it.each(["19", "21"])(
    "rejects a probability mix when complex share is %s%%",
    (complexPercent) => {
      const validation = validateScenarioDraft(
        withComplexity(validDraft(), "COMPLEX", {
          probabilityPercent: complexPercent,
        }),
      );
      expect(validation.valid).toBe(false);
      expect(validation.fieldErrors.probabilityTotal).toContain("exactly 100%");
    },
  );

  it("rejects negative and excessive probabilities", () => {
    const negative = validateScenarioDraft(
      withComplexity(validDraft(), "SIMPLE", {
        probabilityPercent: "-1",
      }),
    );
    const excessive = validateScenarioDraft(
      withComplexity(validDraft(), "SIMPLE", {
        probabilityPercent: "101",
      }),
    );
    expect(
      negative.fieldErrors["complexity.SIMPLE.probabilityPercent"],
    ).toBeDefined();
    expect(
      excessive.fieldErrors["complexity.SIMPLE.probabilityPercent"],
    ).toBeDefined();
  });

  it("rejects minimum values greater than maximum values", () => {
    const patience = validateScenarioDraft(
      withDraft(validDraft(), {
        patienceMinimumMinutes: "8",
        patienceMaximumMinutes: "3",
      }),
    );
    const orderTaking = validateScenarioDraft(
      withComplexity(validDraft(), "STANDARD", {
        orderTakingMinimumSeconds: "80",
        orderTakingMaximumSeconds: "40",
      }),
    );
    expect(patience.fieldErrors.patienceMinimumMinutes).toContain(
      "must not exceed",
    );
    expect(
      orderTaking.fieldErrors["complexity.STANDARD.orderTakingMinimumSeconds"],
    ).toContain("must not exceed");
  });

  it("enforces public resource, horizon, and customer bounds", () => {
    const validation = validateScenarioDraft(
      withDraft(validDraft(), {
        orderStations: String(PUBLIC_LIMITS.maxResourcesPerStage + 1),
        arrivalHorizonMinutes: String(PUBLIC_LIMITS.maxHorizonMs / 60_000 + 1),
        maximumCustomers: String(PUBLIC_LIMITS.maxCustomers + 1),
      }),
    );
    expect(validation.fieldErrors.orderStations).toBeDefined();
    expect(validation.fieldErrors.arrivalHorizonMinutes).toBeDefined();
    expect(validation.fieldErrors.maximumCustomers).toBeDefined();
  });

  it("rejects fractional resources, invalid names, and invalid seeds", () => {
    const validation = validateScenarioDraft(
      withDraft(validDraft(), {
        name: " ",
        seed: "x".repeat(201),
        pickupStations: "1.5",
      }),
    );
    expect(validation.fieldErrors.name).toBeDefined();
    expect(validation.fieldErrors.seed).toBeDefined();
    expect(validation.fieldErrors.pickupStations).toContain("whole");
  });

  it("constructs valid FIFO and SEPT scenarios with integer millisecond conversion", () => {
    const fifo = draftToScenario(validDraft());
    const sept = draftToScenario(
      withDraft(validDraft(), {
        kitchenStrategy: "SEPT_AGING",
        ageingMaximumWaitMinutes: "2.5",
        arrivalHorizonMinutes: "12.5",
        pickupMinimumSeconds: "15.25",
      }),
    );

    expect(fifo.kitchenStrategy).toBe("FIFO");
    expect(sept.kitchenStrategy).toBe("SEPT_AGING");
    expect(sept.ageing.maxWaitMs).toBe(150_000);
    expect(sept.arrival.horizonMs).toBe(750_000);
    expect(sept.pickupMs.min).toBe(15_250);
  });

  it("ignores the hidden ageing draft for FIFO and rejects locale-dependent numeric text", () => {
    const fifo = draftToScenario(
      withDraft(validDraft(), {
        kitchenStrategy: "FIFO",
        ageingMaximumWaitMinutes: "",
      }),
    );
    const localeDependent = validateScenarioDraft(
      withDraft(validDraft(), {
        arrivalRatePerHour: "1,5",
      }),
    );

    expect(fifo.ageing.maxWaitMs).toBe(DEFAULT_SCENARIO.ageing.maxWaitMs);
    expect(localeDependent.valid).toBe(false);
    expect(localeDependent.fieldErrors.arrivalRatePerHour).toContain("finite");
  });

  it("rejects durations that create fractional milliseconds", () => {
    const validation = validateScenarioDraft(
      withDraft(validDraft(), {
        pickupMinimumSeconds: "0.0011",
      }),
    );
    expect(validation.fieldErrors.pickupMinimumSeconds).toContain(
      "whole number of milliseconds",
    );
  });

  it("does not mutate defaults, presets, drafts, or previously submitted scenarios", () => {
    const preset = getPreset("lunch-rush");
    const presetBefore = structuredClone(preset.config);
    const defaultsBefore = structuredClone(DEFAULT_SCENARIO);
    const draft = scenarioToDraft(preset.config);
    const draftBefore = structuredClone(draft);
    const submitted = draftToScenario(draft);
    const changedDraft = withDraft(draft, { name: "Edited later" });

    expect(changedDraft.name).toBe("Edited later");
    expect(submitted.name).toBe("Lunch Rush");
    expect(draft).toEqual(draftBefore);
    expect(preset.config).toEqual(presetBefore);
    expect(DEFAULT_SCENARIO).toEqual(defaultsBefore);
    expect(Object.isFrozen(preset.config)).toBe(true);
  });
});
