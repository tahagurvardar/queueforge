"use client";

import type { JobResultView, JobView } from "@queueforge/api-client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import {
  Button,
  ButtonLink,
  Notice,
  Page,
  Progress,
  Section,
} from "@/components/kit";
import { downloadExport } from "@/features/persistence/exports";
import {
  experimentCsv,
  experimentFile,
  type ExperimentData,
} from "@/features/records/files";
import type { ExperimentSource } from "@/features/records/records";
import { useRecords } from "@/features/records/records-provider";
import {
  explainJobError,
  isActive,
  JobStateLabel,
} from "@/features/service/job-labels";
import { useService } from "@/features/service/service-provider";
import { usePoll } from "@/features/service/use-poll";
import { errorMessage, formatDate } from "@/lib/format";

import styles from "./lab.module.css";
import { ReportView } from "./report-view";

export const SOURCE_NAMES: Readonly<Record<ExperimentSource, string>> = {
  BROWSER: "This browser",
  SERVICE: "Local service",
  IMPORTED: "Imported file, not verified",
};

export function ExportButtons({
  data,
}: {
  readonly data: ExperimentData;
}): ReactNode {
  return (
    <>
      <Button onClick={() => downloadExport(experimentFile(data))}>
        Export JSON
      </Button>
      <Button onClick={() => downloadExport(experimentCsv(data))}>
        Export CSV
      </Button>
    </>
  );
}

function LocalExperimentView({ id }: { readonly id: string }): ReactNode {
  const records = useRecords();
  const router = useRouter();
  const [failure, setFailure] = useState<string | null>(null);
  const record = records.experiments.find((entry) => entry.id === id);
  if (record === undefined) {
    return (
      <Page
        actions={<ButtonLink href="/experiments">All experiments</ButtonLink>}
        title="Experiment"
      >
        <p>
          {records.status === "loading"
            ? "Reading the saved experiment."
            : records.status === "unavailable"
              ? records.error
              : "This experiment is not in this browser. It may have been deleted."}
        </p>
      </Page>
    );
  }
  return (
    <Page
      actions={
        <>
          <ExportButtons data={record} />
          <Button
            onClick={() => {
              if (window.confirm(`Delete "${record.spec.name}"?`)) {
                records
                  .remove("experiments", id)
                  .then(() => router.push("/experiments"))
                  .catch((error: unknown) => setFailure(errorMessage(error)));
              }
            }}
            variant="danger"
          >
            Delete
          </Button>
        </>
      }
      intro={`${SOURCE_NAMES[record.source]}, saved ${formatDate(record.savedAt)}`}
      title={record.spec.name}
    >
      {failure === null ? null : (
        <Notice tone="bad">
          <p>{failure}</p>
        </Notice>
      )}
      {record.source === "IMPORTED" ? (
        <Notice>
          <p>
            This result comes from a file. Its report matches its own data, but
            only a new run can show that the data is genuine.
          </p>
        </Notice>
      ) : null}
      <ReportView data={record} source={SOURCE_NAMES[record.source]} />
    </Page>
  );
}

function ServiceExperimentView({
  jobId,
}: {
  readonly jobId: string;
}): ReactNode {
  const { client, status } = useService();
  const records = useRecords();
  const [result, setResult] = useState<JobResultView | null>(null);
  const [data, setData] = useState<ExperimentData | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const load = useCallback(
    () => (client as NonNullable<typeof client>).getJob(jobId),
    [client, jobId],
  );
  const job = usePoll<JobView>(
    client === null || result !== null ? null : load,
    500,
  );
  const state = result?.job.state ?? job.data?.state;
  useEffect(() => {
    if (client === null || state !== "SUCCEEDED" || result !== null) {
      return;
    }
    let active = true;
    void (async () => {
      try {
        const next = await client.getResult(jobId);
        const { spec } = await client.getExperiment(next.job.experimentId);
        if (active) {
          setResult(next);
          setData({
            spec,
            replications: next.replications,
            report: next.report,
          });
        }
      } catch (error) {
        if (active) {
          setFailure(errorMessage(error));
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [client, jobId, result, state]);

  if (client === null) {
    return (
      <Page
        actions={<ButtonLink href="/jobs">Connect the service</ButtonLink>}
        title="Experiment on the local service"
      >
        <p>
          This result is stored by the local service, which is not connected.
        </p>
      </Page>
    );
  }
  const current = result?.job ?? job.data;
  return (
    <Page
      actions={
        data === null ? (
          <ButtonLink href="/jobs">All jobs</ButtonLink>
        ) : (
          <>
            {savedId === null ? (
              <Button
                disabled={records.status !== "ready"}
                onClick={() => {
                  records
                    .save("experiments", { source: "SERVICE", ...data })
                    .then(({ id }) => setSavedId(id))
                    .catch((error: unknown) => setFailure(errorMessage(error)));
                }}
              >
                Copy to this browser
              </Button>
            ) : (
              <ButtonLink href={`/experiments/view?id=${savedId}`}>
                Open copy in this browser
              </ButtonLink>
            )}
            <ExportButtons data={data} />
          </>
        )
      }
      intro="Stored by the local service on this computer"
      title={data?.spec.name ?? "Experiment on the local service"}
    >
      {failure === null && job.error === null ? null : (
        <Notice tone="bad">
          <p>{failure ?? job.error}</p>
        </Notice>
      )}
      {status === "NO_WORKER" && current?.state === "QUEUED" ? (
        <Notice>
          <p>No worker is running, so this job waits until one starts.</p>
        </Notice>
      ) : null}
      {data !== null ? (
        <ReportView
          data={data}
          source={
            current?.origin === "IMPORTED"
              ? SOURCE_NAMES.IMPORTED
              : SOURCE_NAMES.SERVICE
          }
        />
      ) : current === null ? (
        <p>Reading the job.</p>
      ) : (
        <Section
          actions={
            isActive(current.state) ? (
              <Button
                disabled={current.cancelRequested}
                onClick={() => {
                  client
                    .cancelJob(jobId)
                    .then(job.refresh)
                    .catch((error: unknown) => setFailure(errorMessage(error)));
                }}
              >
                {current.cancelRequested ? "Cancelling" : "Cancel"}
              </Button>
            ) : (
              <ButtonLink href={`/jobs?job=${jobId}`}>Job history</ButtonLink>
            )
          }
          title="Progress"
        >
          <div className={styles.running}>
            <JobStateLabel state={current.state} />
            <Progress
              label="Replications"
              total={current.total}
              value={current.completed}
            />
            <p aria-live="polite">
              {current.completed} of {current.total} replications
              {current.attempts > 1
                ? `, attempt ${current.attempts} of ${current.maxAttempts}`
                : ""}
            </p>
            {current.error === null ? null : (
              <p>
                {explainJobError(current.error.code) ?? current.error.message}
              </p>
            )}
          </div>
        </Section>
      )}
    </Page>
  );
}

export function ExperimentPage({
  recordId,
  jobId,
}: {
  readonly recordId: string | null;
  readonly jobId: string | null;
}): ReactNode {
  if (jobId !== null) {
    return <ServiceExperimentView jobId={jobId} key={jobId} />;
  }
  return <LocalExperimentView id={recordId ?? ""} />;
}
