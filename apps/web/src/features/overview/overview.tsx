"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import {
  Actions,
  Button,
  ButtonLink,
  Empty,
  Facts,
  Notice,
  Page,
  Progress,
  Section,
  State,
} from "@/components/kit";
import { APPLICATION_VERSION } from "@/config/release";
import { useRunner } from "@/features/experiments/runner-provider";
import { usePersistence } from "@/features/persistence/persistence-provider";
import { useRecords } from "@/features/records/records-provider";
import { SERVICE_STATES } from "@/features/service/connection";
import { isActive, JobStateLabel } from "@/features/service/job-labels";
import { useServiceJobs, type NamedJob } from "@/features/service/service-jobs";
import { useService } from "@/features/service/service-provider";
import { STOP_REASONS } from "@/features/studio/labels";
import { formatDate, formatDuration, MISSING, plural } from "@/lib/format";

import styles from "./overview.module.css";

function BrowserSection(): ReactNode {
  const { current, cancel } = useRunner();
  const records = useRecords();
  const version1 = usePersistence();
  const running = current?.state === "RUNNING" ? current : null;
  const unreadable = records.unreadable.length + version1.quarantined.length;
  const count = (value: number): string =>
    records.status === "ready" ? String(value) : MISSING;
  return (
    <Section
      actions={
        running === null ? undefined : <Button onClick={cancel}>Cancel</Button>
      }
      title="This browser"
    >
      <Facts
        items={[
          [
            "State",
            records.status === "unavailable" ? (
              <State key="state" tone="bad">
                Storage unavailable
              </State>
            ) : running === null ? (
              <State key="state" tone="neutral">
                Idle
              </State>
            ) : (
              <State key="state" tone="working">
                Running an experiment
              </State>
            ),
          ],
          ["Saved scenarios", count(records.scenarios.length)],
          ["Saved runs", count(records.runs.length)],
          ["Saved experiments", count(records.experiments.length)],
          ["QueueForge", `Version ${APPLICATION_VERSION}`],
          [
            "Version 1 records",
            version1.loading || version1.availability !== "available"
              ? MISSING
              : String(version1.scenarios.length + version1.runs.length),
          ],
        ]}
      />
      {running === null ? null : (
        <div className={styles.now}>
          <p>
            <Link href="/experiments">{running.spec.name}</Link>:{" "}
            {running.completed} of {running.spec.replications} replications
          </p>
          <Progress
            label="Replications in this browser"
            total={running.spec.replications}
            value={running.completed}
          />
        </div>
      )}
      {unreadable === 0 ? null : (
        <div className={styles.now}>
          <Notice>
            <p>
              {plural(unreadable, "record")} cannot be read.{" "}
              <Link href="/library">Look at them in the library</Link>
            </p>
          </Notice>
        </div>
      )}
    </Section>
  );
}

function ServiceSection({
  jobs,
}: {
  readonly jobs: readonly NamedJob[] | null;
}): ReactNode {
  const service = useService();
  const [tone, name] = SERVICE_STATES[service.status];
  const active = (jobs ?? []).filter(({ state }) => isActive(state));
  const known = jobs !== null && service.status !== "UNREACHABLE";
  return (
    <Section
      actions={
        <ButtonLink href="/jobs">
          {service.client === null ? "Connect" : "Job monitor"}
        </ButtonLink>
      }
      title="Local service"
    >
      {service.client === null ? (
        <>
          <State tone={tone}>{name}</State>
          <div className={styles.now}>
            <Empty>
              <p>
                Everything works without it. The service keeps long experiments
                running after you close this page.
              </p>
            </Empty>
          </div>
        </>
      ) : (
        <>
          <Facts
            items={[
              [
                "State",
                <State key="state" tone={tone}>
                  {name}
                </State>,
              ],
              [
                "Live workers",
                service.readiness === null
                  ? MISSING
                  : String(service.readiness.liveWorkers),
              ],
              [
                "Waiting jobs",
                known
                  ? String(
                      active.filter(({ state }) => state === "QUEUED").length,
                    )
                  : MISSING,
              ],
              [
                "Running jobs",
                known
                  ? String(
                      active.filter(({ state }) => state === "RUNNING").length,
                    )
                  : MISSING,
              ],
            ]}
          />
          {known
            ? active.slice(0, 4).map((job) => (
                <div className={styles.now} key={job.id}>
                  <p>
                    <Link href={`/jobs?job=${job.id}`}>{job.name}</Link>:{" "}
                    {job.completed} of {job.total} replications
                  </p>
                  <Progress
                    label={`Replications of ${job.name}`}
                    total={job.total}
                    value={job.completed}
                  />
                </div>
              ))
            : null}
        </>
      )}
    </Section>
  );
}

interface Finished {
  readonly key: string;
  readonly at: string;
  readonly kind: string;
  readonly name: string;
  readonly href: string;
  readonly detail: string;
  readonly state?: ReactNode;
}

/** What runs now and what ended last. Every figure comes from real state. */
export function Overview(): ReactNode {
  const records = useRecords();
  const { data: jobs } = useServiceJobs();
  const recent: readonly Finished[] = [
    ...records.runs.map(({ id, savedAt, scenario, result }) => ({
      key: id,
      at: savedAt,
      kind: "Run",
      name: scenario.name,
      href: `/runs/${id}`,
      detail: `${plural(result.metrics.completed, "item")} finished, mean lead time ${
        result.metrics.leadTime.mean === null
          ? MISSING
          : formatDuration(result.metrics.leadTime.mean)
      }`,
      state:
        result.stopReason === null ? null : (
          <State tone={result.stopReason === "COMPLETED" ? "good" : "waiting"}>
            {STOP_REASONS[result.stopReason]}
          </State>
        ),
    })),
    ...records.experiments.map(({ id, savedAt, spec, report }) => ({
      key: id,
      at: savedAt,
      kind: "Experiment",
      name: spec.name,
      href: `/experiments/view?id=${id}`,
      detail: `${plural(report.completedReplications, "replication")} of ${plural(spec.variants.length, "variant")}`,
      state: <State tone="good">Finished</State>,
    })),
    ...(jobs ?? [])
      .filter(({ state }) => !isActive(state))
      .map((job) => ({
        key: job.id,
        at: job.finishedAt ?? job.createdAt,
        kind: "Service job",
        name: job.name,
        href:
          job.state === "SUCCEEDED"
            ? `/experiments/view?job=${job.id}`
            : `/jobs?job=${job.id}`,
        detail: `${job.completed} of ${job.total} replications`,
        state: <JobStateLabel state={job.state} />,
      })),
  ]
    .sort((left, right) => right.at.localeCompare(left.at))
    .slice(0, 8);
  return (
    <Page
      actions={
        <>
          <ButtonLink href="/simulate" variant="primary">
            Open studio
          </ButtonLink>
          <ButtonLink href="/experiments/new">New experiment</ButtonLink>
        </>
      }
      intro="What runs right now, where it runs, and what was finished last."
      title="Overview"
    >
      <div className={styles.columns}>
        <BrowserSection />
        <ServiceSection jobs={jobs} />
      </div>
      <Section
        actions={<ButtonLink href="/library">Library</ButtonLink>}
        title="Finished last"
      >
        {records.status === "loading" ? (
          <p>Reading saved records.</p>
        ) : recent.length === 0 ? (
          <Empty>
            <p>
              Nothing has been saved yet. Run a template in the studio and save
              the run, or start an experiment.
            </p>
            <Actions>
              <ButtonLink href="/simulate">Open studio</ButtonLink>
            </Actions>
          </Empty>
        ) : (
          <ul className={styles.recent}>
            {recent.map(({ key, at, kind, name, href, detail, state }) => (
              <li key={key}>
                <span className={styles.kind}>{kind}</span>
                <div>
                  <Link href={href}>{name}</Link>
                  <p>
                    {detail}, <time dateTime={at}>{formatDate(at)}</time>
                  </p>
                </div>
                {state}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </Page>
  );
}
