import type { ReactNode } from "react";
import type { SimulationSnapshot } from "@queueforge/sim-core";

import { Panel } from "@/components/ui";

import { formatDuration, projectStages } from "../selectors";

export function PipelineOverview({
  snapshot,
}: {
  readonly snapshot: SimulationSnapshot | null;
}): ReactNode {
  const stages = snapshot === null ? [] : projectStages(snapshot);
  return (
    <Panel eyebrow="Live operational overview" title="Service pipeline">
      {snapshot === null ? (
        <p className="empty-state">
          Initialise a scenario to inspect bounded queues and resource
          assignments.
        </p>
      ) : (
        <div className="pipeline">
          {stages.map((stage, index) => (
            <article className="stage-card" key={stage.id}>
              <header>
                <span>{index + 1}</span>
                <div>
                  <h3>{stage.label}</h3>
                  <small>
                    Longest current wait:{" "}
                    {stage.longestWaitMs === null
                      ? "not available"
                      : formatDuration(stage.longestWaitMs)}
                  </small>
                </div>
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

              <section className="stage-card__section">
                <h4>Waiting preview</h4>
                {stage.queuePreview.length === 0 ? (
                  <p>No one is waiting.</p>
                ) : (
                  <ol className="queue-preview">
                    {stage.queuePreview.map((entry) => (
                      <li key={entry.entityId}>
                        <span>
                          <strong>{entry.entityId}</strong>
                          <small>
                            {entry.label}
                            {entry.detail === null ? "" : ` · ${entry.detail}`}
                          </small>
                        </span>
                        <small>
                          {entry.waitingMs === null
                            ? "wait unavailable"
                            : `${formatDuration(entry.waitingMs)} waiting`}
                        </small>
                      </li>
                    ))}
                  </ol>
                )}
                {stage.hiddenQueueCount > 0 ? (
                  <p className="overflow-count">
                    +{stage.hiddenQueueCount} additional waiting entr
                    {stage.hiddenQueueCount === 1 ? "y" : "ies"}
                  </p>
                ) : null}
              </section>

              <section className="stage-card__section">
                <h4>Resources</h4>
                <ul className="resource-list">
                  {stage.assignments.map((assignment) => (
                    <li key={assignment.resourceId}>
                      <span>
                        <strong>{assignment.resourceId}</strong>
                        <small>
                          {assignment.state === "IDLE"
                            ? "available"
                            : `assigned ${assignment.entityId ?? "entity"}`}
                          {assignment.detail === null
                            ? ""
                            : ` · ${assignment.detail}`}
                        </small>
                      </span>
                      <small>
                        {assignment.busyMs === null
                          ? "idle"
                          : `${formatDuration(assignment.busyMs)} busy`}
                      </small>
                    </li>
                  ))}
                </ul>
              </section>
            </article>
          ))}
        </div>
      )}
    </Panel>
  );
}
