"use client";

import { SERIAL_LIMITS, type ServiceTime } from "@queueforge/sim-core";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import {
  Actions,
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
import { DISCIPLINE_NAMES } from "@/features/studio/labels";
import { errorMessage } from "@/lib/format";

import styles from "./builder.module.css";
import {
  changeUnit,
  draftFromScenario,
  freeId,
  parseDraft,
  TIME_UNITS,
  updateStage,
  type ClassDraft,
  type DraftErrors,
  type ScenarioDraft,
  type ServiceDraft,
  type StageDraft,
  type TimeUnit,
} from "./draft";
import { findSource, SourceSelect, type SourceId } from "./sources";

const SERVICE_KINDS: Readonly<Record<ServiceTime["kind"], string>> = {
  UNIFORM: "Between two times",
  ESTIMATE: "Around an estimate",
  EXPONENTIAL: "Random with a mean",
};

const SERVICE_FIELDS: Readonly<
  Record<ServiceTime["kind"], readonly [string, string | null]>
> = {
  UNIFORM: ["minMs", "maxMs"],
  ESTIMATE: ["estimatedMs", "variation"],
  EXPONENTIAL: ["meanMs", null],
};

const fieldId = (path: string): string => `field-${path}`;

interface EditorProps {
  readonly draft: ScenarioDraft;
  readonly errors: DraftErrors | null;
  readonly onChange: (draft: ScenarioDraft) => void;
}

function Classes({ draft, errors, onChange }: EditorProps): ReactNode {
  const { classes, stages } = draft;
  const total = classes.reduce((sum, { share }) => sum + Number(share), 0);
  const isWhole = Math.abs(total - 100) < 1e-6;
  const change = (id: string, next: Partial<ClassDraft>): void =>
    onChange({
      ...draft,
      classes: classes.map((entry) =>
        entry.id === id ? { ...entry, ...next } : entry,
      ),
    });
  const add = (): void => {
    const id = freeId(
      "type",
      classes.map((entry) => entry.id),
    );
    const model = classes[classes.length - 1]?.id ?? "";
    onChange({
      ...draft,
      classes: [
        ...classes,
        { id, name: "New type", share: "0", priority: "1" },
      ],
      // The new type starts with the times of the last one.
      stages: stages.map((stage) => ({
        ...stage,
        service: {
          ...stage.service,
          [id]: stage.service[model] ?? {
            kind: "EXPONENTIAL",
            first: "1",
            second: "",
          },
        },
      })),
    });
  };
  const remove = (id: string): void =>
    onChange({
      ...draft,
      classes: classes.filter((entry) => entry.id !== id),
      stages: stages.map((stage) => ({
        ...stage,
        service: Object.fromEntries(
          Object.entries(stage.service).filter(([classId]) => classId !== id),
        ),
      })),
    });
  return (
    <Section title="Types of work">
      <p
        className={styles.shares}
        data-invalid={!isWhole}
        id={fieldId("classes")}
        tabIndex={-1}
      >
        {isWhole
          ? "The shares add up to 100%."
          : `The shares add up to ${Number.isFinite(total) ? Number(total.toFixed(4)) : "an unknown value"}%. They must add up to 100%.`}
      </p>
      <ul className={styles.rows}>
        {classes.map((entry, index) => {
          const path = `classes[${index}]`;
          return (
            <li className={styles.row} key={entry.id}>
              <TextField
                error={errors?.[`${path}.name`]}
                id={fieldId(`${path}.name`)}
                label="Name"
                onChange={(event) =>
                  change(entry.id, { name: event.target.value })
                }
                value={entry.name}
              />
              <TextField
                error={errors?.[`${path}.probability`]}
                id={fieldId(`${path}.probability`)}
                inputMode="decimal"
                label="Share (%)"
                onChange={(event) =>
                  change(entry.id, { share: event.target.value })
                }
                value={entry.share}
              />
              <TextField
                error={errors?.[`${path}.priority`]}
                id={fieldId(`${path}.priority`)}
                inputMode="numeric"
                label="Priority (0 is first)"
                onChange={(event) =>
                  change(entry.id, { priority: event.target.value })
                }
                value={entry.priority}
              />
              <Button
                aria-label={`Remove type ${entry.name}`}
                disabled={classes.length === 1}
                onClick={() => remove(entry.id)}
              >
                Remove
              </Button>
            </li>
          );
        })}
      </ul>
      <Button
        disabled={classes.length >= SERIAL_LIMITS.maxClasses}
        onClick={add}
      >
        Add type
      </Button>
    </Section>
  );
}

function ServiceTimes({
  draft,
  errors,
  onChange,
  stage,
  path,
}: EditorProps & {
  readonly stage: StageDraft;
  readonly path: string;
}): ReactNode {
  const change = (id: string, next: Partial<ServiceDraft>): void =>
    onChange(
      updateStage(draft, stage.id, {
        service: {
          ...stage.service,
          [id]: { ...(stage.service[id] as ServiceDraft), ...next },
        },
      }),
    );
  return (
    <div className={styles.service}>
      {draft.classes.map(({ id, name }) => {
        const time = stage.service[id];
        if (time === undefined) {
          return null;
        }
        const [first, second] = SERVICE_FIELDS[time.kind];
        const base = `${path}.service.${id}`;
        const prefix = `${stage.name}, ${name}:`;
        return (
          <div className={styles.serviceRow} key={id}>
            <strong>{name}</strong>
            <SelectField
              aria-label={`${prefix} how long it takes`}
              label="Takes"
              onChange={(event) => {
                const kind = event.target.value as ServiceTime["kind"];
                change(id, {
                  kind,
                  second:
                    kind === "UNIFORM"
                      ? time.first
                      : kind === "ESTIMATE"
                        ? "20"
                        : "",
                });
              }}
              value={time.kind}
            >
              {Object.entries(SERVICE_KINDS).map(([kind, label]) => (
                <option key={kind} value={kind}>
                  {label}
                </option>
              ))}
            </SelectField>
            <TextField
              aria-label={`${prefix} ${first === "minMs" ? "shortest time" : first === "meanMs" ? "mean time" : "estimate"}`}
              error={errors?.[`${base}.${first}`]}
              id={fieldId(`${base}.${first}`)}
              inputMode="decimal"
              label={`${first === "minMs" ? "Shortest" : first === "meanMs" ? "Mean" : "Estimate"} (${draft.unit})`}
              onChange={(event) => change(id, { first: event.target.value })}
              value={time.first}
            />
            {second === null ? null : (
              <TextField
                aria-label={`${prefix} ${second === "maxMs" ? "longest time" : "variation"}`}
                error={errors?.[`${base}.${second}`]}
                id={fieldId(`${base}.${second}`)}
                inputMode="decimal"
                label={
                  second === "maxMs"
                    ? `Longest (${draft.unit})`
                    : "Varies by (\u00b1%)"
                }
                onChange={(event) => change(id, { second: event.target.value })}
                value={time.second}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

function Stages({ draft, errors, onChange }: EditorProps): ReactNode {
  const { stages } = draft;
  const move = (index: number, by: 1 | -1): void => {
    const next = [...stages];
    const [stage] = next.splice(index, 1);
    if (stage !== undefined) {
      next.splice(index + by, 0, stage);
      onChange({ ...draft, stages: next });
    }
  };
  const add = (): void => {
    const last = stages[stages.length - 1];
    if (last !== undefined) {
      const id = freeId(
        "stage",
        stages.map((stage) => stage.id),
      );
      onChange({
        ...draft,
        stages: [
          ...stages,
          { ...last, id, name: `Stage ${stages.length + 1}` },
        ],
      });
    }
  };
  return (
    <Section title="Stages, in the order work passes them">
      <ol className={styles.stages}>
        {stages.map((stage, index) => {
          const path = `stages[${index}]`;
          const change = (next: Partial<StageDraft>): void =>
            onChange(updateStage(draft, stage.id, next));
          return (
            <li className={styles.stage} key={stage.id}>
              <div className={styles.stageHead}>
                <h3>
                  {index + 1}. {stage.name}
                </h3>
                <Actions>
                  <Button
                    aria-label={`Move ${stage.name} earlier`}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  >
                    Earlier
                  </Button>
                  <Button
                    aria-label={`Move ${stage.name} later`}
                    disabled={index === stages.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    Later
                  </Button>
                  <Button
                    aria-label={`Remove stage ${stage.name}`}
                    disabled={stages.length === 1}
                    onClick={() =>
                      onChange({
                        ...draft,
                        stages: stages.filter(({ id }) => id !== stage.id),
                      })
                    }
                  >
                    Remove
                  </Button>
                </Actions>
              </div>
              <div className={styles.grid}>
                <TextField
                  error={errors?.[`${path}.name`]}
                  id={fieldId(`${path}.name`)}
                  label="Stage name"
                  onChange={(event) => change({ name: event.target.value })}
                  value={stage.name}
                />
                <TextField
                  error={errors?.[`${path}.capacity`]}
                  id={fieldId(`${path}.capacity`)}
                  label="Servers working in parallel"
                  max={SERIAL_LIMITS.maxCapacity}
                  min={1}
                  onChange={(event) => change({ capacity: event.target.value })}
                  type="number"
                  value={stage.capacity}
                />
                <SelectField
                  label="Queue rule"
                  onChange={(event) =>
                    change({
                      discipline: event.target
                        .value as StageDraft["discipline"],
                    })
                  }
                  value={stage.discipline}
                >
                  {Object.entries(DISCIPLINE_NAMES).map(([type, name]) => (
                    <option key={type} value={type}>
                      {name}
                    </option>
                  ))}
                </SelectField>
                {stage.discipline === "FIFO" ? null : (
                  <TextField
                    error={errors?.[`${path}.discipline.maxWaitMs`]}
                    hint="Whoever waited this long goes next, so nobody waits forever."
                    id={fieldId(`${path}.discipline.maxWaitMs`)}
                    inputMode="decimal"
                    label={`Longest fair wait (${draft.unit})`}
                    onChange={(event) =>
                      change({ maxWait: event.target.value })
                    }
                    value={stage.maxWait}
                  />
                )}
              </div>
              <ServiceTimes
                draft={draft}
                errors={errors}
                onChange={onChange}
                path={path}
                stage={stage}
              />
            </li>
          );
        })}
      </ol>
      <Button disabled={stages.length >= SERIAL_LIMITS.maxStages} onClick={add}>
        Add stage
      </Button>
    </Section>
  );
}

function Demand({ draft, errors, onChange }: EditorProps): ReactNode {
  const set = (change: Partial<ScenarioDraft>): void =>
    onChange({ ...draft, ...change });
  const setPatience = (change: Partial<ScenarioDraft["patience"]>): void =>
    set({ patience: { ...draft.patience, ...change } });
  return (
    <Section title="What arrives">
      <div className={styles.grid}>
        <TextField
          error={errors?.name}
          id={fieldId("name")}
          label="Scenario name"
          onChange={(event) => set({ name: event.target.value })}
          value={draft.name}
        />
        <TextField
          error={errors?.entities}
          id={fieldId("entities")}
          label="What moves through (plural)"
          onChange={(event) => set({ entities: event.target.value })}
          value={draft.entities}
        />
        <TextField
          error={errors?.["arrival.ratePerHour"]}
          id={fieldId("arrival.ratePerHour")}
          inputMode="decimal"
          label="Average arrivals per hour"
          onChange={(event) => set({ ratePerHour: event.target.value })}
          value={draft.ratePerHour}
        />
        <TextField
          error={errors?.["arrival.horizonMs"]}
          id={fieldId("arrival.horizonMs")}
          inputMode="decimal"
          label={`They arrive for (${TIME_UNITS[draft.horizonUnit].name})`}
          onChange={(event) => set({ horizon: event.target.value })}
          value={draft.horizon}
        />
        <TextField
          error={errors?.seed}
          hint="The same seed gives the same arrivals."
          id={fieldId("seed")}
          label="Random seed"
          onChange={(event) => set({ seed: event.target.value })}
          value={draft.seed}
        />
        <SelectField
          hint="Changing the unit converts all times."
          label="Unit for work and waiting times"
          onChange={(event) =>
            onChange(changeUnit(draft, event.target.value as TimeUnit))
          }
          value={draft.unit}
        >
          {Object.entries(TIME_UNITS).map(([unit, { name }]) => (
            <option key={unit} value={unit}>
              {name}
            </option>
          ))}
        </SelectField>
      </div>
      <label className={styles.check}>
        <input
          checked={draft.patience.enabled}
          onChange={(event) => {
            const { min, max } = draft.patience;
            setPatience({
              enabled: event.target.checked,
              min: min === "" ? "5" : min,
              max: max === "" ? "15" : max,
            });
          }}
          type="checkbox"
        />
        Some leave when the first queue takes too long
      </label>
      {draft.patience.enabled ? (
        <div className={styles.grid}>
          <TextField
            error={errors?.["patienceMs.min"]}
            id={fieldId("patienceMs.min")}
            inputMode="decimal"
            label={`Least patience (${draft.unit})`}
            onChange={(event) => setPatience({ min: event.target.value })}
            value={draft.patience.min}
          />
          <TextField
            error={errors?.["patienceMs.max"]}
            id={fieldId("patienceMs.max")}
            inputMode="decimal"
            label={`Most patience (${draft.unit})`}
            onChange={(event) => setPatience({ max: event.target.value })}
            value={draft.patience.max}
          />
        </div>
      ) : null}
      <details
        className={styles.advanced}
        open={
          errors !== null &&
          Object.keys(errors).some((path) =>
            /^(safety|arrival\.maxEntities)/.test(path),
          )
            ? true
            : undefined
        }
      >
        <summary>Limits that stop a run</summary>
        <div className={styles.grid}>
          <TextField
            error={errors?.["arrival.maxEntities"]}
            id={fieldId("arrival.maxEntities")}
            inputMode="numeric"
            label="Most arrivals"
            onChange={(event) => set({ maxEntities: event.target.value })}
            value={draft.maxEntities}
          />
          <TextField
            error={errors?.["safety.maxSimulatedTimeMs"]}
            id={fieldId("safety.maxSimulatedTimeMs")}
            inputMode="decimal"
            label={`Longest simulated time (${TIME_UNITS[draft.horizonUnit].name})`}
            onChange={(event) => set({ maxTime: event.target.value })}
            value={draft.maxTime}
          />
          <TextField
            error={errors?.["safety.maxEvents"]}
            id={fieldId("safety.maxEvents")}
            inputMode="numeric"
            label="Most scheduled events"
            onChange={(event) => set({ maxEvents: event.target.value })}
            value={draft.maxEvents}
          />
        </div>
      </details>
    </Section>
  );
}

function BuilderForm({
  initialSource,
  records,
}: {
  readonly initialSource: SourceId;
  readonly records: RecordsValue;
}): ReactNode {
  const router = useRouter();
  const [source, setSource] = useState(initialSource);
  const [draft, setDraft] = useState<ScenarioDraft>(() => {
    const scenario = findSource(initialSource, records);
    if (scenario === null) {
      throw new Error("The scenario does not exist.");
    }
    return draftFromScenario(scenario);
  });
  const [errors, setErrors] = useState<DraftErrors | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const summary = useRef<HTMLDivElement>(null);
  const savedId = source.startsWith("saved:") ? source.slice(6) : null;

  useEffect(() => {
    if (attempt > 0) {
      summary.current?.focus();
    }
  }, [attempt]);

  const change = (next: ScenarioDraft): void => {
    setDraft(next);
    setMessage(null);
    if (errors !== null) {
      setErrors(parseDraft(next).errors);
    }
  };
  const save = async (
    replace: string | undefined,
    open: boolean,
  ): Promise<void> => {
    const parsed = parseDraft(draft);
    setErrors(parsed.errors);
    if (parsed.scenario === null) {
      setAttempt(attempt + 1);
      return;
    }
    setSaving(true);
    try {
      const record = await records.save(
        "scenarios",
        { scenario: parsed.scenario },
        replace,
      );
      if (open) {
        router.push(`/simulate?saved=${record.id}`);
        return;
      }
      setSource(`saved:${record.id}`);
      setMessage(`"${record.scenario.name}" is saved in this browser.`);
    } catch (error) {
      setMessage(errorMessage(error));
    }
    setSaving(false);
  };

  return (
    <Page
      intro="Describe what arrives, which stages it passes, and how long each one takes. All numbers are assumptions that you choose."
      title="Scenario builder"
    >
      {errors === null ? null : (
        <div
          aria-labelledby="error-summary"
          className={styles.errors}
          ref={summary}
          role="alert"
          tabIndex={-1}
        >
          <h2 id="error-summary">Correct these fields before saving</h2>
          <ul>
            {Object.entries(errors).map(([path, text]) => (
              <li key={path}>
                <a
                  href={`#${fieldId(path)}`}
                  onClick={(event) => {
                    event.preventDefault();
                    document.getElementById(fieldId(path))?.focus();
                  }}
                >
                  {labelFor(path, draft)}: {text}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
      {records.status === "unavailable" ? (
        <Notice tone="bad">
          <p>{records.error}</p>
        </Notice>
      ) : null}
      <Section title="Start from">
        <div className={styles.grid}>
          <SourceSelect
            label="Template or saved scenario"
            onChange={(next) => {
              const scenario = findSource(next, records);
              if (scenario !== null) {
                setSource(next);
                setDraft(draftFromScenario(scenario));
                setErrors(null);
                setMessage(null);
              }
            }}
            records={records}
            value={source}
          />
        </div>
      </Section>
      <Demand draft={draft} errors={errors} onChange={change} />
      <Classes draft={draft} errors={errors} onChange={change} />
      <Stages draft={draft} errors={errors} onChange={change} />
      <div className={styles.foot}>
        <Button
          disabled={saving || records.status !== "ready"}
          onClick={() => void save(savedId ?? undefined, true)}
          variant="primary"
        >
          Save and open in studio
        </Button>
        <Button
          disabled={saving || records.status !== "ready"}
          onClick={() => void save(savedId ?? undefined, false)}
        >
          {savedId === null ? "Save" : "Save changes"}
        </Button>
        {savedId === null ? null : (
          <Button disabled={saving} onClick={() => void save(undefined, false)}>
            Save as a copy
          </Button>
        )}
        <p role="status">{message}</p>
      </div>
    </Page>
  );
}

const FIELD_NAMES: Readonly<Record<string, string>> = {
  name: "Name",
  entities: "What moves through",
  seed: "Random seed",
  "arrival.ratePerHour": "Arrivals per hour",
  "arrival.horizonMs": "Arrival period",
  "arrival.maxEntities": "Most arrivals",
  "patienceMs.min": "Least patience",
  "patienceMs.max": "Most patience",
  "safety.maxEvents": "Most scheduled events",
  "safety.maxSimulatedTimeMs": "Longest simulated time",
  classes: "Types of work",
  capacity: "servers",
  probability: "share",
  priority: "priority",
  "discipline.maxWaitMs": "longest fair wait",
  minMs: "shortest time",
  maxMs: "longest time",
  estimatedMs: "estimate",
  variation: "variation",
  meanMs: "mean time",
};

/** For example `stages[1].service.bulky.minMs` as "Packing, Bulky shortest time". */
export function labelFor(path: string, draft: ScenarioDraft): string {
  const [, list, index, rest = ""] =
    /^(classes|stages)\[(\d+)\]\.(.+)$/.exec(path) ?? [];
  if (list === undefined) {
    return FIELD_NAMES[path] ?? path;
  }
  const owner =
    (list === "stages" ? draft.stages : draft.classes)[Number(index)]?.name ||
    `Number ${Number(index) + 1}`;
  const [, classId, field] = /^service\.([^.]+)\.(.+)$/.exec(rest) ?? [];
  if (classId === undefined) {
    return `${owner}, ${(FIELD_NAMES[rest] ?? rest).toLowerCase()}`;
  }
  const className = draft.classes.find(({ id }) => id === classId)?.name;
  return `${owner}, ${className ?? classId} ${FIELD_NAMES[field ?? ""] ?? field}`;
}

export function ScenarioBuilder({
  template,
  savedId,
}: {
  readonly template: string | null;
  readonly savedId: string | null;
}): ReactNode {
  const records = useRecords();
  const source: SourceId =
    savedId === null
      ? `template:${template ?? "restaurant"}`
      : `saved:${savedId}`;
  if (savedId !== null && records.status === "loading") {
    return (
      <Page title="Scenario builder">
        <p>Reading saved scenarios.</p>
      </Page>
    );
  }
  if (findSource(source, records) === null) {
    return (
      <Page title="Scenario builder">
        <Notice tone="bad">
          <p>This scenario is not in this browser. It may have been deleted.</p>
        </Notice>
      </Page>
    );
  }
  return <BuilderForm initialSource={source} key={source} records={records} />;
}
