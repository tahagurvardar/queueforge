"use client";

import {
  useRef,
  useState,
  type FormEvent,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import {
  DEFAULT_SCENARIO,
  PUBLIC_LIMITS,
  type ScenarioConfig,
} from "@queueforge/sim-core";

import { Button, Panel } from "@/components/ui";

import {
  draftToScenario,
  probabilityTotal,
  scenarioToDraft,
  validateScenarioDraft,
  type ScenarioDraft,
} from "./scenario-draft";
import { SIMULATION_PRESETS, getPreset, type PresetId } from "../presets";

export type ScenarioSource = "preset" | "custom";

interface DraftFieldProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "id" | "name" | "onChange" | "value"
> {
  readonly field: string;
  readonly label: string;
  readonly unit?: string;
  readonly hint?: string;
  readonly value: string;
  readonly error?: string | undefined;
  readonly onValueChange: (value: string) => void;
}

function DraftField({
  field,
  label,
  unit,
  hint,
  value,
  error,
  onValueChange,
  ...inputProperties
}: DraftFieldProps): ReactNode {
  const inputId = `custom-${field.replaceAll(".", "-")}`;
  const descriptionId = `${inputId}-description`;
  const errorId = `${inputId}-error`;
  const externalDescription = inputProperties["aria-describedby"];
  return (
    <label
      className={`field builder-field ${error === undefined ? "" : "field--error"}`}
    >
      <span>
        {label}
        {unit === undefined ? null : (
          <small className="field__unit">{unit}</small>
        )}
      </span>
      <input
        {...inputProperties}
        aria-describedby={
          [
            externalDescription,
            hint === undefined ? null : descriptionId,
            error === undefined ? null : errorId,
          ]
            .filter(Boolean)
            .join(" ") || undefined
        }
        aria-invalid={error === undefined ? undefined : true}
        id={inputId}
        name={field}
        onChange={(event) => {
          onValueChange(event.target.value);
        }}
        value={value}
      />
      {hint === undefined ? null : <small id={descriptionId}>{hint}</small>}
      {error === undefined ? null : (
        <small className="field-error" id={errorId}>
          {error}
        </small>
      )}
    </label>
  );
}

function formatLimit(milliseconds: number): string {
  const hours = milliseconds / 3_600_000;
  return Number.isInteger(hours) ? `${hours}h` : `${milliseconds / 60_000}m`;
}

function SafetySummary(): ReactNode {
  return (
    <div className="safety-summary">
      <strong>Enforced public safety limits</strong>
      <dl>
        <div>
          <dt>Customers</dt>
          <dd>{PUBLIC_LIMITS.maxCustomers}</dd>
        </div>
        <div>
          <dt>Resources / stage</dt>
          <dd>{PUBLIC_LIMITS.maxResourcesPerStage}</dd>
        </div>
        <div>
          <dt>Events</dt>
          <dd>{PUBLIC_LIMITS.maxEvents.toLocaleString()}</dd>
        </div>
        <div>
          <dt>Simulated time</dt>
          <dd>{formatLimit(PUBLIC_LIMITS.maxSimulatedTimeMs)}</dd>
        </div>
      </dl>
      <small>The Worker independently enforces these limits again.</small>
    </div>
  );
}

export function ScenarioBuilder({
  source,
  selectedPresetId,
  customDraft,
  canUseWorker,
  hasActiveRun,
  draftDiffersFromActive,
  onSourceChange,
  onPresetChange,
  onDraftChange,
  onInitialise,
  purpose = "simulation",
}: {
  readonly source: ScenarioSource;
  readonly selectedPresetId: PresetId;
  readonly customDraft: ScenarioDraft;
  readonly canUseWorker: boolean;
  readonly hasActiveRun: boolean;
  readonly draftDiffersFromActive: boolean;
  readonly onSourceChange: (source: ScenarioSource) => void;
  readonly onPresetChange: (presetId: PresetId) => void;
  readonly onDraftChange: (draft: ScenarioDraft) => void;
  readonly onInitialise: (
    scenario: ScenarioConfig,
    source: ScenarioSource,
    presetId: PresetId | null,
  ) => void;
  readonly purpose?: "simulation" | "comparison";
}): ReactNode {
  const [fieldErrors, setFieldErrors] = useState<
    Readonly<Record<string, string>>
  >({});
  const [formErrors, setFormErrors] = useState<readonly string[]>([]);
  const errorSummaryRef = useRef<HTMLDivElement>(null);
  const selectedPreset = getPreset(selectedPresetId);
  const total = probabilityTotal(customDraft);
  const isComparison = purpose === "comparison";

  const replaceDraft = (draft: ScenarioDraft): void => {
    setFieldErrors({});
    setFormErrors([]);
    onDraftChange(structuredClone(draft));
  };

  const updateDraft = <K extends keyof ScenarioDraft>(
    key: K,
    value: ScenarioDraft[K],
  ): void => {
    replaceDraft({ ...customDraft, [key]: value });
  };

  const updateComplexity = (
    complexity: keyof ScenarioDraft["complexity"],
    key: keyof ScenarioDraft["complexity"][typeof complexity],
    value: string,
  ): void => {
    replaceDraft({
      ...customDraft,
      complexity: {
        ...customDraft.complexity,
        [complexity]: {
          ...customDraft.complexity[complexity],
          [key]: value,
        },
      },
    });
  };

  const submitCustom = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const validation = validateScenarioDraft(customDraft);
    if (!validation.valid || validation.scenario === null) {
      setFieldErrors(validation.fieldErrors);
      setFormErrors(validation.errors);
      window.setTimeout(() => {
        errorSummaryRef.current?.focus();
      }, 0);
      return;
    }
    setFieldErrors({});
    setFormErrors([]);
    onInitialise(draftToScenario(customDraft), "custom", null);
  };

  return (
    <Panel
      className="scenario-builder"
      eyebrow="1 · Scenario source"
      title={
        isComparison ? "Configure the comparison" : "Configure the next run"
      }
    >
      <div className="source-switch" aria-label="Scenario source">
        <Button
          aria-pressed={source === "preset"}
          className={source === "preset" ? "source-switch__active" : ""}
          onClick={() => {
            onSourceChange("preset");
          }}
          type="button"
        >
          Use preset
        </Button>
        <Button
          aria-pressed={source === "custom"}
          className={source === "custom" ? "source-switch__active" : ""}
          onClick={() => {
            onSourceChange("custom");
          }}
          type="button"
        >
          Use custom scenario
        </Button>
      </div>

      {source === "preset" ? (
        <div className="builder-mode">
          <fieldset className="preset-list">
            <legend>Synthetic presets</legend>
            {SIMULATION_PRESETS.map((preset) => (
              <label
                className={
                  selectedPresetId === preset.id
                    ? "preset-option preset-option--selected"
                    : "preset-option"
                }
                key={preset.id}
              >
                <input
                  checked={selectedPresetId === preset.id}
                  name="preset"
                  onChange={() => {
                    onPresetChange(preset.id);
                  }}
                  type="radio"
                  value={preset.id}
                />
                <span>
                  <strong>{preset.name}</strong>
                  <small>{preset.description}</small>
                </span>
              </label>
            ))}
          </fieldset>
          <dl className="preset-meta">
            <div>
              <dt>Seed</dt>
              <dd>{selectedPreset.config.seed}</dd>
            </div>
            <div>
              <dt>Strategy</dt>
              <dd>
                {selectedPreset.config.kitchenStrategy === "SEPT_AGING"
                  ? "SEPT with ageing"
                  : "FIFO"}
              </dd>
            </div>
            <div>
              <dt>Arrivals</dt>
              <dd>{selectedPreset.config.arrival.ratePerHour}/hr</dd>
            </div>
          </dl>
          <div className="builder-actions">
            <Button
              disabled={!canUseWorker}
              onClick={() => {
                onInitialise(
                  structuredClone(selectedPreset.config),
                  "preset",
                  selectedPresetId,
                );
              }}
              type="button"
              variant="primary"
            >
              {isComparison
                ? "Compare selected preset"
                : hasActiveRun
                  ? "Reinitialise selected preset"
                  : "Initialise selected preset"}
            </Button>
            <Button
              onClick={() => {
                replaceDraft(scenarioToDraft(selectedPreset.config));
                onSourceChange("custom");
              }}
              type="button"
            >
              Copy selected preset to custom
            </Button>
          </div>
        </div>
      ) : (
        <form className="custom-form" noValidate onSubmit={submitCustom}>
          {formErrors.length === 0 ? null : (
            <div
              className="error-summary"
              ref={errorSummaryRef}
              role="alert"
              tabIndex={-1}
            >
              <strong>Custom scenario needs attention</strong>
              <p>
                No INITIALISE command was sent. Fix these fields and try again.
              </p>
              <ul>
                {formErrors.map((error, index) => (
                  <li key={`${error}-${index}`}>{error}</li>
                ))}
              </ul>
            </div>
          )}

          <fieldset className="builder-section">
            <legend>Identity</legend>
            <div className="builder-fields">
              <DraftField
                error={fieldErrors.name}
                field="name"
                label="Scenario name"
                maxLength={100}
                onValueChange={(value) => {
                  updateDraft("name", value);
                }}
                required
                value={customDraft.name}
              />
              <DraftField
                error={fieldErrors.seed}
                field="seed"
                hint="Identical settings and seed reproduce the same workload."
                label="Deterministic seed"
                maxLength={200}
                onValueChange={(value) => {
                  updateDraft("seed", value);
                }}
                required
                value={customDraft.seed}
              />
            </div>
          </fieldset>

          <fieldset className="builder-section">
            <legend>Customer arrivals</legend>
            <div className="builder-fields builder-fields--three">
              <DraftField
                error={fieldErrors.arrivalRatePerHour}
                field="arrivalRatePerHour"
                label="Average arrivals"
                onValueChange={(value) => {
                  updateDraft("arrivalRatePerHour", value);
                }}
                step="any"
                type="number"
                unit="per simulated hour"
                value={customDraft.arrivalRatePerHour}
              />
              <DraftField
                error={fieldErrors.arrivalHorizonMinutes}
                field="arrivalHorizonMinutes"
                label="Arrival horizon"
                onValueChange={(value) => {
                  updateDraft("arrivalHorizonMinutes", value);
                }}
                step="any"
                type="number"
                unit="simulated minutes"
                value={customDraft.arrivalHorizonMinutes}
              />
              <DraftField
                error={fieldErrors.maximumCustomers}
                field="maximumCustomers"
                label="Maximum generated customers"
                onValueChange={(value) => {
                  updateDraft("maximumCustomers", value);
                }}
                step="1"
                type="number"
                value={customDraft.maximumCustomers}
              />
            </div>
          </fieldset>

          <fieldset className="builder-section">
            <legend>Operational resources</legend>
            <div className="builder-fields builder-fields--three">
              {(
                [
                  ["orderStations", "Order-taking stations"],
                  ["kitchenWorkers", "Kitchen workers"],
                  ["pickupStations", "Pickup stations"],
                ] as const
              ).map(([field, label]) => (
                <DraftField
                  error={fieldErrors[field]}
                  field={field}
                  key={field}
                  label={label}
                  onValueChange={(value) => {
                    updateDraft(field, value);
                  }}
                  step="1"
                  type="number"
                  value={customDraft[field]}
                />
              ))}
            </div>
          </fieldset>

          <fieldset className="builder-section">
            <legend>Kitchen strategy</legend>
            <div className="strategy-options">
              <label>
                <input
                  checked={customDraft.kitchenStrategy === "FIFO"}
                  name="kitchenStrategy"
                  onChange={() => {
                    updateDraft("kitchenStrategy", "FIFO");
                  }}
                  type="radio"
                  value="FIFO"
                />
                <span>
                  <strong>FIFO</strong>
                  <small>
                    Prioritises arrival order for transparent fairness.
                  </small>
                </span>
              </label>
              <label>
                <input
                  checked={customDraft.kitchenStrategy === "SEPT_AGING"}
                  name="kitchenStrategy"
                  onChange={() => {
                    updateDraft("kitchenStrategy", "SEPT_AGING");
                  }}
                  type="radio"
                  value="SEPT_AGING"
                />
                <span>
                  <strong>SEPT with ageing</strong>
                  <small>
                    Prioritises lower estimated work while protecting orders
                    that wait too long.
                  </small>
                </span>
              </label>
            </div>
            {customDraft.kitchenStrategy === "SEPT_AGING" ||
            fieldErrors.ageingMaximumWaitMinutes !== undefined ? (
              <DraftField
                error={fieldErrors.ageingMaximumWaitMinutes}
                field="ageingMaximumWaitMinutes"
                label="Maximum wait before ageing protection"
                onValueChange={(value) => {
                  updateDraft("ageingMaximumWaitMinutes", value);
                }}
                step="any"
                type="number"
                unit="simulated minutes"
                value={customDraft.ageingMaximumWaitMinutes}
              />
            ) : null}
            <p className="builder-explainer">
              Both strategies expose different efficiency and fairness
              trade-offs; neither is universally superior.
            </p>
          </fieldset>

          <fieldset className="builder-section">
            <legend>Order mix and estimated preparation</legend>
            <p
              className={
                fieldErrors.probabilityTotal === undefined
                  ? "probability-total"
                  : "probability-total probability-total--error"
              }
              id="probability-total"
            >
              Current total:{" "}
              <strong>{total === null ? "Invalid" : `${total}%`}</strong>
              {fieldErrors.probabilityTotal === undefined
                ? " — must equal exactly 100%."
                : ` — ${fieldErrors.probabilityTotal}`}
            </p>
            <div className="complexity-grid">
              {(["SIMPLE", "STANDARD", "COMPLEX"] as const).map(
                (complexity) => {
                  const prefix = `complexity.${complexity}`;
                  const label = `${complexity[0]}${complexity.slice(1).toLowerCase()}`;
                  const values = customDraft.complexity[complexity];
                  return (
                    <fieldset className="complexity-card" key={complexity}>
                      <legend>{label}</legend>
                      <DraftField
                        aria-describedby="probability-total"
                        error={fieldErrors[`${prefix}.probabilityPercent`]}
                        field={`${prefix}.probabilityPercent`}
                        label={`${label} share`}
                        onValueChange={(value) => {
                          updateComplexity(
                            complexity,
                            "probabilityPercent",
                            value,
                          );
                        }}
                        step="any"
                        type="number"
                        unit="%"
                        value={values.probabilityPercent}
                      />
                      <DraftField
                        error={fieldErrors[`${prefix}.estimatedWorkMinutes`]}
                        field={`${prefix}.estimatedWorkMinutes`}
                        hint="Scheduling uses this estimate, not hidden actual duration."
                        label="Estimated preparation"
                        onValueChange={(value) => {
                          updateComplexity(
                            complexity,
                            "estimatedWorkMinutes",
                            value,
                          );
                        }}
                        step="any"
                        type="number"
                        unit="simulated minutes"
                        value={values.estimatedWorkMinutes}
                      />
                    </fieldset>
                  );
                },
              )}
            </div>
          </fieldset>

          <fieldset className="builder-section">
            <legend>Customer patience</legend>
            <p className="builder-explainer">
              A customer can abandon only before order-taking begins.
            </p>
            <div className="builder-fields">
              <DraftField
                error={fieldErrors.patienceMinimumMinutes}
                field="patienceMinimumMinutes"
                label="Minimum patience"
                onValueChange={(value) => {
                  updateDraft("patienceMinimumMinutes", value);
                }}
                step="any"
                type="number"
                unit="simulated minutes"
                value={customDraft.patienceMinimumMinutes}
              />
              <DraftField
                error={fieldErrors.patienceMaximumMinutes}
                field="patienceMaximumMinutes"
                label="Maximum patience"
                onValueChange={(value) => {
                  updateDraft("patienceMaximumMinutes", value);
                }}
                step="any"
                type="number"
                unit="simulated minutes"
                value={customDraft.patienceMaximumMinutes}
              />
            </div>
          </fieldset>

          <details className="advanced-assumptions">
            <summary>Advanced service assumptions</summary>
            <p>
              These bounded timings remain synthetic. Values use simulated
              seconds.
            </p>
            {(["SIMPLE", "STANDARD", "COMPLEX"] as const).map((complexity) => {
              const prefix = `complexity.${complexity}`;
              const values = customDraft.complexity[complexity];
              const label = `${complexity[0]}${complexity.slice(1).toLowerCase()} order-taking`;
              return (
                <div className="builder-fields" key={complexity}>
                  <DraftField
                    error={fieldErrors[`${prefix}.orderTakingMinimumSeconds`]}
                    field={`${prefix}.orderTakingMinimumSeconds`}
                    label={`${label} minimum`}
                    onValueChange={(value) => {
                      updateComplexity(
                        complexity,
                        "orderTakingMinimumSeconds",
                        value,
                      );
                    }}
                    step="any"
                    type="number"
                    unit="simulated seconds"
                    value={values.orderTakingMinimumSeconds}
                  />
                  <DraftField
                    error={fieldErrors[`${prefix}.orderTakingMaximumSeconds`]}
                    field={`${prefix}.orderTakingMaximumSeconds`}
                    label={`${label} maximum`}
                    onValueChange={(value) => {
                      updateComplexity(
                        complexity,
                        "orderTakingMaximumSeconds",
                        value,
                      );
                    }}
                    step="any"
                    type="number"
                    unit="simulated seconds"
                    value={values.orderTakingMaximumSeconds}
                  />
                </div>
              );
            })}
            <div className="builder-fields">
              <DraftField
                error={fieldErrors.pickupMinimumSeconds}
                field="pickupMinimumSeconds"
                label="Pickup minimum"
                onValueChange={(value) => {
                  updateDraft("pickupMinimumSeconds", value);
                }}
                step="any"
                type="number"
                unit="simulated seconds"
                value={customDraft.pickupMinimumSeconds}
              />
              <DraftField
                error={fieldErrors.pickupMaximumSeconds}
                field="pickupMaximumSeconds"
                label="Pickup maximum"
                onValueChange={(value) => {
                  updateDraft("pickupMaximumSeconds", value);
                }}
                step="any"
                type="number"
                unit="simulated seconds"
                value={customDraft.pickupMaximumSeconds}
              />
            </div>
          </details>

          <SafetySummary />

          {draftDiffersFromActive ? (
            <p className="inline-notice" role="status">
              {isComparison
                ? "This custom draft differs from the last compared configuration."
                : "This custom draft differs from the active Worker run. Editing never changes that run; initialise explicitly to replace it."}
            </p>
          ) : null}

          <div className="builder-actions">
            <Button disabled={!canUseWorker} type="submit" variant="primary">
              {isComparison
                ? "Compare custom scenario"
                : hasActiveRun
                  ? "Reinitialise custom scenario"
                  : "Initialise custom scenario"}
            </Button>
            <Button
              onClick={() => {
                replaceDraft(scenarioToDraft(DEFAULT_SCENARIO));
              }}
              type="button"
            >
              Restore QueueForge defaults
            </Button>
            <Button
              onClick={() => {
                replaceDraft(scenarioToDraft(selectedPreset.config));
              }}
              type="button"
            >
              Copy selected preset to custom
            </Button>
          </div>
        </form>
      )}

      {draftDiffersFromActive && source === "preset" ? (
        <p className="inline-notice" role="status">
          {isComparison
            ? "The selected preset differs from the last compared configuration."
            : "The selected preset is not the active Worker configuration. Initialise it explicitly to replace the current run."}
        </p>
      ) : null}
    </Panel>
  );
}
