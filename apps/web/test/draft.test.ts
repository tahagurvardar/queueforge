import { SERIAL_TEMPLATES, type SerialScenario } from "@queueforge/sim-core";
import { describe, expect, it } from "vitest";

import { designFor, parseDesign } from "../src/features/experiments/design";
import {
  changeUnit,
  draftFromScenario,
  freeId,
  parseDraft,
  TIME_UNITS,
  updateStage,
  type TimeUnit,
} from "../src/features/scenarios/draft";
import { labelFor } from "../src/features/scenarios/builder";

const restaurant = SERIAL_TEMPLATES[0]?.scenario as SerialScenario;

describe("scenario draft", () => {
  it.each(SERIAL_TEMPLATES.map(({ id, scenario }) => [id, scenario]))(
    "keeps %s unchanged in every time unit",
    (_, scenario) => {
      const draft = draftFromScenario(scenario as SerialScenario);
      for (const unit of Object.keys(TIME_UNITS) as TimeUnit[]) {
        expect(parseDraft(changeUnit(draft, unit)).scenario).toEqual(scenario);
      }
    },
  );

  it("keeps the difference between the seeds 7 and '7'", () => {
    for (const seed of [7, "7"]) {
      const draft = draftFromScenario({ ...restaurant, seed });
      expect(parseDraft(draft).scenario?.seed).toBe(seed);
    }
  });

  it("explains wrong fields in the units of the form", () => {
    const draft = draftFromScenario(restaurant);
    const { errors } = parseDraft({
      ...draft,
      horizon: "0",
      ratePerHour: "",
      classes: draft.classes.map((entry) => ({ ...entry, share: "10" })),
      stages: draft.stages.map((stage, index) =>
        index === 1 ? { ...stage, capacity: "0" } : stage,
      ),
    });
    expect(Object.keys(errors ?? {}).sort()).toEqual([
      "arrival.horizonMs",
      "arrival.ratePerHour",
      "classes",
      "stages[1].capacity",
    ]);
    expect(errors?.["arrival.horizonMs"]).not.toMatch(/\d{5}/);
    expect(errors?.classes).toBe("The shares must add up to 100%.");
  });

  it("names a field the way people see it", () => {
    const draft = draftFromScenario(restaurant);
    const [first] = draft.classes;
    expect(labelFor("stages[1].capacity", draft)).toBe("Kitchen, servers");
    expect(labelFor(`stages[1].service.${first?.id}.minMs`, draft)).toBe(
      `Kitchen, ${first?.name} shortest time`,
    );
  });

  it("suggests a fair wait only when the rule is chosen", () => {
    const draft = draftFromScenario(restaurant);
    const chosen = updateStage(draft, "kitchen", {
      discipline: "PRIORITY_AGING",
    });
    const wait = (from: typeof draft): string | undefined =>
      from.stages.find(({ id }) => id === "kitchen")?.maxWait;
    expect(Number(wait(chosen))).toBeGreaterThan(0);
    expect(parseDraft(chosen).errors).toBeNull();
    // Emptying the field must not fill it again while someone types.
    expect(wait(updateStage(chosen, "kitchen", { maxWait: "" }))).toBe("");
  });

  it("never reuses an ID", () => {
    expect(freeId("stage", [])).toBe("stage-1");
    expect(freeId("stage", ["a", "stage-3"])).toBe("stage-4");
  });
});

describe("experiment design", () => {
  it.each(SERIAL_TEMPLATES.map(({ id, scenario }) => [id, scenario]))(
    "starts %s with a valid question about the tightest stage",
    (_, scenario) => {
      const { spec } = parseDesign(designFor(scenario as SerialScenario));
      expect(spec?.variants).toHaveLength(2);
      const [before, after] = (spec?.variants ?? []).map((variant) =>
        variant.scenario.stages.reduce((sum, stage) => sum + stage.capacity, 0),
      );
      expect((after ?? 0) - (before ?? 0)).toBe(1);
    },
  );

  it("reports errors of the experiment and of its variants", () => {
    const design = designFor(restaurant);
    expect(parseDesign({ ...design, replications: "" }).errors).toHaveProperty(
      "replications",
    );
    const [baseline, variant] = design.variants;
    if (baseline === undefined || variant === undefined) {
      throw new Error("Expected two variants.");
    }
    const { errors } = parseDesign({
      ...design,
      variants: [
        baseline,
        {
          ...variant,
          draft: updateStage(variant.draft, "kitchen", { capacity: "65" }),
        },
      ],
    });
    expect(Object.keys(errors ?? {})).toEqual([
      "variants[1]:stages[1].capacity",
    ]);
  });
});
