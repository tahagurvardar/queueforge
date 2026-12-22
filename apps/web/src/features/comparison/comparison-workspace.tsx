"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  DEFAULT_SCENARIO,
  type ScenarioConfig,
  type SimulationSummary,
} from "@queueforge/sim-core";

import { Button, Panel, StatusBadge } from "@/components/ui";
import { usePersistence } from "@/features/persistence/persistence-provider";
import { ActiveConfigurationSummary } from "@/features/simulation/active-configuration-summary";
import {
  ScenarioBuilder,
  type ScenarioSource,
} from "@/features/simulation/builder/scenario-builder";
import {
  scenarioToDraft,
  validateScenarioDraft,
  type ScenarioDraft,
} from "@/features/simulation/builder/scenario-draft";
import { getPreset, type PresetId } from "@/features/simulation/presets";

import { useComparisonWorker } from "./use-comparison-worker";

function formatNumber(value: number, digits = 2): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(digits);
}

interface MetricRow {
  readonly label: string;
  readonly fifo: number;
  readonly sept: number;
  readonly unit: string;
}

function comparisonRows(
  fifo: SimulationSummary,
  sept: SimulationSummary,
): readonly MetricRow[] {
  return [
    {
      label: "Completed customers",
      fifo: fifo.metrics.completedCustomers,
      sept: sept.metrics.completedCustomers,
      unit: "",
    },
    {
      label: "Abandoned customers",
      fifo: fifo.metrics.abandonedCustomers,
      sept: sept.metrics.abandonedCustomers,
      unit: "",
    },
    {
      label: "Abandonment rate",
      fifo: fifo.metrics.abandonmentRate,
      sept: sept.metrics.abandonmentRate,
      unit: " ratio",
    },
    {
      label: "Throughput",
      fifo: fifo.metrics.throughputPerHour,
      sept: sept.metrics.throughputPerHour,
      unit: "/hr",
    },
    {
      label: "Mean order wait",
      fifo: fifo.metrics.orderWait.meanMs,
      sept: sept.metrics.orderWait.meanMs,
      unit: " ms",
    },
    {
      label: "Maximum order wait",
      fifo: fifo.metrics.orderWait.maximumMs,
      sept: sept.metrics.orderWait.maximumMs,
      unit: " ms",
    },
    {
      label: "P95 order wait",
      fifo: fifo.metrics.orderWait.p95Ms,
      sept: sept.metrics.orderWait.p95Ms,
      unit: " ms",
    },
    {
      label: "Mean kitchen wait",
      fifo: fifo.metrics.kitchenWait.meanMs,
      sept: sept.metrics.kitchenWait.meanMs,
      unit: " ms",
    },
    {
      label: "Maximum kitchen wait",
      fifo: fifo.metrics.kitchenWait.maximumMs,
      sept: sept.metrics.kitchenWait.maximumMs,
      unit: " ms",
    },
    {
      label: "P95 kitchen wait",
      fifo: fifo.metrics.kitchenWait.p95Ms,
      sept: sept.metrics.kitchenWait.p95Ms,
      unit: " ms",
    },
    {
      label: "Mean pickup wait",
      fifo: fifo.metrics.pickupWait.meanMs,
      sept: sept.metrics.pickupWait.meanMs,
      unit: " ms",
    },
    {
      label: "Maximum pickup wait",
      fifo: fifo.metrics.pickupWait.maximumMs,
      sept: sept.metrics.pickupWait.maximumMs,
      unit: " ms",
    },
    {
      label: "P95 pickup wait",
      fifo: fifo.metrics.pickupWait.p95Ms,
      sept: sept.metrics.pickupWait.p95Ms,
      unit: " ms",
    },
    {
      label: "Mean lead time",
      fifo: fifo.metrics.leadTime.meanMs,
      sept: sept.metrics.leadTime.meanMs,
      unit: " ms",
    },
    {
      label: "Maximum lead time",
      fifo: fifo.metrics.leadTime.maximumMs,
      sept: sept.metrics.leadTime.maximumMs,
      unit: " ms",
    },
    {
      label: "P95 lead time",
      fifo: fifo.metrics.leadTime.p95Ms,
      sept: sept.metrics.leadTime.p95Ms,
      unit: " ms",
    },
    {
      label: "Mean ordering queue",
      fifo: fifo.metrics.queue.ordering.averageLength,
      sept: sept.metrics.queue.ordering.averageLength,
      unit: "",
    },
    {
      label: "Maximum ordering queue",
      fifo: fifo.metrics.queue.ordering.maximumLength,
      sept: sept.metrics.queue.ordering.maximumLength,
      unit: "",
    },
    {
      label: "Mean kitchen queue",
      fifo: fifo.metrics.queue.kitchen.averageLength,
      sept: sept.metrics.queue.kitchen.averageLength,
      unit: "",
    },
    {
      label: "Maximum kitchen queue",
      fifo: fifo.metrics.queue.kitchen.maximumLength,
      sept: sept.metrics.queue.kitchen.maximumLength,
      unit: "",
    },
    {
      label: "Mean pickup queue",
      fifo: fifo.metrics.queue.pickup.averageLength,
      sept: sept.metrics.queue.pickup.averageLength,
      unit: "",
    },
    {
      label: "Maximum pickup queue",
      fifo: fifo.metrics.queue.pickup.maximumLength,
      sept: sept.metrics.queue.pickup.maximumLength,
      unit: "",
    },
    {
      label: "Ordering utilisation",
      fifo: fifo.metrics.utilisation.ORDER_STATION,
      sept: sept.metrics.utilisation.ORDER_STATION,
      unit: " ratio",
    },
    {
      label: "Kitchen utilisation",
      fifo: fifo.metrics.utilisation.KITCHEN_WORKER,
      sept: sept.metrics.utilisation.KITCHEN_WORKER,
      unit: " ratio",
    },
    {
      label: "Pickup utilisation",
      fifo: fifo.metrics.utilisation.PICKUP_STATION,
      sept: sept.metrics.utilisation.PICKUP_STATION,
      unit: " ratio",
    },
    {
      label: "Simple mean kitchen wait",
      fifo: fifo.metrics.kitchenWaitByComplexity.SIMPLE.meanMs,
      sept: sept.metrics.kitchenWaitByComplexity.SIMPLE.meanMs,
      unit: " ms",
    },
    {
      label: "Standard mean kitchen wait",
      fifo: fifo.metrics.kitchenWaitByComplexity.STANDARD.meanMs,
      sept: sept.metrics.kitchenWaitByComplexity.STANDARD.meanMs,
      unit: " ms",
    },
    {
      label: "Complex mean kitchen wait",
      fifo: fifo.metrics.kitchenWaitByComplexity.COMPLEX.meanMs,
      sept: sept.metrics.kitchenWaitByComplexity.COMPLEX.meanMs,
      unit: " ms",
    },
    {
      label: "Orders over ageing threshold",
      fifo: fifo.metrics.ordersOverAgeingThreshold,
      sept: sept.metrics.ordersOverAgeingThreshold,
      unit: "",
    },
  ];
}

export function ComparisonWorkspace({
  initialScenarioId,
}: {
  readonly initialScenarioId: string | null;
}): ReactNode {
  const persistence = usePersistence();
  const controller = useComparisonWorker();
  const [source, setSource] = useState<ScenarioSource>("preset");
  const [selectedPresetId, setSelectedPresetId] =
    useState<PresetId>("steady-lunch");
  const [customDraft, setCustomDraft] = useState<ScenarioDraft>(() =>
    scenarioToDraft(DEFAULT_SCENARIO),
  );
  const [submittedConfig, setSubmittedConfig] = useState<ScenarioConfig | null>(
    null,
  );
  const [submittedSource, setSubmittedSource] = useState<ScenarioSource | null>(
    null,
  );
  const [submittedPresetId, setSubmittedPresetId] = useState<PresetId | null>(
    null,
  );
  const [selectedSavedScenarioId, setSelectedSavedScenarioId] = useState("");
  const [notice, setNotice] = useState("");
  const [savedPairIds, setSavedPairIds] = useState<readonly string[] | null>(
    null,
  );
  const loadedInitial = useRef(false);
  const customValidation = useMemo(
    () => validateScenarioDraft(customDraft),
    [customDraft],
  );
  const selectedScenario =
    source === "preset"
      ? getPreset(selectedPresetId).config
      : customValidation.scenario;

  useEffect(() => {
    if (
      loadedInitial.current ||
      initialScenarioId === null ||
      persistence.loading
    ) {
      return;
    }
    loadedInitial.current = true;
    const record = persistence.scenarios.find(
      (candidate) => candidate.id === initialScenarioId,
    );
    let active = true;
    queueMicrotask(() => {
      if (!active) {
        return;
      }
      if (record === undefined) {
        setNotice(
          "The requested saved scenario was not found in this browser.",
        );
        return;
      }
      setCustomDraft(scenarioToDraft(record.config));
      setSource("custom");
      setSelectedSavedScenarioId(record.id);
      setNotice(
        `Loaded saved scenario “${record.config.name}” for comparison.`,
      );
    });
    return () => {
      active = false;
    };
  }, [initialScenarioId, persistence.loading, persistence.scenarios]);

  const submit = (
    scenario: ScenarioConfig,
    submittedSource: ScenarioSource,
    presetId: PresetId | null,
  ): void => {
    setSubmittedConfig(structuredClone(scenario));
    setSubmittedSource(submittedSource);
    setSubmittedPresetId(presetId);
    setSavedPairIds(null);
    setNotice(
      submittedSource === "preset" && presetId !== null
        ? `Comparing preset “${getPreset(presetId).name}”.`
        : `Comparing custom scenario “${scenario.name}”.`,
    );
    controller.runComparison(scenario);
  };

  const result = controller.result;
  const rows =
    result === null ? [] : comparisonRows(result.fifo, result.septAging);

  return (
    <main className="container workspace-shell">
      <section className="workspace-intro">
        <div>
          <p className="eyebrow">Shared-workload strategy laboratory</p>
          <h1>Compare scheduling rules without changing the demand.</h1>
        </div>
        <p>
          A dedicated comparison Worker generates one deterministic workload,
          then runs FIFO and SEPT-with-ageing independently against that exact
          workload. The table reports differences; it does not declare a
          universal winner.
        </p>
      </section>

      <div aria-live="polite" className="sr-status" role="status">
        {notice || controller.announcement}
      </div>

      {persistence.scenarios.length === 0 ? null : (
        <Panel eyebrow="Browser-local source" title="Load a saved scenario">
          <div className="inline-form">
            <label className="field">
              <span>Saved scenario</span>
              <select
                onChange={(event) => {
                  const id = event.target.value;
                  setSelectedSavedScenarioId(id);
                  const record = persistence.scenarios.find(
                    (candidate) => candidate.id === id,
                  );
                  if (record !== undefined) {
                    setCustomDraft(scenarioToDraft(record.config));
                    setSource("custom");
                    setNotice(
                      `Copied “${record.config.name}” into the comparison draft.`,
                    );
                  }
                }}
                value={selectedSavedScenarioId}
              >
                <option value="">Choose a saved scenario</option>
                {persistence.scenarios.map((record) => (
                  <option key={record.id} value={record.id}>
                    {record.config.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </Panel>
      )}

      <div className="phase-two-layout">
        <ScenarioBuilder
          canUseWorker={
            controller.connection === "ready" && !controller.running
          }
          customDraft={customDraft}
          draftDiffersFromActive={
            submittedConfig !== null &&
            (selectedScenario === null ||
              submittedSource !== source ||
              JSON.stringify(selectedScenario) !==
                JSON.stringify(submittedConfig))
          }
          hasActiveRun={submittedConfig !== null}
          onDraftChange={setCustomDraft}
          onInitialise={submit}
          onPresetChange={setSelectedPresetId}
          onSourceChange={setSource}
          purpose="comparison"
          selectedPresetId={selectedPresetId}
          source={source}
        />

        <section className="run-column" aria-label="Comparison status">
          <Panel eyebrow="2 · Execution" title="Comparison Worker">
            <div className="stack">
              <StatusBadge
                status={
                  controller.running
                    ? "RUNNING"
                    : result === null
                      ? controller.connection.toUpperCase()
                      : "COMPLETED"
                }
              />
              <p>
                The work runs outside React and the browser main thread. A
                replacement comparison is explicit and previous results remain
                visible until a new request starts.
              </p>
              {controller.running ? (
                <Button onClick={controller.cancel} variant="danger">
                  Cancel comparison
                </Button>
              ) : null}
              {controller.connection === "failed" ? (
                <Button onClick={controller.retry}>Recreate worker</Button>
              ) : null}
              {controller.error === null ? null : (
                <p className="field-error" role="alert">
                  {controller.error}
                </p>
              )}
            </div>
          </Panel>
          <Panel eyebrow="Fairness proof" title="One workload, two strategies">
            <dl className="identity-grid">
              <div>
                <dt>Workload digest</dt>
                <dd data-testid="comparison-workload-digest">
                  {result?.workloadDigest ?? "—"}
                </dd>
              </div>
              <div>
                <dt>FIFO digest</dt>
                <dd>{result?.fifo.workloadDigest ?? "—"}</dd>
              </div>
              <div>
                <dt>SEPT digest</dt>
                <dd>{result?.septAging.workloadDigest ?? "—"}</dd>
              </div>
              <div>
                <dt>Engine</dt>
                <dd>{result?.engineVersion ?? "—"}</dd>
              </div>
            </dl>
          </Panel>
        </section>
      </div>

      {result === null ? null : (
        <>
          <ActiveConfigurationSummary
            config={submittedConfig}
            eyebrow="Comparison submission"
            presetName={
              submittedPresetId === null
                ? null
                : getPreset(submittedPresetId).name
            }
            source={submittedSource}
            title="Compared scenario"
          />
          <Panel
            className="comparison-results"
            eyebrow="Authoritative outputs"
            title="FIFO and SEPT-with-ageing"
          >
            <div className="comparison-guidance">
              <p>
                Lower waits, abandonment, and queue values usually mean less
                delay inside this model; higher completed counts and throughput
                usually mean more synthetic demand was served. Neither direction
                is a universal real-world objective.
              </p>
              <p>
                FIFO preserves kitchen queue order. SEPT changes service order
                to prefer shorter estimates, while the configured ageing
                threshold protects older orders from indefinite starvation.
              </p>
            </div>
            <div className="table-scroll">
              <table>
                <caption className="sr-only">
                  Strategy metrics and raw SEPT minus FIFO differences
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Metric</th>
                    <th scope="col">FIFO</th>
                    <th scope="col">SEPT + ageing</th>
                    <th scope="col">Difference (SEPT − FIFO)</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.label}>
                      <th scope="row">{row.label}</th>
                      <td>
                        {formatNumber(row.fifo)}
                        {row.unit}
                      </td>
                      <td>
                        {formatNumber(row.sept)}
                        {row.unit}
                      </td>
                      <td>
                        {formatNumber(row.sept - row.fifo)}
                        {row.unit}
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <th scope="row">Bottleneck candidate</th>
                    <td>{result.fifo.metrics.bottleneckCandidate ?? "None"}</td>
                    <td>
                      {result.septAging.metrics.bottleneckCandidate ?? "None"}
                    </td>
                    <td>Descriptive heuristic</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="projection-disclaimer">
              Differences are descriptive results from this synthetic scenario,
              not evidence that either strategy is generally superior.
            </p>
            <div className="builder-actions">
              <Button
                disabled={
                  persistence.availability !== "available" ||
                  submittedConfig === null
                }
                onClick={() => {
                  if (submittedConfig === null) {
                    return;
                  }
                  void persistence
                    .saveComparison({
                      comparisonGroupId: result.jobId,
                      config: submittedConfig,
                      fifoSummary: result.fifo,
                      septAgingSummary: result.septAging,
                    })
                    .then((pair) => {
                      setSavedPairIds([pair.fifo.id, pair.septAging.id]);
                      setNotice(
                        "Both comparison records were saved atomically.",
                      );
                    })
                    .catch(() => undefined);
                }}
                variant="primary"
              >
                Save both run records
              </Button>
              {savedPairIds === null ? null : (
                <Link className="text-link" href="/library">
                  View saved comparison in local library
                </Link>
              )}
            </div>
          </Panel>
        </>
      )}

      <footer className="workspace-footer">
        Scenario data and saved results stay in this browser profile. QueueForge
        has no account sync and makes no real-world performance prediction.
      </footer>
    </main>
  );
}
