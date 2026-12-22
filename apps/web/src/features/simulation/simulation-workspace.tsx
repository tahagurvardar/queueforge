"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  DEFAULT_SCENARIO,
  ENGINE_VERSION,
  validateScenario,
  type ScenarioConfig,
} from "@queueforge/sim-core";

import { Button, Panel, StatusBadge } from "@/components/ui";
import { usePersistence } from "@/features/persistence/persistence-provider";
import type {
  SavedRunRecord,
  SavedRunSource,
} from "@/features/persistence/types";
import {
  assessReplayEligibility,
  verifyReplay,
  type ReplayVerification,
} from "@/features/replay/replay";

import { ActiveConfigurationSummary } from "./active-configuration-summary";
import {
  ScenarioBuilder,
  type ScenarioSource,
} from "./builder/scenario-builder";
import {
  scenarioToDraft,
  validateScenarioDraft,
  type ScenarioDraft,
} from "./builder/scenario-draft";
import { QueueHistoryChart } from "./charts/queue-history-chart";
import { TerminalSummary } from "./metrics/terminal-summary";
import { PLAYBACK_SETTINGS, type PlaybackSpeed } from "./playback";
import { CustomerFlow } from "./pipeline/customer-flow";
import { PipelineOverview } from "./pipeline/pipeline-overview";
import { getPreset, type PresetId } from "./presets";
import { formatSimulatedTime, projectCustomerProgress } from "./selectors";
import { EventTimeline } from "./timeline/event-timeline";
import { useSimulationWorker } from "./use-simulation-worker";

interface ActiveSubmission {
  readonly config: ScenarioConfig;
  readonly source: ScenarioSource;
  readonly presetId: PresetId | null;
  readonly savedScenarioId: string | null;
}

function cloneSubmission(submission: ActiveSubmission): ActiveSubmission {
  return {
    ...submission,
    config: validateScenario(submission.config, "public"),
  };
}

function configurationsMatch(
  left: ScenarioConfig,
  right: ScenarioConfig,
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function SimulationWorkspace({
  scenarioId,
  replayId,
}: {
  readonly scenarioId: string | null;
  readonly replayId: string | null;
}): ReactNode {
  const controller = useSimulationWorker();
  const persistence = usePersistence();
  const [source, setSource] = useState<ScenarioSource>("preset");
  const [selectedPresetId, setSelectedPresetId] =
    useState<PresetId>("steady-lunch");
  const [customDraft, setCustomDraft] = useState<ScenarioDraft>(() =>
    scenarioToDraft(DEFAULT_SCENARIO),
  );
  const [activeSubmission, setActiveSubmission] =
    useState<ActiveSubmission | null>(null);
  const [workspaceAnnouncement, setWorkspaceAnnouncement] = useState("");
  const [loadedScenarioId, setLoadedScenarioId] = useState<string | null>(null);
  const [replayRecord, setReplayRecord] = useState<SavedRunRecord | null>(null);
  const [activeReplayRecord, setActiveReplayRecord] =
    useState<SavedRunRecord | null>(null);
  const [replayVerification, setReplayVerification] =
    useState<ReplayVerification | null>(null);
  const [savedRunRecordId, setSavedRunRecordId] = useState<string | null>(null);
  const pendingSubmissionRef = useRef<ActiveSubmission | null>(null);
  const pendingReplayRef = useRef<SavedRunRecord | null>(null);
  const loadedRequestRef = useRef(false);
  const selectedPreset = getPreset(selectedPresetId);
  const snapshot = controller.snapshot;
  const status = snapshot?.status ?? "NOT_INITIALISED";
  const progress =
    snapshot === null
      ? { completed: 0, abandoned: 0, total: 0 }
      : projectCustomerProgress(snapshot);
  const [orderingPeak = 0, kitchenPeak = 0, pickupPeak = 0] =
    controller.queueHistory.peaks;

  useEffect(() => {
    if (controller.runId === null || pendingSubmissionRef.current === null) {
      return;
    }
    const accepted = cloneSubmission(pendingSubmissionRef.current);
    pendingSubmissionRef.current = null;
    setActiveSubmission(accepted);
    setActiveReplayRecord(pendingReplayRef.current);
    setReplayVerification(
      pendingReplayRef.current === null
        ? null
        : assessReplayEligibility(pendingReplayRef.current),
    );
    pendingReplayRef.current = null;
    setSavedRunRecordId(null);
    setWorkspaceAnnouncement(
      `Active scenario ${accepted.config.name} initialised in the Worker.`,
    );
  }, [controller.acceptedInitialisations, controller.runId]);

  useEffect(() => {
    if (controller.error !== null) {
      pendingSubmissionRef.current = null;
      pendingReplayRef.current = null;
    }
  }, [controller.error]);

  useEffect(() => {
    if (loadedRequestRef.current || persistence.loading) {
      return;
    }
    loadedRequestRef.current = true;
    queueMicrotask(() => {
      if (replayId !== null) {
        const record = persistence.runs.find(
          (candidate) => candidate.id === replayId,
        );
        if (record === undefined) {
          setWorkspaceAnnouncement(
            "The requested saved run was not found in this browser.",
          );
          return;
        }
        const eligibility = assessReplayEligibility(record);
        setReplayRecord(record);
        setReplayVerification(eligibility);
        setCustomDraft(scenarioToDraft(record.config));
        setSource("custom");
        setLoadedScenarioId(
          record.source.type === "SAVED_SCENARIO"
            ? record.source.scenarioId
            : null,
        );
        setWorkspaceAnnouncement(
          eligibility.status === "VERIFIED"
            ? `Loaded “${record.config.name}”. Initialise replay explicitly when ready.`
            : eligibility.message,
        );
        return;
      }
      if (scenarioId !== null) {
        const record = persistence.scenarios.find(
          (candidate) => candidate.id === scenarioId,
        );
        if (record === undefined) {
          setWorkspaceAnnouncement(
            "The requested saved scenario was not found in this browser.",
          );
          return;
        }
        setCustomDraft(scenarioToDraft(record.config));
        setSource("custom");
        setLoadedScenarioId(record.id);
        setWorkspaceAnnouncement(
          `Loaded saved scenario “${record.config.name}” into the custom draft. Initialise it explicitly to create a run.`,
        );
      }
    });
  }, [
    persistence.loading,
    persistence.runs,
    persistence.scenarios,
    replayId,
    scenarioId,
  ]);

  const initialise = (
    scenario: ScenarioConfig,
    selectedSource: ScenarioSource,
    presetId: PresetId | null,
    replay: SavedRunRecord | null = null,
  ): void => {
    const submitted = validateScenario(scenario, "public");
    const loadedScenario = persistence.scenarios.find(
      (candidate) => candidate.id === loadedScenarioId,
    );
    pendingSubmissionRef.current = {
      config: submitted,
      source: selectedSource,
      presetId,
      savedScenarioId:
        selectedSource === "custom" &&
        loadedScenario !== undefined &&
        configurationsMatch(loadedScenario.config, submitted)
          ? loadedScenario.id
          : null,
    };
    pendingReplayRef.current = replay;
    setWorkspaceAnnouncement(
      `Replacing the active run with ${submitted.name}. Playback stopped while the Worker validates it.`,
    );
    controller.initialise(submitted);
  };

  const customValidation = useMemo(
    () => validateScenarioDraft(customDraft),
    [customDraft],
  );
  const displayedReplayVerification = useMemo(
    () =>
      activeReplayRecord !== null && controller.summary !== null
        ? verifyReplay(
            activeReplayRecord,
            controller.summary,
            ENGINE_VERSION,
            controller.snapshot,
          )
        : replayVerification,
    [
      activeReplayRecord,
      controller.snapshot,
      controller.summary,
      replayVerification,
    ],
  );
  const selectedScenario =
    source === "preset" ? selectedPreset.config : customValidation.scenario;
  const draftDiffersFromActive =
    activeSubmission !== null &&
    (selectedScenario === null ||
      activeSubmission.source !== source ||
      !configurationsMatch(activeSubmission.config, selectedScenario));

  const canUseWorker = controller.connection === "ready";
  const canControlRun =
    controller.connection === "ready" && !controller.initialisationPending;
  const canStart = canControlRun && status === "READY";
  const canPause = canControlRun && status === "RUNNING";
  const canResume = canControlRun && status === "PAUSED";
  const canStep = canControlRun && status === "PAUSED";
  const canStop =
    canControlRun && (status === "RUNNING" || status === "PAUSED");
  const canReset = snapshot !== null && status !== "RUNNING" && canControlRun;
  const saveRunSource = (): SavedRunSource | null => {
    if (activeSubmission === null) {
      return null;
    }
    if (
      activeSubmission.source === "preset" &&
      activeSubmission.presetId !== null
    ) {
      return { type: "PRESET", presetId: activeSubmission.presetId };
    }
    if (activeSubmission.savedScenarioId !== null) {
      return {
        type: "SAVED_SCENARIO",
        scenarioId: activeSubmission.savedScenarioId,
      };
    }
    return { type: "CUSTOM" };
  };

  return (
    <main className="container workspace-shell">
      <section className="workspace-intro">
        <div>
          <p className="eyebrow">Interactive operations laboratory</p>
          <h1>Build a scenario. Inspect every bounded projection.</h1>
        </div>
        <div className="stack">
          <StatusBadge status={status} />
          <p>
            Configure a synthetic takeaway workflow, explicitly initialise it in
            the dedicated Worker, and observe deterministic operations without
            moving simulation authority into React.
          </p>
        </div>
      </section>

      <div
        aria-atomic="true"
        aria-live="polite"
        className="sr-status"
        role="status"
      >
        {workspaceAnnouncement || controller.announcement}
      </div>

      {controller.error === null ? null : (
        <div className="error-message" role="alert">
          <div>
            <strong>
              {controller.connection === "ready"
                ? "Simulation command rejected"
                : "Simulation unavailable"}
            </strong>
            <p>{controller.error}</p>
          </div>
          {controller.connection === "ready" ? null : (
            <Button onClick={controller.retryWorker}>Recreate worker</Button>
          )}
        </div>
      )}

      {loadedScenarioId !== null && replayRecord === null ? (
        <p className="inline-notice" role="status">
          This custom draft was loaded from saved scenario{" "}
          <strong>{loadedScenarioId}</strong>. It has not been initialised
          automatically.
        </p>
      ) : null}

      {replayRecord === null ? null : (
        <Panel
          eyebrow="Deterministic replay"
          title={`Verify saved run · ${replayRecord.config.name}`}
        >
          <div className="replay-panel">
            <div>
              <StatusBadge
                status={displayedReplayVerification?.status ?? "CHECKING"}
              />
              <p>
                {displayedReplayVerification?.message ??
                  "Checking replay compatibility."}
              </p>
            </div>
            <dl className="identity-grid">
              <div>
                <dt>Saved run record</dt>
                <dd>{replayRecord.id}</dd>
              </div>
              <div>
                <dt>Saved at</dt>
                <dd>{replayRecord.savedAt}</dd>
              </div>
              <div>
                <dt>Expected workload</dt>
                <dd>{replayRecord.summary.workloadDigest}</dd>
              </div>
              <div>
                <dt>Expected operational events</dt>
                <dd>{replayRecord.summary.operationalEventDigest}</dd>
              </div>
              <div>
                <dt>Expected final state</dt>
                <dd>{replayRecord.summary.finalStateDigest}</dd>
              </div>
              <div>
                <dt>Expected engine</dt>
                <dd>{replayRecord.engineVersion}</dd>
              </div>
              {controller.summary === null ? null : (
                <>
                  <div>
                    <dt>Current workload</dt>
                    <dd>{controller.summary.workloadDigest}</dd>
                  </div>
                  <div>
                    <dt>Current operational events</dt>
                    <dd>{controller.summary.operationalEventDigest}</dd>
                  </div>
                  <div>
                    <dt>Current final state</dt>
                    <dd>{controller.summary.finalStateDigest}</dd>
                  </div>
                </>
              )}
            </dl>
            <Button
              disabled={
                displayedReplayVerification?.status !== "VERIFIED" ||
                !canUseWorker ||
                controller.initialisationPending
              }
              onClick={() =>
                initialise(replayRecord.config, "custom", null, replayRecord)
              }
              variant="primary"
            >
              Initialise replay
            </Button>
            {displayedReplayVerification?.status === "MISMATCH" ? (
              <ul className="error-list">
                {displayedReplayVerification.differences.map((difference) => (
                  <li key={difference.field}>{difference.field}</li>
                ))}
              </ul>
            ) : null}
          </div>
        </Panel>
      )}

      <div className="phase-two-layout">
        <ScenarioBuilder
          canUseWorker={canUseWorker}
          customDraft={customDraft}
          draftDiffersFromActive={draftDiffersFromActive}
          hasActiveRun={activeSubmission !== null}
          onDraftChange={setCustomDraft}
          onInitialise={initialise}
          onPresetChange={setSelectedPresetId}
          onSourceChange={setSource}
          selectedPresetId={selectedPresetId}
          source={source}
        />

        <section className="run-column" aria-label="Active simulation controls">
          <Panel eyebrow="2 · Lifecycle" title="Control the active run">
            <div className="control-grid">
              <Button disabled={!canStart} onClick={controller.start}>
                Start
              </Button>
              <Button disabled={!canPause} onClick={controller.pause}>
                Pause
              </Button>
              <Button disabled={!canResume} onClick={controller.resume}>
                Resume
              </Button>
              <Button disabled={!canStep} onClick={controller.step}>
                Step one event
              </Button>
              <Button
                disabled={!canStop}
                onClick={controller.stop}
                variant="danger"
              >
                Stop
              </Button>
              <Button disabled={!canReset} onClick={controller.reset}>
                Reset
              </Button>
            </div>
            <label className="field">
              <span>Visual playback speed</span>
              <select
                onChange={(event) => {
                  controller.setSpeed(event.target.value as PlaybackSpeed);
                }}
                value={controller.speed}
              >
                {PLAYBACK_SETTINGS.map((setting) => (
                  <option key={setting.id} value={setting.id}>
                    {setting.label}
                  </option>
                ))}
              </select>
              <small>
                Presentation cadence only; simulated time and decisions remain
                unchanged.
              </small>
            </label>
          </Panel>

          <Panel eyebrow="Run identity" title="Authoritative Worker state">
            <dl className="identity-grid">
              <div>
                <dt>Run ID</dt>
                <dd title={controller.runId ?? undefined}>
                  {controller.runId ?? "Not initialised"}
                </dd>
              </div>
              <div>
                <dt>Workload digest</dt>
                <dd
                  data-testid="workload-digest"
                  title={controller.workloadDigest ?? undefined}
                >
                  {controller.workloadDigest ?? "—"}
                </dd>
              </div>
              <div>
                <dt>Engine</dt>
                <dd>{controller.engineVersion ?? "—"}</dd>
              </div>
              <div>
                <dt>Strategy</dt>
                <dd>
                  {activeSubmission === null
                    ? "—"
                    : activeSubmission.config.kitchenStrategy === "SEPT_AGING"
                      ? "SEPT with ageing"
                      : "FIFO"}
                </dd>
              </div>
            </dl>
          </Panel>
        </section>
      </div>

      <div className="workspace-main">
        <ActiveConfigurationSummary
          config={activeSubmission?.config ?? null}
          presetName={
            activeSubmission?.presetId === null || activeSubmission === null
              ? null
              : getPreset(activeSubmission.presetId).name
          }
          source={activeSubmission?.source ?? null}
        />

        <Panel eyebrow="Browser-local persistence" title="Save exact inputs">
          <p>
            Saved scenarios contain a validated configuration only. They do not
            initialise, reset, or mutate the active Worker run.
          </p>
          <div className="card-actions">
            <Button
              disabled={persistence.availability !== "available"}
              onClick={() => {
                void persistence
                  .saveScenario(selectedPreset.config)
                  .then(() =>
                    setWorkspaceAnnouncement(
                      "Selected preset saved to this browser.",
                    ),
                  )
                  .catch(() => undefined);
              }}
            >
              Save selected preset
            </Button>
            <Button
              disabled={
                persistence.availability !== "available" ||
                customValidation.scenario === null
              }
              onClick={() => {
                if (customValidation.scenario === null) {
                  return;
                }
                void persistence
                  .saveScenario(customValidation.scenario)
                  .then((record) => {
                    setLoadedScenarioId(record.id);
                    setWorkspaceAnnouncement(
                      "Valid custom draft saved to this browser.",
                    );
                  })
                  .catch(() => undefined);
              }}
            >
              Save valid custom draft
            </Button>
            <Button
              disabled={
                persistence.availability !== "available" ||
                activeSubmission === null
              }
              onClick={() => {
                if (activeSubmission === null) {
                  return;
                }
                void persistence
                  .saveScenario(activeSubmission.config)
                  .then(() =>
                    setWorkspaceAnnouncement(
                      "Active accepted configuration saved.",
                    ),
                  )
                  .catch(() => undefined);
              }}
            >
              Save active configuration
            </Button>
          </div>
        </Panel>

        <PipelineOverview snapshot={snapshot} />

        <div className="lower-grid lower-grid--balanced">
          <Panel eyebrow="Safe live projection" title="Run counters">
            <dl className="progress-grid">
              <div>
                <dt>Simulated time</dt>
                <dd data-testid="simulated-time">
                  {formatSimulatedTime(snapshot?.simulatedAt ?? 0)}
                </dd>
              </div>
              <div>
                <dt>Processed events</dt>
                <dd data-testid="processed-events">
                  {snapshot?.processedScheduledEvents ?? 0}
                </dd>
              </div>
              <div>
                <dt>Pending events</dt>
                <dd>{snapshot?.pendingScheduledEvents ?? 0}</dd>
              </div>
              <div>
                <dt>Completed</dt>
                <dd>{progress.completed}</dd>
              </div>
              <div>
                <dt>Abandoned</dt>
                <dd>{progress.abandoned}</dd>
              </div>
              <div>
                <dt>Workload customers</dt>
                <dd>{progress.total}</dd>
              </div>
            </dl>
            <label className="progress-label">
              <span>Terminal customer progress</span>
              <progress
                max={Math.max(progress.total, 1)}
                value={progress.completed + progress.abandoned}
              />
            </label>
            <dl className="maximum-queues">
              <div>
                <dt>Max ordering queue</dt>
                <dd>{orderingPeak}</dd>
              </div>
              <div>
                <dt>Max kitchen queue</dt>
                <dd>{kitchenPeak}</dd>
              </div>
              <div>
                <dt>Max pickup queue</dt>
                <dd>{pickupPeak}</dd>
              </div>
            </dl>
            <small className="projection-disclaimer">
              Maximum queues cover every engine event up to this moment.
            </small>
          </Panel>

          <CustomerFlow snapshot={snapshot} />
        </div>

        <Panel eyebrow="Event-derived history" title="Queue length over time">
          <QueueHistoryChart history={controller.queueHistory} />
        </Panel>

        <EventTimeline events={controller.recentEvents} />

        {controller.summary === null ? null : (
          <>
            <TerminalSummary summary={controller.summary} />
            <Panel
              eyebrow="Browser-local result"
              title={
                controller.summary.isComplete
                  ? "Save completed run"
                  : "Save partial terminal run"
              }
            >
              <p>
                The exact accepted configuration and authoritative terminal
                summary are saved. Event streams, workloads, and projection
                history are deliberately excluded.
              </p>
              {controller.summary.status === "FAILED" ? (
                <p className="field-error">
                  Failed runs cannot be recorded as successful saved results.
                </p>
              ) : (
                <div className="card-actions">
                  <Button
                    disabled={
                      persistence.availability !== "available" ||
                      activeSubmission === null
                    }
                    onClick={() => {
                      const runSource = saveRunSource();
                      if (
                        activeSubmission === null ||
                        runSource === null ||
                        controller.summary === null
                      ) {
                        return;
                      }
                      void persistence
                        .saveRun({
                          source: runSource,
                          config: activeSubmission.config,
                          engineRunId: controller.summary.runId,
                          engineVersion: controller.summary.engineVersion,
                          summary: controller.summary,
                        })
                        .then((record) => {
                          setSavedRunRecordId(record.id);
                          setWorkspaceAnnouncement(
                            "Authoritative terminal run saved.",
                          );
                        })
                        .catch(() => undefined);
                    }}
                    variant="primary"
                  >
                    Save terminal run
                  </Button>
                  {savedRunRecordId === null ? null : (
                    <a
                      className="text-link"
                      href={`/runs/${encodeURIComponent(savedRunRecordId)}`}
                    >
                      View saved run
                    </a>
                  )}
                </div>
              )}
            </Panel>
          </>
        )}
      </div>

      <footer className="workspace-footer">
        QueueForge uses synthetic assumptions for engineering education. It does
        not predict restaurant performance. Persistence is browser-local only,
        with no accounts, sync, server database, or imports.
      </footer>
    </main>
  );
}
