"use client";

import { EXPERIMENT_LIMITS, type SerialScenario } from "@queueforge/sim-core";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import {
  Button,
  Notice,
  Page,
  Section,
  SelectField,
  TextField,
} from "@/components/kit";
import {
  useRecords,
  type RecordsValue,
} from "@/features/records/records-provider";
import {
  freeId,
  updateStage,
  type DraftErrors,
  type ScenarioDraft,
  type StageDraft,
} from "@/features/scenarios/draft";
import {
  DEFAULT_SOURCE,
  findSource,
  SourceSelect,
  type SourceId,
} from "@/features/scenarios/sources";
import { useService } from "@/features/service/service-provider";
import { describeDiscipline, DISCIPLINE_NAMES } from "@/features/studio/labels";
import { errorMessage, plural } from "@/lib/format";

import { describeChanges } from "./conclusions";
import {
  designFor,
  parseDesign,
  type DesignDraft,
  type VariantDraft,
} from "./design";
import styles from "./lab.module.css";
import { useRunner } from "./runner-provider";

function VariantCard({
  variant,
  index,
  errors,
  changes,
  onChange,
  onRemove,
}: {
  readonly variant: VariantDraft;
  readonly index: number;
  readonly errors: DraftErrors | null;
  /** Null while the variant has errors. */
  readonly changes: readonly string[] | null;
  readonly onChange: (variant: VariantDraft) => void;
  readonly onRemove: () => void;
}): ReactNode {
  const { draft, name } = variant;
  const setDraft = (next: ScenarioDraft): void =>
    onChange({ ...variant, draft: next });
  const errorAt = (path: string): string | undefined =>
    errors?.[`variants[${index}]:${path}`];
  return (
    <li className={styles.variant}>
      <div className={styles.head}>
        <TextField
          error={errors?.[`variants[${index}].name`]}
          label={index === 0 ? "Baseline" : `Variant ${index}`}
          onChange={(event) =>
            onChange({ ...variant, name: event.target.value })
          }
          value={name}
        />
        <TextField
          error={errorAt("arrival.ratePerHour")}
          inputMode="decimal"
          label="Arrivals per hour"
          onChange={(event) =>
            setDraft({ ...draft, ratePerHour: event.target.value })
          }
          value={draft.ratePerHour}
        />
        {index === 0 ? null : (
          <Button aria-label={`Remove variant ${name}`} onClick={onRemove}>
            Remove
          </Button>
        )}
      </div>
      <div className={styles.stages}>
        {draft.stages.map((stage, position) => (
          <div
            aria-label={`${stage.name} in ${name}`}
            className={styles.stage}
            key={stage.id}
            role="group"
          >
            <h3>{stage.name}</h3>
            <SelectField
              label="Queue rule"
              onChange={(event) =>
                setDraft(
                  updateStage(draft, stage.id, {
                    discipline: event.target.value as StageDraft["discipline"],
                  }),
                )
              }
              value={stage.discipline}
            >
              {Object.entries(DISCIPLINE_NAMES).map(([type, rule]) => (
                <option key={type} value={type}>
                  {rule}
                </option>
              ))}
            </SelectField>
            <TextField
              error={errorAt(`stages[${position}].capacity`)}
              label="Servers"
              max={64}
              min={1}
              onChange={(event) =>
                setDraft(
                  updateStage(draft, stage.id, {
                    capacity: event.target.value,
                  }),
                )
              }
              type="number"
              value={stage.capacity}
            />
          </div>
        ))}
      </div>
      {index === 0 ? null : (
        <p className={styles.changes}>
          {changes === null
            ? "Correct the marked fields."
            : changes.length === 0
              ? "This variant equals the baseline. Change something to compare."
              : `Changed: ${changes.join("; ")}.`}
        </p>
      )}
    </li>
  );
}

type Place = "BROWSER" | "SERVICE";

function DesignForm({
  initialSource,
  initialScenario,
  records,
}: {
  readonly initialSource: SourceId;
  readonly initialScenario: SerialScenario;
  readonly records: RecordsValue;
}): ReactNode {
  const router = useRouter();
  const runner = useRunner();
  const service = useService();
  const [source, setSource] = useState(initialSource);
  const [design, setDesign] = useState<DesignDraft>(() =>
    designFor(initialScenario),
  );
  const [place, setPlace] = useState<Place>("BROWSER");
  const [errors, setErrors] = useState<DraftErrors | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const canUseService =
    service.status === "READY" || service.status === "NO_WORKER";
  const isBusy = runner.current?.state === "RUNNING";

  const change = (next: DesignDraft): void => {
    setDesign(next);
    if (errors !== null) {
      setErrors(parseDesign(next).errors);
    }
  };
  const submit = async (): Promise<void> => {
    const { spec, errors: found } = parseDesign(design);
    setErrors(found);
    setFailure(null);
    if (spec === null) {
      return;
    }
    if (place === "BROWSER") {
      // The list shows the progress. This page need not stay open for it.
      void runner.start(spec).catch(() => undefined);
      router.push("/experiments");
      return;
    }
    if (service.client === null) {
      setFailure("The local service is no longer connected.");
      return;
    }
    setSubmitting(true);
    try {
      const { id } = await service.client.createExperiment(spec);
      const job = await service.client.submitJob(id, crypto.randomUUID());
      router.push(`/experiments/view?job=${job.id}`);
    } catch (error) {
      setFailure(errorMessage(error));
      setSubmitting(false);
    }
  };
  const parsed = parseDesign(design).spec;
  const changesOf = (index: number): readonly string[] | null => {
    const baseline = parsed?.variants[0]?.scenario;
    const own = parsed?.variants[index]?.scenario;
    return baseline === undefined || own === undefined
      ? null
      : describeChanges(baseline, own, describeDiscipline);
  };

  return (
    <Page
      intro="Every variant meets the same arrivals in each replication, so a difference comes from the variant and not from luck."
      title="New experiment"
    >
      <Section title="Question">
        <div className={styles.grid}>
          <SourceSelect
            label="Scenario to start from"
            onChange={(next) => {
              const scenario = findSource(next, records);
              if (scenario !== null) {
                setSource(next);
                setDesign(designFor(scenario));
                setErrors(null);
              }
            }}
            records={records}
            value={source}
          />
          <TextField
            error={errors?.name}
            label="Experiment name"
            onChange={(event) =>
              change({ ...design, name: event.target.value })
            }
            value={design.name}
          />
        </div>
      </Section>
      <Section title="Variants">
        <ol className={styles.variants}>
          {design.variants.map((variant, index) => (
            <VariantCard
              changes={changesOf(index)}
              errors={errors}
              index={index}
              key={variant.id}
              onChange={(next) =>
                change({
                  ...design,
                  variants: design.variants.map((entry) =>
                    entry.id === next.id ? next : entry,
                  ),
                })
              }
              onRemove={() =>
                change({
                  ...design,
                  variants: design.variants.filter(
                    ({ id }) => id !== variant.id,
                  ),
                })
              }
              variant={variant}
            />
          ))}
        </ol>
        <Button
          disabled={design.variants.length >= EXPERIMENT_LIMITS.maxVariants}
          onClick={() => {
            const [baseline] = design.variants;
            if (baseline !== undefined) {
              change({
                ...design,
                variants: [
                  ...design.variants,
                  {
                    id: freeId(
                      "variant",
                      design.variants.map(({ id }) => id),
                    ),
                    name: `Variant ${design.variants.length}`,
                    draft: baseline.draft,
                  },
                ],
              });
            }
          }}
        >
          Add variant
        </Button>
      </Section>
      <Section title="Runs">
        <div className={styles.grid}>
          <TextField
            error={errors?.replications}
            hint={`5 to ${EXPERIMENT_LIMITS.maxReplications}. More runs give narrower intervals.`}
            label="Replications"
            max={EXPERIMENT_LIMITS.maxReplications}
            min={1}
            onChange={(event) =>
              change({ ...design, replications: event.target.value })
            }
            type="number"
            value={design.replications}
          />
          <SelectField
            hint="Chance that such an interval covers the true average."
            label="Confidence"
            onChange={(event) =>
              change({ ...design, confidence: event.target.value })
            }
            value={design.confidence}
          >
            <option value="0.9">90%</option>
            <option value="0.95">95%</option>
            <option value="0.99">99%</option>
          </SelectField>
          <TextField
            error={errors?.seed}
            hint="All replication seeds follow from it."
            label="Seed"
            onChange={(event) =>
              change({ ...design, seed: event.target.value })
            }
            value={design.seed}
          />
        </div>
        <fieldset className={styles.where}>
          <legend>Where to run</legend>
          <label>
            <input
              checked={place === "BROWSER"}
              name="place"
              onChange={() => setPlace("BROWSER")}
              type="radio"
            />
            <span>
              This browser
              <small>Stops when you close or reload the page.</small>
            </span>
          </label>
          <label>
            <input
              checked={place === "SERVICE"}
              disabled={!canUseService}
              name="place"
              onChange={() => setPlace("SERVICE")}
              type="radio"
            />
            <span>
              Local service
              <small>
                {canUseService
                  ? "Continues without this page, also after a crash."
                  : "Not connected. Connect it on the Jobs page."}
              </small>
            </span>
          </label>
        </fieldset>
        <div className={styles.foot}>
          <Button
            disabled={submitting || (place === "BROWSER" && isBusy)}
            onClick={() => void submit()}
            variant="primary"
          >
            Run experiment
          </Button>
          <p>
            {place === "BROWSER" && isBusy
              ? "Another experiment is still running in this browser."
              : parsed === null
                ? null
                : plural(
                    parsed.replications * parsed.variants.length,
                    "simulation run",
                  )}
          </p>
        </div>
        {errors === null ? null : (
          <Notice tone="bad">
            <p>
              Correct {plural(Object.keys(errors).length, "field")} to run the
              experiment: {Object.values(errors)[0]}
            </p>
          </Notice>
        )}
        {failure === null ? null : (
          <Notice tone="bad">
            <p>{failure}</p>
          </Notice>
        )}
      </Section>
    </Page>
  );
}

export function NewExperiment({
  template,
  savedId,
}: {
  readonly template: string | null;
  readonly savedId: string | null;
}): ReactNode {
  const records = useRecords();
  const source: SourceId =
    savedId !== null
      ? `saved:${savedId}`
      : template !== null
        ? `template:${template}`
        : DEFAULT_SOURCE;
  if (savedId !== null && records.status === "loading") {
    return (
      <Page title="New experiment">
        <p>Reading saved scenarios.</p>
      </Page>
    );
  }
  const scenario = findSource(source, records);
  return scenario === null ? (
    <Page title="New experiment">
      <Notice tone="bad">
        <p>This scenario is not in this browser. It may have been deleted.</p>
      </Notice>
    </Page>
  ) : (
    <DesignForm
      initialScenario={scenario}
      initialSource={source}
      key={source}
      records={records}
    />
  );
}
