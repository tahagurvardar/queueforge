"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import {
  Button,
  ButtonLink,
  Facts,
  Notice,
  Page,
  Section,
} from "@/components/kit";
import { downloadExport } from "@/features/persistence/exports";
import { runFile } from "@/features/records/files";
import { isRunRecordId } from "@/features/records/records";
import { useRecords } from "@/features/records/records-provider";
import { describeScenario } from "@/features/studio/labels";
import { Results } from "@/features/studio/results";
import { errorMessage, formatDate } from "@/lib/format";

import { RunDetail } from "./run-detail";

function SavedRun({ id }: { readonly id: string }): ReactNode {
  const records = useRecords();
  const router = useRouter();
  const [failure, setFailure] = useState<string | null>(null);
  const record = records.runs.find((entry) => entry.id === id);
  if (record === undefined) {
    const unreadable = records.unreadable.some(({ key }) => key === id);
    return (
      <Page
        actions={<ButtonLink href="/library">Library</ButtonLink>}
        title="Saved run"
      >
        <p>
          {records.status === "loading"
            ? "Reading the saved run."
            : records.status === "unavailable"
              ? records.error
              : unreadable
                ? "This run cannot be read. The library can export or delete it."
                : "This run is not in this browser. It may have been deleted."}
        </p>
      </Page>
    );
  }
  const { scenario, result, savedAt } = record;
  return (
    <Page
      actions={
        <>
          <ButtonLink href={`/simulate?run=${id}`} variant="primary">
            Replay in studio
          </ButtonLink>
          <Button onClick={() => downloadExport(runFile(record))}>
            Export JSON
          </Button>
          <Button
            onClick={() => {
              if (window.confirm(`Delete the run "${scenario.name}"?`)) {
                records
                  .remove("runs", id)
                  .then(() => router.push("/library"))
                  .catch((error: unknown) => setFailure(errorMessage(error)));
              }
            }}
            variant="danger"
          >
            Delete
          </Button>
        </>
      }
      intro={`${describeScenario(scenario)}. Saved ${formatDate(savedAt)}`}
      title={scenario.name}
    >
      {failure === null ? null : (
        <Notice tone="bad">
          <p>{failure}</p>
        </Notice>
      )}
      <Section title="Result">
        <Results result={result} scenario={scenario} />
      </Section>
      <Section title="Identity">
        <Facts
          items={[
            ["Seed", String(scenario.seed)],
            ["Engine", result.engineVersion],
            ["Run", result.runId],
            ["Demand digest", result.workloadDigest],
            ["Event digest", result.eventDigest],
          ]}
        />
      </Section>
    </Page>
  );
}

/** Version 1 and version 2 runs share the address, but not the record. */
export function RunPage({ id }: { readonly id: string }): ReactNode {
  return isRunRecordId(id) ? (
    <SavedRun id={id} />
  ) : (
    <RunDetail runRecordId={id} />
  );
}
