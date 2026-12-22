"use client";

import { digest, type SerialScenario } from "@queueforge/sim-core";
import Link from "next/link";
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { Button, Notice, Tabs } from "@/components/kit";
import {
  useRecords,
  type RecordsValue,
} from "@/features/records/records-provider";
import type { RunRecord } from "@/features/records/records";
import {
  draftFromScenario,
  parseDraft,
  type DraftErrors,
  type ScenarioDraft,
} from "@/features/scenarios/draft";
import {
  DEFAULT_SOURCE,
  findSource,
  type SourceId,
} from "@/features/scenarios/sources";
import { errorMessage, plural } from "@/lib/format";

import { CancelledError, runInWorker } from "./engine-client";
import { EventTimeline, Journey } from "./events";
import { ClassLegend, Pipeline } from "./pipeline";
import type { RunOutput } from "./protocol";
import { Results } from "./results";
import { SetupPanel } from "./setup-panel";
import styles from "./studio.module.css";
import { Transport } from "./transport";
import { usePlayback } from "./use-playback";

type InspectorTab = "results" | "events" | "item";

/** Compares a new run with the saved one it repeats. */
export function replayMatches(saved: RunRecord, output: RunOutput): boolean {
  return digest(saved.result) === digest(output.result);
}

function useEngineRun() {
  const [output, setOutput] = useState<RunOutput | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const run = useCallback(async (scenario: SerialScenario): Promise<void> => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setRunning(true);
    setError(null);
    try {
      const next = await runInWorker(scenario, controller.signal);
      setOutput(next);
    } catch (caught) {
      if (caught instanceof CancelledError) {
        return;
      }
      setError(errorMessage(caught));
    }
    if (active.current === controller) {
      setRunning(false);
    }
  }, []);
  return { output, running, error, run };
}

function SaveRun({
  output,
  records,
}: {
  readonly output: RunOutput;
  readonly records: RecordsValue;
}): ReactNode {
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const saved = records.runs.find(
    ({ result }) => result.runId === output.result.runId,
  );
  return (
    <div className={styles.save}>
      {saved === undefined ? (
        <Button
          disabled={records.status !== "ready"}
          onClick={() => {
            records
              .save("runs", {
                scenario: output.scenario,
                result: output.result,
              })
              .then(() => setFailed(false))
              .catch((error: unknown) => {
                setFailed(true);
                setMessage(errorMessage(error));
              });
          }}
        >
          Save run
        </Button>
      ) : (
        <p role="status">
          This run is saved in this browser.{" "}
          <Link href={`/runs/${saved.id}`}>Open saved run</Link>
        </p>
      )}
      {records.status === "unavailable" ? <p>{records.error}</p> : null}
      {failed ? <p role="alert">{message}</p> : null}
    </div>
  );
}

function StudioWorkspace({
  initialSource,
  initialScenario,
  replay,
  records,
}: {
  readonly initialSource: SourceId;
  readonly initialScenario: SerialScenario;
  readonly replay: RunRecord | null;
  readonly records: RecordsValue;
}): ReactNode {
  const [source, setSource] = useState(initialSource);
  const [draft, setDraft] = useState<ScenarioDraft>(() =>
    draftFromScenario(initialScenario),
  );
  const [errors, setErrors] = useState<DraftErrors | null>(null);
  const [tab, setTab] = useState<InspectorTab>("results");
  const [entity, setEntity] = useState<number | null>(null);
  const { output, running, error, run } = useEngineRun();
  const controls = usePlayback(output);

  const line = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState(false);
  if (!opened && controls.playback !== null && output !== null) {
    // Open where most is waiting. The first moments show an empty line.
    setOpened(true);
    const { stages, bottleneckStageId } = output.result.metrics;
    const busiest = stages.findIndex(
      ({ stageId }) => stageId === bottleneckStageId,
    );
    controls.seek(controls.playback.peakAt(Math.max(0, busiest)));
  }

  // The first run needs no input, so the workspace never opens empty.
  useEffect(() => {
    void run(initialScenario);
  }, [initialScenario, run]);

  const submit = (next: ScenarioDraft): void => {
    const parsed = parseDraft(next);
    setErrors(parsed.errors);
    if (parsed.scenario !== null) {
      setEntity(null);
      void run(parsed.scenario);
      // On a phone the line is below the settings.
      if (matchMedia("(max-width: 52rem)").matches) {
        line.current?.scrollIntoView();
      }
    }
  };
  const scenario = output?.scenario ?? initialScenario;
  const current = parseDraft(draft).scenario;
  const changed =
    output !== null &&
    !running &&
    (current === null || digest(current) !== digest(output.scenario));
  const classOf = output?.recording?.classOf ?? [];
  const select = (next: number | null): void => {
    setEntity(next);
    setTab("item");
  };
  const seek = (at: number): void => {
    controls.pause();
    controls.seek(at);
  };

  return (
    <main className={styles.studio}>
      <SetupPanel
        changed={changed}
        draft={draft}
        errors={errors}
        onChange={(next) => {
          setDraft(next);
          if (errors !== null) {
            setErrors(parseDraft(next).errors);
          }
        }}
        onRun={() => submit(draft)}
        onSource={(next) => {
          const found = findSource(next, records);
          if (found !== null) {
            const nextDraft = draftFromScenario(found);
            setSource(next);
            setDraft(nextDraft);
            submit(nextDraft);
          }
        }}
        records={records}
        running={running}
        source={source}
      />
      <div
        className={styles.line}
        ref={line}
        style={{ "--stages": scenario.stages.length } as CSSProperties}
      >
        <header className={styles.title}>
          <h2>{scenario.name}</h2>
          <ClassLegend scenario={scenario} />
        </header>
        {error === null ? null : (
          <Notice tone="bad">
            <p>{error}</p>
          </Notice>
        )}
        {replay === null || output === null || changed ? null : (
          <Notice tone={replayMatches(replay, output) ? "info" : "bad"}>
            <p role="status">
              {replayMatches(replay, output)
                ? "Replay verified: this run gave exactly the saved result."
                : "This run differs from the saved result."}
            </p>
          </Notice>
        )}
        {output !== null && output.recording === null ? (
          <Notice>
            <p>
              This run has {plural(output.result.emittedEvents, "event")}, which
              is too many to play back. Its results are complete.
            </p>
          </Notice>
        ) : null}
        <Pipeline
          at={controls.at}
          classOf={classOf}
          frame={controls.frame}
          onSelect={select}
          scenario={scenario}
          selected={entity}
        />
        <Transport controls={controls} scenario={scenario} />
      </div>
      <aside aria-label="Inspector" className={styles.inspector}>
        <Tabs
          label="Inspector"
          onSelect={setTab}
          selected={tab}
          tabs={[
            { id: "results", name: "Whole run" },
            { id: "events", name: "Events" },
            { id: "item", name: "Follow one" },
          ]}
        >
          {output === null ? (
            <p>{running ? "Running the simulation." : "No run yet."}</p>
          ) : tab === "results" ? (
            <>
              <Results result={output.result} scenario={output.scenario} />
              <SaveRun
                key={output.result.runId}
                output={output}
                records={records}
              />
            </>
          ) : controls.playback === null ? (
            <p>This run was not recorded for playback.</p>
          ) : tab === "events" ? (
            <EventTimeline
              index={controls.frame?.index ?? 0}
              onSeek={seek}
              onSelect={select}
              playback={controls.playback}
              scenario={scenario}
            />
          ) : (
            <Journey
              classOf={classOf}
              entity={entity}
              onSeek={seek}
              onSelect={setEntity}
              playback={controls.playback}
              scenario={scenario}
            />
          )}
        </Tabs>
      </aside>
    </main>
  );
}

export function Studio({
  template,
  savedId,
  runId,
}: {
  readonly template: string | null;
  readonly savedId: string | null;
  readonly runId: string | null;
}): ReactNode {
  const records = useRecords();
  const needsRecords = savedId !== null || runId !== null;
  if (needsRecords && records.status === "loading") {
    return (
      <main className={styles.studio}>
        <p>Reading saved records.</p>
      </main>
    );
  }
  const replay = records.runs.find(({ id }) => id === runId) ?? null;
  const source: SourceId =
    savedId !== null
      ? `saved:${savedId}`
      : template !== null
        ? `template:${template}`
        : DEFAULT_SOURCE;
  const scenario = replay?.scenario ?? findSource(source, records);
  if (scenario === null || (runId !== null && replay === null)) {
    return (
      <main className={styles.studio}>
        <Notice tone="bad">
          <p>
            This link points to a record that is not in this browser. It may
            have been deleted.
          </p>
          <Link href="/simulate">Open the studio with a template</Link>
        </Notice>
      </main>
    );
  }
  return (
    <StudioWorkspace
      initialScenario={scenario}
      initialSource={source}
      key={`${source}:${runId}`}
      records={records}
      replay={replay}
    />
  );
}
