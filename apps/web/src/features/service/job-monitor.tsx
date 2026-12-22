"use client";

import type { JobEventView } from "@queueforge/api-client";
import { useCallback, useState, type ReactNode } from "react";

import {
  Actions,
  Button,
  ButtonLink,
  Empty,
  Facts,
  Notice,
  Page,
  Section,
} from "@/components/kit";
import { errorMessage, formatDate, formatDuration } from "@/lib/format";

import { ServiceConnection } from "./connection";
import {
  describeJobEvent,
  explainJobError,
  isActive,
  JobStateLabel,
} from "./job-labels";
import styles from "./job-monitor.module.css";
import { JobTable, useServiceJobs, type NamedJob } from "./service-jobs";
import { useService } from "./service-provider";
import { usePoll } from "./use-poll";

function JobDetail({
  job,
  onChanged,
  onSelect,
}: {
  readonly job: NamedJob;
  readonly onChanged: () => void;
  readonly onSelect: (id: string) => void;
}): ReactNode {
  const { client } = useService();
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    async (): Promise<readonly JobEventView[]> =>
      client === null ? [] : (await client.getJobEvents(job.id)).items,
    [client, job.id],
  );
  const events = usePoll(client === null ? null : load, 1_000);
  const act = async (action: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setFailure(null);
    try {
      await action();
    } catch (error) {
      setFailure(errorMessage(error));
    }
    setBusy(false);
    onChanged();
  };
  if (client === null) {
    return null;
  }
  const ran =
    job.startedAt === null || job.finishedAt === null
      ? null
      : Date.parse(job.finishedAt) - Date.parse(job.startedAt);
  return (
    <Section className={styles.detail} title={job.name}>
      <JobStateLabel state={job.state} />
      {job.error === null ? null : (
        <div className={styles.failure}>
          <p>{explainJobError(job.error.code) ?? job.error.message}</p>
          <p>
            {job.error.code}: {job.error.message}
          </p>
        </div>
      )}
      <Facts
        items={[
          ["Replications", `${job.completed} of ${job.total}`],
          [
            "Attempts",
            job.origin === "IMPORTED"
              ? "imported"
              : `${job.attempts} of ${job.maxAttempts}`,
          ],
          ["Submitted", formatDate(job.createdAt)],
          ["Time taken", ran === null ? "n/a" : formatDuration(ran)],
        ]}
      />
      <Actions>
        {job.state === "SUCCEEDED" ? (
          <ButtonLink
            href={`/experiments/view?job=${job.id}`}
            variant="primary"
          >
            Open result
          </ButtonLink>
        ) : null}
        {isActive(job.state) ? (
          <Button
            disabled={busy || job.cancelRequested}
            onClick={() =>
              void act(async () => {
                await client.cancelJob(job.id);
              })
            }
          >
            {job.cancelRequested ? "Cancelling" : "Cancel job"}
          </Button>
        ) : (
          <>
            <Button
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  const next = await client.submitJob(
                    job.experimentId,
                    crypto.randomUUID(),
                  );
                  onSelect(next.id);
                })
              }
            >
              Run again
            </Button>
            <Button
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    `Delete "${job.name}" from the local service, with all its jobs and results?`,
                  )
                ) {
                  void act(() => client.deleteExperiment(job.experimentId));
                }
              }}
              variant="danger"
            >
              Delete experiment
            </Button>
          </>
        )}
      </Actions>
      {failure === null ? null : (
        <Notice tone="bad">
          <p>{failure}</p>
        </Notice>
      )}
      <div>
        <h3>History</h3>
        {events.data === null ? (
          <p>{events.error ?? "Reading the history."}</p>
        ) : (
          <ol className={styles.history}>
            {events.data.map((event, index) => (
              <li key={index}>
                <time dateTime={event.at} title={formatDate(event.at)}>
                  {new Date(event.at).toLocaleTimeString("en-GB")}
                </time>
                <span>{describeJobEvent(event)}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </Section>
  );
}

function Activity(): ReactNode {
  const { client } = useService();
  const load = useCallback(
    async () => (client === null ? null : client.metrics()),
    [client],
  );
  const { data } = usePoll(client === null ? null : load, 2_000);
  if (data === null) {
    return null;
  }
  const duration = (ms: number | null): string =>
    ms === null ? "n/a" : formatDuration(ms);
  return (
    <Section title="Activity">
      <Facts
        items={[
          ["Waiting jobs", data.jobs.QUEUED],
          ["Longest wait now", duration(data.oldestWaitingMs)],
          ["Median time in queue", duration(data.recent.medianQueuedMs)],
          ["Median time to run", duration(data.recent.medianRunMs)],
          ["Lost attempts", data.lostAttempts],
          ["Failed attempts", data.failedAttempts],
        ]}
      />
    </Section>
  );
}

function Jobs({
  initialJobId,
}: {
  readonly initialJobId: string | null;
}): ReactNode {
  const jobs = useServiceJobs();
  const [selected, setSelected] = useState(initialJobId);
  if (jobs.data === null) {
    return (
      <Section title="Jobs">
        <p>
          {jobs.error === null
            ? "Reading jobs from the service."
            : "The jobs appear here when the service answers."}
        </p>
      </Section>
    );
  }
  const current = jobs.data.find(({ id }) => id === selected) ?? jobs.data[0];
  return (
    <>
      {jobs.error === null ? null : (
        <Notice tone="bad">
          <p>
            The service stopped answering. This is the last known state:{" "}
            {jobs.error}
          </p>
        </Notice>
      )}
      <Activity />
      <div className={styles.columns}>
        <Section
          actions={
            <ButtonLink href="/experiments/new">New experiment</ButtonLink>
          }
          title="Jobs"
        >
          {current === undefined ? (
            <Empty>
              <p>
                No jobs yet. Create an experiment and choose &quot;Local
                service&quot; as the place to run it.
              </p>
            </Empty>
          ) : (
            <JobTable
              jobs={jobs.data}
              onSelect={setSelected}
              selected={current.id}
            />
          )}
        </Section>
        {current === undefined ? null : (
          <JobDetail
            job={current}
            key={current.id}
            onChanged={jobs.refresh}
            onSelect={setSelected}
          />
        )}
      </div>
    </>
  );
}

export function JobMonitor({
  initialJobId,
}: {
  readonly initialJobId: string | null;
}): ReactNode {
  const service = useService();
  return (
    <Page
      intro="Experiments on the local service, exactly as its database records them."
      title="Job monitor"
    >
      <Section title="Local service">
        <ServiceConnection />
      </Section>
      {service.client === null ? null : <Jobs initialJobId={initialJobId} />}
    </Page>
  );
}
