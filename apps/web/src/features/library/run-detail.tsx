"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

import { Button, Panel, StatusBadge } from "@/components/ui";
import {
  createRunJsonExport,
  createRunsCsvExport,
  downloadExport,
} from "@/features/persistence/exports";
import { usePersistence } from "@/features/persistence/persistence-provider";
import { RepositoryError } from "@/features/persistence/repository";
import type { SavedRunRecord } from "@/features/persistence/types";
import { assessReplayEligibility } from "@/features/replay/replay";
import { ActiveConfigurationSummary } from "@/features/simulation/active-configuration-summary";
import { TerminalSummary } from "@/features/simulation/metrics/terminal-summary";

import { sourceLabel } from "./library-view";

type RunState =
  | { readonly status: "loading" | "missing" | "deleted" }
  | { readonly status: "unreadable"; readonly message: string }
  | { readonly status: "found"; readonly record: SavedRunRecord };

const UNAVAILABLE_COPY = {
  missing: [
    "Not found",
    "Saved run unavailable",
    "This record is not present in this browser profile. It may have been deleted or cleared with site data.",
  ],
  deleted: [
    "Deleted",
    "Saved run deleted",
    "The run was removed from this browser profile.",
  ],
  unreadable: [
    "Unreadable",
    "Saved run cannot be read",
    "The record may still be stored in this browser. The local library lists unreadable records and can export or delete them.",
  ],
} as const;

export function RunDetail({
  runRecordId,
}: {
  readonly runRecordId: string;
}): ReactNode {
  const persistence = usePersistence();
  const getRun = persistence.getRun;
  const [state, setState] = useState<RunState>({ status: "loading" });
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    void getRun(runRecordId)
      .then((next) => {
        if (active) {
          setState(
            next === null
              ? { status: "missing" }
              : { status: "found", record: next },
          );
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setState({
            status: "unreadable",
            message:
              error instanceof RepositoryError
                ? error.message
                : "The saved run could not be read.",
          });
        }
      });
    return () => {
      active = false;
    };
  }, [getRun, runRecordId]);

  if (state.status === "loading") {
    return (
      <main className="container workspace-shell">
        <p className="empty-state">Reading saved run…</p>
      </main>
    );
  }
  if (state.status !== "found") {
    const [eyebrow, title, message] = UNAVAILABLE_COPY[state.status];
    return (
      <main className="container workspace-shell">
        <Panel eyebrow={eyebrow} title={title}>
          {state.status === "unreadable" ? <p>{state.message}</p> : null}
          <p>{message}</p>
          <Link className="text-link" href="/library">
            Return to local library
          </Link>
        </Panel>
      </main>
    );
  }

  const { record } = state;
  const replay = assessReplayEligibility(record);
  return (
    <main className="container workspace-shell">
      <section className="workspace-intro">
        <div>
          <p className="eyebrow">Saved authoritative output</p>
          <h1>{record.config.name}</h1>
        </div>
        <div className="stack">
          <StatusBadge
            status={record.summary.isComplete ? "COMPLETED" : "PARTIAL"}
          />
          <p>{sourceLabel(record)}</p>
        </div>
      </section>
      <div aria-live="polite" className="sr-status" role="status">
        {notice}
      </div>

      <Panel eyebrow="Record identity" title="Persistence metadata">
        <dl className="identity-grid">
          <div>
            <dt>Record ID</dt>
            <dd>{record.id}</dd>
          </div>
          <div>
            <dt>Saved at</dt>
            <dd>{record.savedAt}</dd>
          </div>
          <div>
            <dt>Result key</dt>
            <dd>{record.resultKey}</dd>
          </div>
          <div>
            <dt>Config digest</dt>
            <dd>{record.configDigest}</dd>
          </div>
          <div>
            <dt>Engine run ID</dt>
            <dd>{record.engineRunId}</dd>
          </div>
          <div>
            <dt>Engine version</dt>
            <dd>{record.engineVersion}</dd>
          </div>
          <div>
            <dt>Scenario schema</dt>
            <dd>{record.config.schemaVersion}</dd>
          </div>
          <div>
            <dt>Run record version</dt>
            <dd>{record.recordVersion}</dd>
          </div>
          <div>
            <dt>Replay eligibility</dt>
            <dd>{replay.status}</dd>
          </div>
        </dl>
        <p className="projection-disclaimer">{replay.message}</p>
        <div className="card-actions">
          {replay.status === "VERIFIED" ? (
            <Link
              className="button button--primary"
              href={`/simulate?replay=${encodeURIComponent(record.id)}`}
            >
              Replay and verify
            </Link>
          ) : null}
          <Button
            onClick={() => {
              downloadExport(createRunJsonExport(record));
              setNotice("Run JSON export prepared.");
            }}
          >
            Export JSON
          </Button>
          <Button
            onClick={() => {
              downloadExport(createRunsCsvExport([record]));
              setNotice("Run CSV export prepared.");
            }}
          >
            Export CSV
          </Button>
          <Button
            onClick={() => {
              if (window.confirm("Delete this saved run?")) {
                void persistence
                  .deleteRun(record.id)
                  .then(() => {
                    setState({ status: "deleted" });
                  })
                  .catch(() => undefined);
              }
            }}
            variant="danger"
          >
            Delete run
          </Button>
        </div>
      </Panel>

      <ActiveConfigurationSummary
        config={record.config}
        presetName={null}
        source="custom"
      />
      <TerminalSummary summary={record.summary} />
      <footer className="workspace-footer">
        This view contains the saved configuration and terminal summary only;
        event streams, workloads, and UI history are not persisted.
      </footer>
    </main>
  );
}
