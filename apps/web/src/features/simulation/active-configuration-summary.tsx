import type { ReactNode } from "react";
import type { ScenarioConfig } from "@queueforge/sim-core";

import { Panel } from "@/components/ui";

import type { ScenarioSource } from "./builder/scenario-builder";
import { formatDuration } from "./selectors";

function formatStrategy(strategy: ScenarioConfig["kitchenStrategy"]): string {
  return strategy === "SEPT_AGING" ? "SEPT with ageing" : "FIFO";
}

export function ActiveConfigurationSummary({
  config,
  source,
  presetName,
  title = "Active Worker scenario",
  eyebrow = "Submitted configuration",
}: {
  readonly config: ScenarioConfig | null;
  readonly source: ScenarioSource | null;
  readonly presetName: string | null;
  readonly title?: string;
  readonly eyebrow?: string;
}): ReactNode {
  return (
    <Panel className="active-config" eyebrow={eyebrow} title={title}>
      {config === null || source === null ? (
        <p className="empty-state">
          Initialise a preset or valid custom scenario to bind a configuration
          to the Worker.
        </p>
      ) : (
        <>
          <dl className="config-grid">
            <div>
              <dt>Source</dt>
              <dd data-testid="active-source">
                {source === "preset"
                  ? `Preset · ${presetName ?? config.name}`
                  : "Custom"}
              </dd>
            </div>
            <div>
              <dt>Name</dt>
              <dd data-testid="active-scenario-name">{config.name}</dd>
            </div>
            <div>
              <dt>Seed</dt>
              <dd data-testid="active-seed">{config.seed}</dd>
            </div>
            <div>
              <dt>Arrivals</dt>
              <dd>{config.arrival.ratePerHour}/simulated hour</dd>
            </div>
            <div>
              <dt>Arrival horizon</dt>
              <dd>{formatDuration(config.arrival.horizonMs)}</dd>
            </div>
            <div>
              <dt>Customer cap</dt>
              <dd>{config.arrival.maxCustomers}</dd>
            </div>
            <div>
              <dt>Resources</dt>
              <dd>
                {config.resources.orderStations} ordering ·{" "}
                {config.resources.kitchenWorkers} kitchen ·{" "}
                {config.resources.pickupStations} pickup
              </dd>
            </div>
            <div>
              <dt>Kitchen strategy</dt>
              <dd data-testid="active-strategy">
                {formatStrategy(config.kitchenStrategy)}
              </dd>
            </div>
            {config.kitchenStrategy === "SEPT_AGING" ? (
              <div>
                <dt>Ageing protection</dt>
                <dd>{formatDuration(config.ageing.maxWaitMs)}</dd>
              </div>
            ) : null}
            <div>
              <dt>Order mix</dt>
              <dd>
                Simple {config.complexity.SIMPLE.probability * 100}% · Standard{" "}
                {config.complexity.STANDARD.probability * 100}% · Complex{" "}
                {config.complexity.COMPLEX.probability * 100}%
              </dd>
            </div>
            <div>
              <dt>Public safety</dt>
              <dd>
                {config.safety.maxEvents.toLocaleString()} events ·{" "}
                {formatDuration(config.safety.maxSimulatedTimeMs)}
              </dd>
            </div>
          </dl>
          <p className="projection-disclaimer">
            Read-only clone of the exact submitted configuration. Later draft
            edits cannot mutate it.
          </p>
        </>
      )}
    </Panel>
  );
}
