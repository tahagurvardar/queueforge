"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";

import { Button, Panel, StatusBadge } from "@/components/ui";
import {
  createQuarantinedJsonExport,
  createRunJsonExport,
  createRunsCsvExport,
  createScenarioJsonExport,
  downloadExport,
} from "@/features/persistence/exports";
import { usePersistence } from "@/features/persistence/persistence-provider";
import type {
  QuarantinedRecord,
  SavedRunRecord,
  SavedScenarioRecord,
} from "@/features/persistence/types";
import { assessReplayEligibility } from "@/features/replay/replay";

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function sourceLabel(record: SavedRunRecord): string {
  switch (record.source.type) {
    case "PRESET":
      return `Preset · ${record.source.presetId}`;
    case "CUSTOM":
      return "Custom scenario";
    case "SAVED_SCENARIO":
      return "Saved scenario";
    case "COMPARISON":
      return `Comparison · ${record.source.comparisonGroupId.slice(0, 8)}`;
  }
}

function ScenarioCard({
  record,
  onNotice,
}: {
  readonly record: SavedScenarioRecord;
  readonly onNotice: (notice: string) => void;
}): ReactNode {
  const persistence = usePersistence();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(record.config.name);
  return (
    <article className="library-card">
      <div className="library-card__heading">
        <div>
          <h3>{record.config.name}</h3>
          <p>Updated {formatDate(record.updatedAt)}</p>
        </div>
        <StatusBadge status={record.config.kitchenStrategy} />
      </div>
      <dl className="compact-meta">
        <div>
          <dt>Digest</dt>
          <dd>{record.configDigest}</dd>
        </div>
        <div>
          <dt>Seed</dt>
          <dd>{record.config.seed}</dd>
        </div>
        <div>
          <dt>Resources</dt>
          <dd>
            {record.config.resources.orderStations}/
            {record.config.resources.kitchenWorkers}/
            {record.config.resources.pickupStations}
          </dd>
        </div>
        <div>
          <dt>Arrival rate</dt>
          <dd>{record.config.arrival.ratePerHour}/simulated hour</dd>
        </div>
      </dl>
      {renaming ? (
        <form
          className="inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            void persistence
              .renameScenario(record.id, name)
              .then(() => {
                setRenaming(false);
                onNotice("Scenario renamed.");
              })
              .catch(() => undefined);
          }}
        >
          <label className="field">
            <span>Scenario name</span>
            <input
              maxLength={120}
              onChange={(event) => setName(event.target.value)}
              required
              value={name}
            />
          </label>
          <Button type="submit" variant="primary">
            Save name
          </Button>
          <Button onClick={() => setRenaming(false)} type="button">
            Cancel
          </Button>
        </form>
      ) : null}
      <div className="card-actions">
        <Link
          className="button button--primary"
          href={`/simulate?scenario=${encodeURIComponent(record.id)}`}
          prefetch={false}
        >
          Open in simulation
        </Link>
        <Link
          className="button button--secondary"
          href={`/compare?scenario=${encodeURIComponent(record.id)}`}
          prefetch={false}
        >
          Compare
        </Link>
        <Button onClick={() => setRenaming(true)}>Rename</Button>
        <Button
          onClick={() => {
            void persistence
              .duplicateScenario(record.id)
              .then(() => onNotice("Scenario duplicated."))
              .catch(() => undefined);
          }}
        >
          Duplicate
        </Button>
        <Button
          onClick={() => {
            try {
              downloadExport(createScenarioJsonExport(record));
              onNotice("Scenario JSON export prepared.");
            } catch (error) {
              onNotice(
                error instanceof Error ? error.message : "Export failed.",
              );
            }
          }}
        >
          Export JSON
        </Button>
        <Button
          onClick={() => {
            if (
              window.confirm(
                `Delete saved scenario “${record.config.name}”? Saved runs are not deleted.`,
              )
            ) {
              void persistence
                .deleteScenario(record.id)
                .then(() => onNotice("Scenario deleted."))
                .catch(() => undefined);
            }
          }}
          variant="danger"
        >
          Delete
        </Button>
      </div>
    </article>
  );
}

function RunCard({
  record,
  onNotice,
}: {
  readonly record: SavedRunRecord;
  readonly onNotice: (notice: string) => void;
}): ReactNode {
  const persistence = usePersistence();
  const replay = assessReplayEligibility(record);
  return (
    <article className="library-card">
      <div className="library-card__heading">
        <div>
          <h3>{record.config.name}</h3>
          <p>
            {sourceLabel(record)} · saved {formatDate(record.savedAt)}
          </p>
        </div>
        <StatusBadge
          status={record.summary.isComplete ? "COMPLETED" : "PARTIAL"}
        />
      </div>
      <dl className="compact-meta">
        <div>
          <dt>Strategy</dt>
          <dd>{record.summary.strategy.replace("_", " + ")}</dd>
        </div>
        <div>
          <dt>Termination</dt>
          <dd>
            {record.summary.terminationReason?.replaceAll("_", " ") ?? "none"}
          </dd>
        </div>
        <div>
          <dt>Workload</dt>
          <dd>{record.summary.workloadDigest}</dd>
        </div>
        <div>
          <dt>Throughput</dt>
          <dd>{record.summary.metrics.throughputPerHour.toFixed(2)}/hr</dd>
        </div>
        <div>
          <dt>Customer result</dt>
          <dd>
            {record.summary.metrics.completedCustomers} completed ·{" "}
            {record.summary.metrics.abandonedCustomers} abandoned
          </dd>
        </div>
        <div>
          <dt>Engine</dt>
          <dd>{record.engineVersion}</dd>
        </div>
      </dl>
      <div className="card-actions">
        <Link
          className="button button--primary"
          href={`/runs/${encodeURIComponent(record.id)}`}
        >
          View details
        </Link>
        {replay.status === "VERIFIED" ? (
          <Link
            className="button button--secondary"
            href={`/simulate?replay=${encodeURIComponent(record.id)}`}
          >
            Replay and verify
          </Link>
        ) : (
          <span className="muted-note" title={replay.message}>
            Replay unavailable · {replay.status.toLowerCase().replace("_", " ")}
          </span>
        )}
        <Button
          onClick={() => {
            try {
              downloadExport(createRunJsonExport(record));
              onNotice("Run JSON export prepared.");
            } catch (error) {
              onNotice(
                error instanceof Error ? error.message : "Export failed.",
              );
            }
          }}
        >
          Export JSON
        </Button>
        <Button
          onClick={() => {
            try {
              downloadExport(createRunsCsvExport([record]));
              onNotice("Run CSV export prepared.");
            } catch (error) {
              onNotice(
                error instanceof Error ? error.message : "Export failed.",
              );
            }
          }}
        >
          Export CSV
        </Button>
        <Button
          onClick={() => {
            if (
              window.confirm(`Delete saved run for “${record.config.name}”?`)
            ) {
              void persistence
                .deleteRun(record.id)
                .then(() => onNotice("Run deleted."))
                .catch(() => undefined);
            }
          }}
          variant="danger"
        >
          Delete
        </Button>
      </div>
    </article>
  );
}

function QuarantineCard({
  record,
  onNotice,
}: {
  readonly record: QuarantinedRecord;
  readonly onNotice: (notice: string) => void;
}): ReactNode {
  const persistence = usePersistence();
  const kind = record.store === "runs" ? "run" : "scenario";
  return (
    <article className="library-card">
      <div className="library-card__heading">
        <div>
          <h3>Unreadable {kind}</h3>
          <p>{record.message}</p>
        </div>
        <StatusBadge
          status={
            record.reason === "UNSUPPORTED_VERSION"
              ? "NEWER VERSION"
              : "DAMAGED"
          }
        />
      </div>
      <dl className="compact-meta">
        <div>
          <dt>Record</dt>
          <dd>{String(record.key)}</dd>
        </div>
      </dl>
      <div className="card-actions">
        <Button
          onClick={() => {
            try {
              downloadExport(createQuarantinedJsonExport(record));
              onNotice("Raw record export prepared.");
            } catch (error) {
              onNotice(
                error instanceof Error ? error.message : "Export failed.",
              );
            }
          }}
        >
          Export raw record
        </Button>
        <Button
          onClick={() => {
            if (
              window.confirm(
                `Delete this unreadable ${kind}? Export it first if you may need it.`,
              )
            ) {
              void persistence
                .deleteQuarantined(record)
                .then(() => onNotice("Unreadable record deleted."))
                .catch(() => undefined);
            }
          }}
          variant="danger"
        >
          Delete unreadable {kind}
        </Button>
      </div>
    </article>
  );
}

export function LibraryView(): ReactNode {
  const persistence = usePersistence();
  const [notice, setNotice] = useState("");
  return (
    <main className="container workspace-shell">
      <section className="workspace-intro">
        <div>
          <p className="eyebrow">Browser-local records</p>
          <h1>Your scenarios and authoritative run summaries.</h1>
        </div>
        <p>
          QueueForge stores these records only in this browser profile using
          IndexedDB. There is no account, cloud sync, upload, or silent
          retention cleanup. No advertisers or external services are involved.
          Clearing browser site data removes this library. Explicit downloads
          may contain the synthetic scenarios you created. Private browsing and
          storage quotas can behave differently between browsers.
        </p>
      </section>

      <div aria-live="polite" className="sr-status" role="status">
        {notice || persistence.announcement}
      </div>
      {persistence.error === null ? null : (
        <div className="error-message" role="alert">
          <div>
            <strong>Local library notice</strong>
            <p>{persistence.error}</p>
          </div>
          <Button onClick={() => void persistence.refresh()}>Retry</Button>
        </div>
      )}

      {persistence.quarantined.length === 0 ? null : (
        <Panel
          eyebrow={`${persistence.quarantined.length} quarantined`}
          title="Unreadable records"
        >
          <p>
            These records are damaged or come from a newer version. They are
            kept unchanged and do not affect the rest of the library.
          </p>
          <div className="library-grid">
            {persistence.quarantined.map((record) => (
              <QuarantineCard
                key={`${record.store}:${String(record.key)}`}
                onNotice={setNotice}
                record={record}
              />
            ))}
          </div>
        </Panel>
      )}

      <Panel
        eyebrow={`${persistence.scenarios.length} of 30`}
        title="Saved scenarios"
      >
        {persistence.loading ? (
          <p className="empty-state">Reading browser-local scenarios…</p>
        ) : persistence.availability !== "available" ? (
          <p className="empty-state">Saved scenarios could not be read.</p>
        ) : persistence.scenarios.length === 0 ? (
          <div className="empty-state">
            <p>No saved scenarios in this browser.</p>
            <Link className="text-link" href="/simulate">
              Build one in the simulation workspace
            </Link>
          </div>
        ) : (
          <div className="library-grid">
            {persistence.scenarios.map((record) => (
              <ScenarioCard
                key={record.id}
                onNotice={setNotice}
                record={record}
              />
            ))}
          </div>
        )}
      </Panel>

      <Panel eyebrow={`${persistence.runs.length} of 50`} title="Saved runs">
        <div className="panel-actions">
          <Button
            disabled={persistence.runs.length === 0}
            onClick={() => {
              try {
                downloadExport(createRunsCsvExport(persistence.runs));
                setNotice("All saved runs exported as CSV.");
              } catch (error) {
                setNotice(
                  error instanceof Error ? error.message : "Export failed.",
                );
              }
            }}
          >
            Export all runs as CSV
          </Button>
        </div>
        {persistence.loading ? (
          <p className="empty-state">Reading browser-local runs…</p>
        ) : persistence.availability !== "available" ? (
          <p className="empty-state">Saved runs could not be read.</p>
        ) : persistence.runs.length === 0 ? (
          <div className="empty-state">
            <p>No terminal run summaries have been saved.</p>
            <Link className="text-link" href="/simulate">
              Run a simulation
            </Link>
          </div>
        ) : (
          <div className="library-grid">
            {persistence.runs.map((record) => (
              <RunCard key={record.id} onNotice={setNotice} record={record} />
            ))}
          </div>
        )}
      </Panel>

      <footer className="workspace-footer">
        JSON and CSV downloads are the only manual backups in v1.0.0. QueueForge
        does not import records or transmit library contents, and the live
        application still requires the deployed site to load.
      </footer>
    </main>
  );
}
