"use client";

import type { ExperimentSummaryView, JobView } from "@queueforge/api-client";
import Link from "next/link";
import { useCallback, type ReactNode } from "react";

import { Empty, Notice, Progress, Table } from "@/components/kit";
import { formatDate } from "@/lib/format";

import { isActive, JobStateLabel } from "./job-labels";
import styles from "./job-monitor.module.css";
import { useService } from "./service-provider";
import { usePoll, type Polled } from "./use-poll";

export interface NamedJob extends JobView {
  readonly name: string;
}

/** The latest jobs with the names of their experiments. */
export function useServiceJobs(): Polled<readonly NamedJob[]> {
  const { client } = useService();
  const load = useCallback(async (): Promise<readonly NamedJob[]> => {
    if (client === null) {
      return [];
    }
    const [jobs, experiments] = await Promise.all([
      client.listJobs({ limit: 50 }),
      client.listExperiments({ limit: 100 }),
    ]);
    const names = new Map(
      experiments.items.map(({ id, name }: ExperimentSummaryView) => [
        id,
        name,
      ]),
    );
    return jobs.items.map((job) => ({
      ...job,
      name: names.get(job.experimentId) ?? "Older experiment",
    }));
  }, [client]);
  return usePoll(client === null ? null : load, 1_000);
}

export function JobTable({
  jobs,
  selected,
  onSelect,
}: {
  readonly jobs: readonly NamedJob[];
  readonly selected?: string | null;
  readonly onSelect?: (id: string) => void;
}): ReactNode {
  return (
    <Table label="Jobs on the local service">
      <thead>
        <tr>
          <th scope="col">Experiment</th>
          <th scope="col">State</th>
          <th scope="col">Replications</th>
          <th scope="col">Attempts</th>
          <th scope="col">Submitted</th>
        </tr>
      </thead>
      <tbody>
        {jobs.map((job) => (
          <tr
            className={job.id === selected ? styles.current : undefined}
            key={job.id}
          >
            <th scope="row">
              {onSelect === undefined ? (
                <Link href={`/experiments/view?job=${job.id}`}>{job.name}</Link>
              ) : (
                <button
                  aria-pressed={job.id === selected}
                  className={styles.select}
                  onClick={() => onSelect(job.id)}
                  type="button"
                >
                  {job.name}
                </button>
              )}
            </th>
            <td>
              <JobStateLabel state={job.state} />
            </td>
            <td className={styles.progressCell}>
              {job.completed} of {job.total}
              {isActive(job.state) ? (
                <Progress
                  label={`Replications of ${job.name}`}
                  total={job.total}
                  value={job.completed}
                />
              ) : null}
            </td>
            <td>
              {job.origin === "IMPORTED"
                ? "imported"
                : `${job.attempts} of ${job.maxAttempts}`}
            </td>
            <td>{formatDate(job.createdAt)}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

export function ServiceJobs(): ReactNode {
  const { data, error } = useServiceJobs();
  if (data === null) {
    return error === null ? (
      <p>Reading jobs from the service.</p>
    ) : (
      <Notice tone="bad">
        <p>The service did not answer: {error}</p>
      </Notice>
    );
  }
  return data.length === 0 ? (
    <Empty>
      <p>
        No jobs yet. Choose &quot;Local service&quot; when you run an
        experiment.
      </p>
    </Empty>
  ) : (
    <JobTable jobs={data} />
  );
}
