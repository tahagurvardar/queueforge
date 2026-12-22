import {
  ConfigurationError,
  expectedLoads,
  parseExperimentSpec,
  type ExperimentSpec,
  type SerialScenario,
} from "@queueforge/sim-core";

import {
  draftFromScenario,
  parseDraft,
  updateStage,
  type DraftErrors,
  type ScenarioDraft,
} from "@/features/scenarios/draft";

export interface VariantDraft {
  readonly id: string;
  readonly name: string;
  readonly draft: ScenarioDraft;
}

export interface DesignDraft {
  readonly name: string;
  readonly seed: string;
  readonly replications: string;
  readonly confidence: string;
  readonly variants: readonly VariantDraft[];
}

/** One more server at a stage. Null at the largest capacity. */
function withOneMore(
  draft: ScenarioDraft,
  index: number,
): { readonly name: string; readonly draft: ScenarioDraft } | null {
  const stage = draft.stages[index];
  return stage === undefined || Number(stage.capacity) >= 64
    ? null
    : {
        name: `One more at ${stage.name.toLowerCase()}`,
        draft: updateStage(draft, stage.id, {
          capacity: String(Number(stage.capacity) + 1),
        }),
      };
}

/** Starts with the obvious question: does more capacity at the tightest stage help? */
export function designFor(scenario: SerialScenario): DesignDraft {
  const draft = draftFromScenario(scenario);
  const loads = expectedLoads(scenario);
  const tightest = loads.indexOf(Math.max(...loads));
  const candidate = withOneMore(draft, tightest);
  return {
    name: scenario.name,
    seed: "experiment-1",
    replications: "40",
    confidence: "0.95",
    variants: [
      { id: "baseline", name: "Current setup", draft },
      ...(candidate === null ? [] : [{ id: "variant-1", ...candidate }]),
    ],
  };
}

export type ParsedDesign =
  | { readonly spec: ExperimentSpec; readonly errors: null }
  | { readonly spec: null; readonly errors: DraftErrors };

/** Error paths look like `replications` or `variants[1]:stages[0].capacity`. */
export function parseDesign(design: DesignDraft): ParsedDesign {
  const errors: Record<string, string> = {};
  const variants = design.variants.map(({ id, name, draft }, index) => {
    const parsed = parseDraft(draft);
    for (const [path, message] of Object.entries(parsed.errors ?? {})) {
      errors[`variants[${index}]:${path}`] = message;
    }
    return { id, name, scenario: parsed.scenario };
  });
  if (Object.keys(errors).length > 0) {
    return { spec: null, errors };
  }
  try {
    return {
      spec: parseExperimentSpec({
        schemaVersion: 1,
        name: design.name,
        seed: design.seed,
        replications: Number(design.replications || Number.NaN),
        confidence: Number(design.confidence),
        variants,
      }),
      errors: null,
    };
  } catch (error) {
    if (!(error instanceof ConfigurationError)) {
      throw error;
    }
    for (const detail of error.details) {
      const [path = "", ...words] = detail.split(" ");
      const text = words.join(" ");
      errors[path] ??= `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
    }
    return { spec: null, errors };
  }
}
