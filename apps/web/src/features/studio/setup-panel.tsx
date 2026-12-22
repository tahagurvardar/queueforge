"use client";

import type { FormEvent, ReactNode } from "react";

import { Button, ButtonLink, SelectField, TextField } from "@/components/kit";
import type { RecordsValue } from "@/features/records/records-provider";
import {
  updateStage,
  type DraftErrors,
  type ScenarioDraft,
  type StageDraft,
} from "@/features/scenarios/draft";
import { SourceSelect, type SourceId } from "@/features/scenarios/sources";

import { DISCIPLINE_NAMES } from "./labels";
import styles from "./studio.module.css";

/** The settings people change most. The scenario builder has all of them. */
export function SetupPanel({
  source,
  records,
  draft,
  errors,
  running,
  changed,
  onSource,
  onChange,
  onRun,
}: {
  readonly source: SourceId;
  readonly records: Pick<RecordsValue, "scenarios">;
  readonly draft: ScenarioDraft;
  readonly errors: DraftErrors | null;
  readonly running: boolean;
  /** The settings differ from the run on screen. */
  readonly changed: boolean;
  readonly onSource: (source: SourceId) => void;
  readonly onChange: (draft: ScenarioDraft) => void;
  readonly onRun: () => void;
}): ReactNode {
  const set = (change: Partial<ScenarioDraft>): void =>
    onChange({ ...draft, ...change });
  const shown = new Set([
    "arrival.ratePerHour",
    "arrival.horizonMs",
    "seed",
    ...draft.stages.map((_, index) => `stages[${index}].capacity`),
  ]);
  const hidden = Object.entries(errors ?? {}).filter(
    ([path]) => !shown.has(path),
  );
  const [kind, id] = source.split(":", 2);
  return (
    <aside aria-label="Setup" className={styles.setup}>
      <h1>Simulation studio</h1>
      <form
        className={styles.form}
        noValidate
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          onRun();
        }}
      >
        <SourceSelect onChange={onSource} records={records} value={source} />
        <div className={styles.pair}>
          <TextField
            error={errors?.["arrival.ratePerHour"]}
            inputMode="decimal"
            label="Arrivals per hour"
            onChange={(event) => set({ ratePerHour: event.target.value })}
            value={draft.ratePerHour}
          />
          <TextField
            error={errors?.["arrival.horizonMs"]}
            inputMode="decimal"
            label={`Arrive for (${draft.horizonUnit})`}
            onChange={(event) => set({ horizon: event.target.value })}
            value={draft.horizon}
          />
        </div>
        <TextField
          error={errors?.seed}
          label="Random seed"
          onChange={(event) => set({ seed: event.target.value })}
          value={draft.seed}
        />
        {draft.stages.map((stage, index) => (
          <div
            aria-labelledby={`setup-${stage.id}`}
            className={styles.stage}
            key={stage.id}
            role="group"
          >
            <h2 id={`setup-${stage.id}`}>{stage.name}</h2>
            <SelectField
              aria-label={`Queue rule at ${stage.name}`}
              label="Queue rule"
              onChange={(event) =>
                onChange(
                  updateStage(draft, stage.id, {
                    discipline: event.target.value as StageDraft["discipline"],
                  }),
                )
              }
              value={stage.discipline}
            >
              {Object.entries(DISCIPLINE_NAMES).map(([type, name]) => (
                <option key={type} value={type}>
                  {name}
                </option>
              ))}
            </SelectField>
            <TextField
              aria-label={`Servers at ${stage.name}`}
              error={errors?.[`stages[${index}].capacity`]}
              label="Servers"
              max={64}
              min={1}
              onChange={(event) =>
                onChange(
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
        <div className={styles.runRow}>
          {hidden.length === 0 ? null : (
            <p role="alert">
              {hidden[0]?.[1]} Open the scenario builder to correct it.
            </p>
          )}
          <Button disabled={running} type="submit" variant="primary">
            {running ? "Running" : "Run simulation"}
          </Button>
          {changed ? (
            <p>The line still shows the previous settings. Run to update it.</p>
          ) : null}
          <ButtonLink
            href={`/scenarios?${kind}=${encodeURIComponent(id ?? "")}`}
          >
            Open in scenario builder
          </ButtonLink>
        </div>
      </form>
    </aside>
  );
}
