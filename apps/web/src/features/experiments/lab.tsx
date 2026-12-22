"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import {
  Actions,
  Button,
  ButtonLink,
  Empty,
  Notice,
  Page,
  Progress,
  Section,
  State,
} from "@/components/kit";
import type { ExperimentRecord } from "@/features/records/records";
import { useRecords } from "@/features/records/records-provider";
import { useService } from "@/features/service/service-provider";
import { ServiceJobs } from "@/features/service/service-jobs";
import { formatDate, plural } from "@/lib/format";

import { describeComparison, effectOf } from "./conclusions";
import { SOURCE_NAMES } from "./experiment-page";
import styles from "./lab.module.css";
import { EffectState, ReportView } from "./report-view";
import { useRunner } from "./runner-provider";

/** The experiment that runs in this browser, or the last one that ended. */
export function LocalRun(): ReactNode {
  const { current, cancel } = useRunner();
  if (current === null) {
    return null;
  }
  const { spec, state, completed, error, recordId } = current;
  return (
    <Section
      actions={
        state === "RUNNING" ? (
          <Button onClick={cancel}>Cancel</Button>
        ) : recordId === null ? null : (
          <ButtonLink
            href={`/experiments/view?id=${recordId}`}
            variant="primary"
          >
            Open result
          </ButtonLink>
        )
      }
      title={spec.name}
    >
      <div className={styles.running}>
        {state === "RUNNING" ? (
          <State tone="working">Running in this browser</State>
        ) : state === "FINISHED" ? (
          <State tone="good">Finished</State>
        ) : state === "CANCELLED" ? (
          <State tone="neutral">Cancelled</State>
        ) : (
          <State tone="bad">Failed</State>
        )}
        <Progress
          label="Replications"
          total={spec.replications}
          value={completed}
        />
        <p aria-live="polite">
          {completed} of {spec.replications} replications with{" "}
          {plural(spec.variants.length, "variant")}
        </p>
        {error === null ? null : (
          <Notice tone="bad">
            <p>{error}</p>
          </Notice>
        )}
      </div>
    </Section>
  );
}

function headline({ spec, report }: ExperimentRecord): ReactNode {
  const [first] = report.comparisons;
  const metric = report.metrics[0];
  const comparison = first?.metrics[0];
  if (metric === undefined || comparison === undefined) {
    return `${plural(report.completedReplications, "replication")} of one variant`;
  }
  return describeComparison(metric, comparison, {
    baseline: spec.variants[0]?.name ?? "the baseline",
    candidate: spec.variants[1]?.name ?? "The variant",
  });
}

export function ExperimentLab(): ReactNode {
  const records = useRecords();
  const service = useService();
  const { current } = useRunner();
  const partial =
    current !== null &&
    current.data !== null &&
    current.state !== "RUNNING" &&
    current.recordId === null
      ? current.data
      : null;
  return (
    <Page
      actions={
        <ButtonLink href="/experiments/new" variant="primary">
          New experiment
        </ButtonLink>
      }
      intro="One run can mislead, because luck decides who arrives when. An experiment repeats every variant with many seeds and shows how sure the difference is."
      title="Experiments"
    >
      <LocalRun />
      {partial === null ? null : (
        <>
          <Notice>
            <p>
              This result is not saved, because the experiment did not finish or
              the browser could not store it. It disappears when you reload.
            </p>
          </Notice>
          <ReportView data={partial} source={SOURCE_NAMES.BROWSER} />
        </>
      )}
      <Section title="Results in this browser">
        {records.status === "loading" ? (
          <p>Reading saved experiments.</p>
        ) : records.status === "unavailable" ? (
          <Notice tone="bad">
            <p>{records.error}</p>
          </Notice>
        ) : records.experiments.length === 0 ? (
          <Empty>
            <p>
              No experiment has finished in this browser yet. Start with one
              question, such as whether one more server at the busiest stage
              shortens the lead time.
            </p>
            <Actions>
              <ButtonLink href="/experiments/new">New experiment</ButtonLink>
              <ButtonLink href="/library">Import a file</ButtonLink>
            </Actions>
          </Empty>
        ) : (
          <ul className={styles.list}>
            {records.experiments.map((record) => {
              const metric = record.report.metrics[0];
              const comparison = record.report.comparisons[0]?.metrics[0];
              return (
                <li key={record.id}>
                  <div>
                    <Link href={`/experiments/view?id=${record.id}`}>
                      {record.spec.name}
                    </Link>
                    <p>{headline(record)}</p>
                    <p>
                      {SOURCE_NAMES[record.source]},{" "}
                      {formatDate(record.savedAt)},{" "}
                      {plural(
                        record.report.completedReplications,
                        "replication",
                      )}
                    </p>
                  </div>
                  {metric === undefined || comparison === undefined ? null : (
                    <EffectState effect={effectOf(metric, comparison)} />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Section>
      {service.client === null ? null : (
        <Section
          actions={<ButtonLink href="/jobs">Job monitor</ButtonLink>}
          title="On the local service"
        >
          <ServiceJobs />
        </Section>
      )}
    </Page>
  );
}
