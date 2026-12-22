"use client";

import {
  SERIAL_TEMPLATES,
  summariseExperiment,
  type ExperimentReport,
  type ReplicationResult,
} from "@queueforge/sim-core";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Notice, Progress } from "@/components/kit";
import { DifferenceChart, SpreadChart } from "@/features/experiments/charts";
import { describeComparison } from "@/features/experiments/conclusions";
import { designFor, parseDesign } from "@/features/experiments/design";
import { runExperimentInWorker } from "@/features/studio/engine-client";
import { formatDuration } from "@/lib/format";

import styles from "./home.module.css";

const TEMPLATE = SERIAL_TEMPLATES.find(({ id }) => id === "customer-service");
const SPEC =
  TEMPLATE === undefined
    ? null
    : parseDesign({ ...designFor(TEMPLATE.scenario), replications: "30" }).spec;

interface Proof {
  readonly replications: readonly ReplicationResult[];
  readonly report: ExperimentReport;
}

/** A small experiment that runs once the visitor scrolls to it. */
export function LiveProof(): ReactNode {
  const root = useRef<HTMLDivElement>(null);
  const [completed, setCompleted] = useState(0);
  const [proof, setProof] = useState<Proof | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const element = root.current;
    if (element === null || SPEC === null) {
      return;
    }
    const spec = SPEC;
    const controller = new AbortController();
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) {
        return;
      }
      observer.disconnect();
      const results: ReplicationResult[] = [];
      runExperimentInWorker(
        spec,
        (result) => {
          results.push(result);
          setCompleted(results.length);
        },
        controller.signal,
      )
        .then(() =>
          setProof({
            replications: results,
            report: summariseExperiment(spec, results),
          }),
        )
        .catch(() => {
          if (!controller.signal.aborted) {
            setFailed(true);
          }
        });
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }, []);
  return (
    <div className={styles.proof} ref={root}>
      {failed ? (
        <Notice tone="bad">
          <p>The experiment could not run in this browser.</p>
        </Notice>
      ) : proof === null || SPEC === null ? (
        <>
          <h3>Running {SPEC?.replications ?? 0} replications</h3>
          <Progress
            label="Replications of the example"
            total={SPEC?.replications ?? 1}
            value={completed}
          />
        </>
      ) : (
        <ProofResult {...proof} spec={SPEC} />
      )}
    </div>
  );
}

function ProofResult({
  spec,
  replications,
  report,
}: Proof & { readonly spec: NonNullable<typeof SPEC> }): ReactNode {
  const [metric] = report.metrics;
  const [baseline, candidate] = spec.variants;
  const estimate = report.variants[0]?.estimates[0];
  const comparison = report.comparisons[0]?.metrics[0];
  if (
    metric === undefined ||
    baseline === undefined ||
    candidate === undefined ||
    estimate === undefined ||
    comparison === undefined
  ) {
    return null;
  }
  const { minimum, maximum } = estimate.acrossRuns;
  return (
    <>
      <h3>
        {spec.name}: {metric.name.toLowerCase()} in {replications.length} runs
        with the same settings
      </h3>
      <SpreadChart
        metric={metric}
        rows={[
          {
            id: baseline.id,
            name: baseline.name,
            estimate,
            values: replications.map(
              ({ runs }) => runs[0]?.metrics[metric.id] ?? null,
            ),
          },
        ]}
      />
      {minimum === null || maximum === null ? null : (
        <p className={styles.finding}>
          Only the random seed changed, yet the result ranges from{" "}
          {formatDuration(minimum)} to {formatDuration(maximum)}. A single run
          could show you any of these.
        </p>
      )}
      <h3>The same runs with one change: {candidate.name.toLowerCase()}</h3>
      <DifferenceChart
        metric={metric}
        rows={[{ id: candidate.id, name: candidate.name, comparison }]}
      />
      <p className={styles.finding}>
        {describeComparison(metric, comparison, {
          baseline: baseline.name,
          candidate: candidate.name,
        })}
      </p>
    </>
  );
}
