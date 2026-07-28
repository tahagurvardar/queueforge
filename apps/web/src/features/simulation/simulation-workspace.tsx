"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import type { ResourceType, SimulationSummary } from "@queueforge/sim-core";

import { Button, Panel, StatusBadge } from "@/components/ui";

import { PLAYBACK_SETTINGS, type PlaybackSpeed } from "./playback";
import { getPreset, SIMULATION_PRESETS, type PresetId } from "./presets";
import {
  describeEvent,
  formatSimulatedTime,
  projectCustomerProgress,
  projectStages,
} from "./selectors";
import { useSimulationWorker } from "./use-simulation-worker";

function formatStrategy(strategy: string): string {
  return strategy === "SEPT_AGING" ? "SEPT with ageing" : "FIFO";
}

function formatMetric(milliseconds: number): string {
  if (milliseconds === 0) {
    return "0s";
  }
  const minutes = milliseconds / 60_000;
  return minutes < 1
    ? `${Math.round(milliseconds / 1_000)}s`
    : `${minutes.toFixed(1)}m`;
}

function formatUtilisation(
  summary: SimulationSummary,
  resourceType: ResourceType,
): string {
  return `${(summary.metrics.utilisation[resourceType] * 100).toFixed(1)}%`;
}

function SummaryPanel({
  summary,
}: {
  readonly summary: SimulationSummary;
}): ReactNode {
  return (
    <Panel
      className="summary-panel"
      eyebrow={
        summary.isComplete
          ? "Final deterministic output"
          : "Partial deterministic output"
      }
      title={summary.isComplete ? "Completion summary" : "Stopped run summary"}
    >
      <div className="metric-grid">
        <div>
          <span>Completed</span>
          <strong>{summary.metrics.completedCustomers}</strong>
        </div>
        <div>
          <span>Abandoned</span>
          <strong>{summary.metrics.abandonedCustomers}</strong>
        </div>
        <div>
          <span>Throughput</span>
          <strong>{summary.metrics.throughputPerHour.toFixed(1)}/hr</strong>
        </div>
        <div>
          <span>Termination</span>
          <strong>{summary.terminationReason?.toLowerCase()}</strong>
        </div>
      </div>
      <div className="summary-grid">
        <dl>
          <div>
            <dt>Mean order wait</dt>
            <dd>{formatMetric(summary.metrics.orderWait.meanMs)}</dd>
          </div>
          <div>
            <dt>Mean kitchen wait</dt>
            <dd>{formatMetric(summary.metrics.kitchenWait.meanMs)}</dd>
          </div>
          <div>
            <dt>Mean pickup wait</dt>
            <dd>{formatMetric(summary.metrics.pickupWait.meanMs)}</dd>
          </div>
        </dl>
        <dl>
          <div>
            <dt>Ordering utilisation</dt>
            <dd>{formatUtilisation(summary, "ORDER_STATION")}</dd>
          </div>
          <div>
            <dt>Kitchen utilisation</dt>
            <dd>{formatUtilisation(summary, "KITCHEN_WORKER")}</dd>
          </div>
          <div>
            <dt>Pickup utilisation</dt>
            <dd>{formatUtilisation(summary, "PICKUP_STATION")}</dd>
          </div>
        </dl>
      </div>
      <dl className="digest-list">
        <div>
          <dt>Operational-event digest</dt>
          <dd data-testid="operational-digest">
            {summary.operationalEventDigest}
          </dd>
        </div>
        <div>
          <dt>Final-state digest</dt>
          <dd data-testid="final-state-digest">{summary.finalStateDigest}</dd>
        </div>
      </dl>
    </Panel>
  );
}

export function SimulationWorkspace(): ReactNode {
  const controller = useSimulationWorker();
  const [selectedPresetId, setSelectedPresetId] =
    useState<PresetId>("steady-lunch");
  const [activePresetId, setActivePresetId] = useState<PresetId | null>(null);
  const selectedPreset = getPreset(selectedPresetId);
  const activePreset =
    activePresetId === null ? null : getPreset(activePresetId);
  const snapshot = controller.snapshot;
  const status = snapshot?.status ?? "NOT_INITIALISED";
  const hasPendingPreset =
    activePresetId !== null && activePresetId !== selectedPresetId;
  const stages = snapshot === null ? [] : projectStages(snapshot);
  const progress =
    snapshot === null
      ? { completed: 0, abandoned: 0, total: 0 }
      : projectCustomerProgress(snapshot);

  const initialise = (): void => {
    controller.initialise(selectedPreset.config);
    setActivePresetId(selectedPresetId);
  };

  const canUseWorker = controller.connection === "ready";
  const canStart = status === "READY";
  const canPause = status === "RUNNING";
  const canResume = status === "PAUSED";
  const canStep = status === "PAUSED";
  const canStop = status === "RUNNING" || status === "PAUSED";
  const canReset =
    snapshot !== null &&
    status !== "RUNNING" &&
    controller.connection === "ready";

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

      <div className="container workspace-shell">
        <section className="workspace-intro">
          <div>
            <p className="eyebrow">Preset laboratory · Phase 2A</p>
            <h1>Watch the service pipeline change event by event.</h1>
          </div>
          <p>
            Choose a synthetic preset, initialise it in the dedicated worker,
            then control presentation cadence without changing simulated time or
            decisions.
          </p>
        </section>

        <div
          aria-atomic="true"
          aria-live="polite"
          className="sr-status"
          role="status"
        >
          {controller.announcement}
        </div>

        {controller.error === null ? null : (
          <div className="error-message" role="alert">
            <div>
              <strong>Simulation unavailable</strong>
              <p>{controller.error}</p>
            </div>
            <Button onClick={controller.retryWorker}>Recreate worker</Button>
          </div>
        )}

        <div className="workspace-grid">
          <aside className="workspace-sidebar">
            <Panel eyebrow="1 · Scenario" title="Choose a preset">
              <fieldset className="preset-list">
                <legend className="visually-hidden">Synthetic presets</legend>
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
                        setSelectedPresetId(preset.id);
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
                    {formatStrategy(selectedPreset.config.kitchenStrategy)}
                  </dd>
                </div>
                <div>
                  <dt>Arrival rate</dt>
                  <dd>{selectedPreset.config.arrival.ratePerHour}/hr</dd>
                </div>
                <div>
                  <dt>Resources</dt>
                  <dd>
                    {selectedPreset.config.resources.orderStations} order ·{" "}
                    {selectedPreset.config.resources.kitchenWorkers} kitchen ·{" "}
                    {selectedPreset.config.resources.pickupStations} pickup
                  </dd>
                </div>
              </dl>

              {hasPendingPreset ? (
                <p className="inline-notice">
                  The current run still uses {activePreset?.name}. Select
                  Initialise to explicitly replace it.
                </p>
              ) : null}

              <Button
                disabled={!canUseWorker}
                onClick={initialise}
                variant="primary"
              >
                {snapshot === null
                  ? "Initialise preset"
                  : "Reinitialise selected preset"}
              </Button>
            </Panel>

            <Panel eyebrow="2 · Playback" title="Control the run">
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
                  Changes request cadence only—not simulation semantics.
                </small>
              </label>
            </Panel>
          </aside>

          <div className="workspace-main">
            <Panel eyebrow="Run identity" title="Authoritative worker state">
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
                    {activePreset === null
                      ? "—"
                      : formatStrategy(activePreset.config.kitchenStrategy)}
                  </dd>
                </div>
              </dl>
            </Panel>

            <Panel eyebrow="Live projection" title="Service pipeline">
              {snapshot === null ? (
                <p className="empty-state">
                  Initialise a preset to see queues and resources.
                </p>
              ) : (
                <div className="pipeline">
                  {stages.map((stage, index) => (
                    <article className="stage-card" key={stage.id}>
                      <header>
                        <span>{index + 1}</span>
                        <h3>{stage.label}</h3>
                      </header>
                      <div className="stage-card__metrics">
                        <div>
                          <small>Queue</small>
                          <strong data-testid={`${stage.id}-queue`}>
                            {stage.queueCount}
                          </strong>
                        </div>
                        <div>
                          <small>Busy</small>
                          <strong>{stage.busyCount}</strong>
                        </div>
                        <div>
                          <small>Available</small>
                          <strong>{stage.idleCount}</strong>
                        </div>
                      </div>
                      <ul className="resource-list">
                        {stage.assignments.map((assignment) => (
                          <li key={assignment.resourceId}>
                            <span>{assignment.resourceId}</span>
                            <small>
                              {assignment.state === "IDLE"
                                ? "available"
                                : `serving ${assignment.entityId ?? "entity"}`}
                            </small>
                          </li>
                        ))}
                      </ul>
                    </article>
                  ))}
                </div>
              )}
            </Panel>

            <div className="lower-grid">
              <Panel eyebrow="Current progress" title="Run counters">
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
                    <dt>Known customers</dt>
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
              </Panel>

              <Panel eyebrow="Incremental delivery" title="Recent events">
                {controller.recentEvents.length === 0 ? (
                  <p className="empty-state">No domain events delivered yet.</p>
                ) : (
                  <ol className="event-list">
                    {[...controller.recentEvents].reverse().map((event) => {
                      const description = describeEvent(event);
                      return (
                        <li key={event.eventId}>
                          <span className="event-list__sequence">
                            #{event.sequence}
                          </span>
                          <span>
                            <strong>{description.label}</strong>
                            <small>
                              {formatSimulatedTime(event.simulatedAt)}
                              {description.entityId === null
                                ? ""
                                : ` · ${description.entityId}`}
                            </small>
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </Panel>
            </div>

            {controller.summary === null ? null : (
              <SummaryPanel summary={controller.summary} />
            )}
          </div>
        </div>

        <footer className="workspace-footer">
          Synthetic and non-predictive. Browser timers control presentation
          cadence only; the dedicated worker owns simulation truth.
        </footer>
      </div>
    </>
  );
}
