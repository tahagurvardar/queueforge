"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  DEFAULT_SCENARIO,
  validateScenario,
  type ScenarioConfig,
} from "@queueforge/sim-core";

import { Button, Panel, StatusBadge } from "@/components/ui";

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
import { maximumObservedQueues } from "./projection-history";
import { formatSimulatedTime, projectCustomerProgress } from "./selectors";
import { EventTimeline } from "./timeline/event-timeline";
import { useSimulationWorker } from "./use-simulation-worker";

interface ActiveSubmission {
  readonly config: ScenarioConfig;
  readonly source: ScenarioSource;
  readonly presetId: PresetId | null;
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

export function SimulationWorkspace(): ReactNode {
  const controller = useSimulationWorker();
  const [source, setSource] = useState<ScenarioSource>("preset");
  const [selectedPresetId, setSelectedPresetId] =
    useState<PresetId>("steady-lunch");
  const [customDraft, setCustomDraft] = useState<ScenarioDraft>(() =>
    scenarioToDraft(DEFAULT_SCENARIO),
  );
  const [activeSubmission, setActiveSubmission] =
    useState<ActiveSubmission | null>(null);
  const [workspaceAnnouncement, setWorkspaceAnnouncement] = useState("");
  const pendingSubmissionRef = useRef<ActiveSubmission | null>(null);
  const selectedPreset = getPreset(selectedPresetId);
  const snapshot = controller.snapshot;
  const status = snapshot?.status ?? "NOT_INITIALISED";
  const progress =
    snapshot === null
      ? { completed: 0, abandoned: 0, total: 0 }
      : projectCustomerProgress(snapshot);
  const maximumQueues = maximumObservedQueues(controller.projectionHistory);

  useEffect(() => {
    if (controller.runId === null || pendingSubmissionRef.current === null) {
      return;
    }
    const accepted = cloneSubmission(pendingSubmissionRef.current);
    pendingSubmissionRef.current = null;
    setActiveSubmission(accepted);
    setWorkspaceAnnouncement(
      `Active scenario ${accepted.config.name} initialised in the Worker.`,
    );
  }, [controller.acceptedInitialisations, controller.runId]);

  useEffect(() => {
    if (controller.error !== null) {
      pendingSubmissionRef.current = null;
    }
  }, [controller.error]);

  const initialise = (
    scenario: ScenarioConfig,
    selectedSource: ScenarioSource,
    presetId: PresetId | null,
  ): void => {
    const submitted = validateScenario(scenario, "public");
    pendingSubmissionRef.current = {
      config: submitted,
      source: selectedSource,
      presetId,
    };
    setWorkspaceAnnouncement(
      `Replacing the active run with ${submitted.name}. Playback stopped while the Worker validates it.`,
    );
    controller.initialise(submitted);
  };

  const customValidation = useMemo(
    () => validateScenarioDraft(customDraft),
    [customDraft],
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

  return (
    <>
      <header className="workspace-header">
        <div className="container workspace-header__inner">
          <div>
            <Link className="wordmark" href="/">
              QueueForge
            </Link>
            <span>Simulation workspace</span>
          </div>
          <StatusBadge status={status} />
        </div>
      </header>

      <main className="container workspace-shell">
        <section className="workspace-intro">
          <div>
            <p className="eyebrow">
              Interactive operations laboratory · Phase 2
            </p>
            <h1>Build a scenario. Inspect every bounded projection.</h1>
          </div>
          <p>
            Configure a synthetic takeaway workflow, explicitly initialise it in
            the dedicated Worker, and observe deterministic operations without
            moving simulation authority into React.
          </p>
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

          <section
            className="run-column"
            aria-label="Active simulation controls"
          >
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
                  <dd>{maximumQueues.ordering}</dd>
                </div>
                <div>
                  <dt>Max kitchen queue</dt>
                  <dd>{maximumQueues.kitchen}</dd>
                </div>
                <div>
                  <dt>Max pickup queue</dt>
                  <dd>{maximumQueues.pickup}</dd>
                </div>
              </dl>
              <small className="projection-disclaimer">
                Maximum queues are derived only from bounded accepted UI
                history.
              </small>
            </Panel>

            <CustomerFlow snapshot={snapshot} />
          </div>

          <Panel
            eyebrow="Bounded presentation history"
            title="Queue-history visualisation"
          >
            <QueueHistoryChart history={controller.projectionHistory} />
          </Panel>

          <EventTimeline events={controller.recentEvents} />

          {controller.summary === null ? null : (
            <TerminalSummary summary={controller.summary} />
          )}
        </div>

        <footer className="workspace-footer">
          QueueForge uses synthetic assumptions for engineering education. It
          does not predict restaurant performance. Phase 2 includes no
          persistence, saved runs, replay, comparison execution, export,
          accounts, database, or deployment.
        </footer>
      </main>
    </>
  );
}
