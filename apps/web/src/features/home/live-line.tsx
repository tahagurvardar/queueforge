"use client";

import { SERIAL_TEMPLATES } from "@queueforge/sim-core";
import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";

import { Button } from "@/components/kit";
import { runInWorker } from "@/features/studio/engine-client";
import { ClassLegend, Pipeline } from "@/features/studio/pipeline";
import type { RunOutput } from "@/features/studio/protocol";
import { usePlayback } from "@/features/studio/use-playback";
import { formatClock } from "@/lib/format";

import styles from "./home.module.css";

const TEMPLATE = SERIAL_TEMPLATES.find(({ id }) => id === "warehouse");
/** Starts where the queues have already formed. */
const START_AT = 0.32;

/** The hero is a real run of the engine, not a drawing of one. */
export function LiveLine(): ReactNode {
  const [output, setOutput] = useState<RunOutput | null>(null);
  const [failed, setFailed] = useState(false);
  const controls = usePlayback(output, { speed: "slow" });
  useEffect(() => {
    if (TEMPLATE === undefined) {
      return;
    }
    const controller = new AbortController();
    runInWorker(TEMPLATE.scenario, controller.signal)
      .then(setOutput)
      .catch(() => {
        if (!controller.signal.aborted) {
          setFailed(true);
        }
      });
    return () => controller.abort();
  }, []);

  const [started, setStarted] = useState(false);
  if (output !== null && controls.playback !== null && !started) {
    setStarted(true);
  }
  // Before painting, or the page would flash the empty line at the start.
  useLayoutEffect(() => {
    if (!started) {
      return;
    }
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    controls.seek((output?.result.simulatedMs ?? 0) * START_AT);
    if (!still) {
      controls.play();
    }
    // Only when the run arrives. Later the visitor controls it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started]);

  if (TEMPLATE === undefined) {
    return null;
  }
  const { scenario } = TEMPLATE;
  return (
    <section aria-label="Live example" className={styles.line}>
      <h2 className="sr-only">Live example</h2>
      <div className={styles.lineHead}>
        <p>
          <strong>{scenario.name}</strong>, simulated in your browser right now
        </p>
        <div className={styles.lineControls}>
          <span>
            {failed
              ? "The simulation could not start in this browser."
              : formatClock(controls.at, scenario.arrival.horizonMs)}
          </span>
          <Button
            disabled={controls.playback === null}
            onClick={controls.playing ? controls.pause : controls.play}
          >
            {controls.playing ? "Pause" : "Play"}
          </Button>
        </div>
      </div>
      <Pipeline
        at={controls.at}
        classOf={output?.recording?.classOf ?? []}
        frame={controls.frame}
        scenario={scenario}
      />
      <div className={styles.key}>
        <span className={styles.waiting}>Waiting</span>
        <span className={styles.working}>Being worked on</span>
        <ClassLegend scenario={scenario} />
      </div>
    </section>
  );
}
