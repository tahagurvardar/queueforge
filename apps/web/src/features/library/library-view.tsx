"use client";

import { serialScenarioFromV1 } from "@queueforge/sim-core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import {
  Actions,
  Button,
  ButtonLink,
  Empty,
  Notice,
  Page,
  Section,
  SelectField,
  State,
  TextField,
} from "@/components/kit";
import { SOURCE_NAMES } from "@/features/experiments/experiment-page";
import { useRunner } from "@/features/experiments/runner-provider";
import {
  createQuarantinedJsonExport,
  createRunJsonExport,
  createRunsCsvExport,
  createScenarioJsonExport,
  downloadExport,
  type DownloadableExport,
} from "@/features/persistence/exports";
import { usePersistence } from "@/features/persistence/persistence-provider";
import type {
  SavedRunRecord,
  SavedScenarioRecord,
} from "@/features/persistence/types";
import {
  confirmsRun,
  experimentCsv,
  experimentFile,
  readExportFile,
  runFile,
  scenarioFile,
  unreadableFile,
} from "@/features/records/files";
import { useRecords } from "@/features/records/records-provider";
import { assessReplayEligibility } from "@/features/replay/replay";
import { runInWorker } from "@/features/studio/engine-client";
import { describeScenario, STOP_REASONS } from "@/features/studio/labels";
import {
  errorMessage,
  formatDate,
  formatDuration,
  formatNumber,
  MISSING,
  plural,
} from "@/lib/format";

import styles from "./library.module.css";

type Kind = "Scenario" | "Run" | "Experiment";

/** Runs an action and reports its outcome in the status line. */
type Act = (done: string, action: () => unknown) => void;

interface Item {
  readonly id: string;
  readonly kind: Kind;
  readonly version: 1 | 2;
  readonly name: string;
  readonly savedAt: string;
  readonly detail: string;
  readonly href: string;
  readonly actions: ReactNode;
  readonly remove: () => Promise<void>;
}

function Download({
  name,
  label = "Export JSON",
  file,
  act,
}: {
  readonly name: string;
  readonly label?: string;
  readonly file: () => DownloadableExport;
  readonly act: Act;
}): ReactNode {
  return (
    <Button
      aria-label={`${label} of ${name}`}
      onClick={() => act("The file was created.", () => downloadExport(file()))}
    >
      {label}
    </Button>
  );
}

export function sourceLabel({ source }: SavedRunRecord): string {
  switch (source.type) {
    case "PRESET":
      return `from preset ${source.presetId}`;
    case "CUSTOM":
      return "from a custom scenario";
    case "SAVED_SCENARIO":
      return "from a saved scenario";
    case "COMPARISON":
      return "from a comparison";
  }
}

function LegacyScenarioActions({
  record,
  act,
}: {
  readonly record: SavedScenarioRecord;
  readonly act: Act;
}): ReactNode {
  const persistence = usePersistence();
  const records = useRecords();
  const [name, setName] = useState<string | null>(null);
  const current = record.config.name;
  if (name !== null) {
    return (
      <form
        className={styles.rename}
        onSubmit={(event) => {
          event.preventDefault();
          act("The scenario was renamed.", async () => {
            await persistence.renameScenario(record.id, name);
            setName(null);
          });
        }}
      >
        <TextField
          autoFocus
          label="Scenario name"
          maxLength={120}
          onChange={(event) => setName(event.target.value)}
          required
          value={name}
        />
        <Button type="submit" variant="primary">
          Save name
        </Button>
        <Button onClick={() => setName(null)}>Cancel</Button>
      </form>
    );
  }
  return (
    <>
      <Button
        aria-label={`Convert ${current} to version 2`}
        disabled={records.status !== "ready"}
        onClick={() =>
          act("A version 2 copy was saved. The original is unchanged.", () =>
            records.save("scenarios", {
              scenario: serialScenarioFromV1(record.config),
            }),
          )
        }
      >
        Convert to version 2
      </Button>
      <ButtonLink
        aria-label={`Compare rules with ${current}`}
        href={`/v1/compare?scenario=${encodeURIComponent(record.id)}`}
        prefetch={false}
      >
        Compare
      </ButtonLink>
      <Button aria-label={`Rename ${current}`} onClick={() => setName(current)}>
        Rename
      </Button>
      <Button
        aria-label={`Duplicate ${current}`}
        onClick={() =>
          act("The scenario was duplicated.", () =>
            persistence.duplicateScenario(record.id),
          )
        }
      >
        Duplicate
      </Button>
      <Download
        act={act}
        file={() => createScenarioJsonExport(record)}
        name={current}
      />
    </>
  );
}

function LegacyRunActions({
  record,
  act,
}: {
  readonly record: SavedRunRecord;
  readonly act: Act;
}): ReactNode {
  const { name } = record.config;
  return (
    <>
      {assessReplayEligibility(record).status === "VERIFIED" ? (
        <ButtonLink
          aria-label={`Replay ${name}`}
          href={`/v1/simulate?replay=${encodeURIComponent(record.id)}`}
          prefetch={false}
        >
          Replay
        </ButtonLink>
      ) : null}
      <Download
        act={act}
        file={() => createRunJsonExport(record)}
        name={name}
      />
      <Download
        act={act}
        file={() => createRunsCsvExport([record])}
        label="Export CSV"
        name={name}
      />
    </>
  );
}

function useItems(act: Act): readonly Item[] {
  const records = useRecords();
  const legacy = usePersistence();
  const items: readonly Item[] = [
    ...records.scenarios.map(({ id, savedAt, scenario }): Item => ({
      id,
      savedAt,
      kind: "Scenario",
      version: 2,
      name: scenario.name,
      detail: describeScenario(scenario),
      href: `/simulate?saved=${id}`,
      remove: () => records.remove("scenarios", id),
      actions: (
        <>
          <ButtonLink
            aria-label={`Edit ${scenario.name}`}
            href={`/scenarios?saved=${id}`}
          >
            Edit
          </ButtonLink>
          <ButtonLink
            aria-label={`New experiment with ${scenario.name}`}
            href={`/experiments/new?saved=${id}`}
          >
            New experiment
          </ButtonLink>
          <Download
            act={act}
            file={() => scenarioFile(scenario)}
            name={scenario.name}
          />
        </>
      ),
    })),
    ...records.runs.map((record): Item => {
      const { id, savedAt, scenario, result } = record;
      return {
        id,
        savedAt,
        kind: "Run",
        version: 2,
        name: scenario.name,
        detail: `${result.stopReason === null ? "Unfinished" : STOP_REASONS[result.stopReason]}, mean lead time ${
          result.metrics.leadTime.mean === null
            ? MISSING
            : formatDuration(result.metrics.leadTime.mean)
        }`,
        href: `/runs/${id}`,
        remove: () => records.remove("runs", id),
        actions: (
          <>
            <ButtonLink
              aria-label={`Replay ${scenario.name}`}
              href={`/simulate?run=${id}`}
            >
              Replay
            </ButtonLink>
            <Download
              act={act}
              file={() => runFile(record)}
              name={scenario.name}
            />
          </>
        ),
      };
    }),
    ...records.experiments.map((record): Item => {
      const { id, savedAt, spec, report, source } = record;
      return {
        id,
        savedAt,
        kind: "Experiment",
        version: 2,
        name: spec.name,
        detail: `${plural(report.completedReplications, "replication")} of ${plural(spec.variants.length, "variant")}. ${SOURCE_NAMES[source]}`,
        href: `/experiments/view?id=${id}`,
        remove: () => records.remove("experiments", id),
        actions: (
          <>
            <Download
              act={act}
              file={() => experimentFile(record)}
              name={spec.name}
            />
            <Download
              act={act}
              file={() => experimentCsv(record)}
              label="Export CSV"
              name={spec.name}
            />
          </>
        ),
      };
    }),
    ...legacy.scenarios.map((record): Item => ({
      id: record.id,
      savedAt: record.updatedAt,
      kind: "Scenario",
      version: 1,
      name: record.config.name,
      detail: `${record.config.arrival.ratePerHour} customers per hour, seed ${record.config.seed}`,
      href: `/v1/simulate?scenario=${encodeURIComponent(record.id)}`,
      remove: () => legacy.deleteScenario(record.id),
      actions: <LegacyScenarioActions act={act} record={record} />,
    })),
    ...legacy.runs.map((record): Item => ({
      id: record.id,
      savedAt: record.savedAt,
      kind: "Run",
      version: 1,
      name: record.config.name,
      detail: `${plural(record.summary.metrics.completedCustomers, "customer")} finished, ${formatNumber(record.summary.metrics.throughputPerHour)} per hour, engine ${record.engineVersion}, ${sourceLabel(record)}`,
      href: `/runs/${encodeURIComponent(record.id)}`,
      remove: () => legacy.deleteRun(record.id),
      actions: <LegacyRunActions act={act} record={record} />,
    })),
  ];
  return [...items].sort((left, right) =>
    right.savedAt.localeCompare(left.savedAt),
  );
}

function Unreadable({ act }: { readonly act: Act }): ReactNode {
  const records = useRecords();
  const legacy = usePersistence();
  const entries = [
    ...records.unreadable.map((record) => ({
      key: `2:${record.store}:${record.key}`,
      kind: record.store.slice(0, -1),
      id: record.key,
      newer: record.reason === "NEWER_VERSION",
      message:
        record.reason === "NEWER_VERSION"
          ? "It was created by a newer QueueForge version."
          : "Its content does not match its digest or its format.",
      file: () => unreadableFile(record),
      remove: () => records.remove(record.store, record.key),
    })),
    ...legacy.quarantined.map((record) => ({
      key: `1:${record.store}:${String(record.key)}`,
      kind: record.store === "runs" ? "run" : "scenario",
      id: String(record.key),
      newer: record.reason === "UNSUPPORTED_VERSION",
      message: record.message,
      file: () => createQuarantinedJsonExport(record),
      remove: () => legacy.deleteQuarantined(record),
    })),
  ];
  if (entries.length === 0) {
    return null;
  }
  return (
    <Section title="Unreadable records">
      <p className={styles.count}>
        These records are damaged or come from a newer version. They are kept
        unchanged and do not affect the others.
      </p>
      <ul className={styles.list}>
        {entries.map(({ key, kind, id, newer, message, file, remove }) => (
          <li className={styles.item} key={key}>
            <div>
              <h3>Unreadable {kind}</h3>
              <p>
                {message} Record {id}
              </p>
              <State tone={newer ? "waiting" : "bad"}>
                {newer ? "Newer version" : "Damaged"}
              </State>
            </div>
            <Actions>
              <Button
                onClick={() =>
                  act("The raw record was exported.", () =>
                    downloadExport(file()),
                  )
                }
              >
                Export raw record
              </Button>
              <Button
                onClick={() => {
                  if (
                    window.confirm(
                      `Delete this unreadable ${kind}? Export it first if you may need it.`,
                    )
                  ) {
                    act("The unreadable record was deleted.", remove);
                  }
                }}
                variant="danger"
              >
                Delete unreadable {kind}
              </Button>
            </Actions>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function ImportFile({
  report,
}: {
  readonly report: (message: string, failed: boolean) => void;
}): ReactNode {
  const records = useRecords();
  const runner = useRunner();
  const router = useRouter();
  const read = async (file: File): Promise<void> => {
    const content = await readExportFile(file);
    if (content.kind === "queueforge-scenario") {
      await records.save("scenarios", { scenario: content.scenario });
      report(`"${content.scenario.name}" was imported.`, false);
    } else if (content.kind === "queueforge-run") {
      const { result } = await runInWorker(content.scenario);
      if (!confirmsRun(content, result)) {
        throw new Error(
          "Running its scenario again gives another result than the file contains.",
        );
      }
      await records.save("runs", { scenario: content.scenario, result });
      report(
        `"${content.scenario.name}" was run again, gave the same result and was imported.`,
        false,
      );
    } else if (content.result !== null) {
      const { id } = await records.save("experiments", {
        source: "IMPORTED",
        spec: content.spec,
        ...content.result,
      });
      router.push(`/experiments/view?id=${id}`);
    } else if (
      window.confirm(
        `"${content.spec.name}" has not been run yet. Run it in this browser now?`,
      )
    ) {
      void runner.start(content.spec).catch(() => undefined);
      router.push("/experiments");
    }
  };
  return (
    <label className={styles.importLabel}>
      Import file
      <input
        accept=".json,application/json"
        className={styles.file}
        disabled={records.status !== "ready"}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Choosing the same file again must also give an event.
          event.target.value = "";
          if (file !== undefined) {
            read(file).catch((error: unknown) =>
              report(`Not imported. ${errorMessage(error)}`, true),
            );
          }
        }}
        type="file"
      />
    </label>
  );
}

export function LibraryView(): ReactNode {
  const records = useRecords();
  const legacy = usePersistence();
  const [message, setMessage] = useState<{
    readonly text: string;
    readonly failed: boolean;
  } | null>(null);
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<Kind | "">("");
  const [version, setVersion] = useState("");
  const report = (text: string, failed: boolean): void =>
    setMessage({ text, failed });
  const act: Act = (done, action) => {
    void (async () => {
      try {
        await action();
        report(done, false);
      } catch (error) {
        report(errorMessage(error), true);
      }
    })();
  };
  const items = useItems(act);
  const words = search.trim().toLowerCase().split(/\s+/);
  const shown = items.filter(
    (item) =>
      (kind === "" || item.kind === kind) &&
      (version === "" || String(item.version) === version) &&
      words.every((word) =>
        `${item.name} ${item.detail}`.toLowerCase().includes(word),
      ),
  );
  const loading = records.status === "loading" || legacy.loading;
  const legacyFailed = !legacy.loading && legacy.availability !== "available";
  return (
    <Page
      actions={<ImportFile report={report} />}
      intro="Scenarios, runs and experiments saved in this browser."
      title="Library"
    >
      <div role="status">
        {message === null || message.failed ? null : (
          <Notice>
            <p>{message.text}</p>
          </Notice>
        )}
      </div>
      {message?.failed === true ? (
        <Notice tone="bad">
          <p>{message.text}</p>
        </Notice>
      ) : null}
      {records.error === null ? null : (
        <Notice tone="bad">
          <p>{records.error}</p>
          <Button onClick={() => void records.reload()}>Try again</Button>
        </Notice>
      )}
      {legacy.error === null ? null : (
        <Notice tone="bad">
          <p>Version 1 records: {legacy.error}</p>
          <Button onClick={() => void legacy.refresh()}>Try again</Button>
        </Notice>
      )}
      <Unreadable act={act} />
      <Section
        actions={
          legacy.runs.length === 0 ? undefined : (
            <Button
              onClick={() =>
                act("All version 1 runs were exported.", () =>
                  downloadExport(createRunsCsvExport(legacy.runs)),
                )
              }
            >
              Export version 1 runs as CSV
            </Button>
          )
        }
        title="Saved records"
      >
        <div className={styles.tools} role="search">
          <TextField
            label="Search"
            onChange={(event) => setSearch(event.target.value)}
            type="search"
            value={search}
          />
          <SelectField
            label="Kind"
            onChange={(event) => setKind(event.target.value as Kind | "")}
            value={kind}
          >
            <option value="">All kinds</option>
            <option value="Scenario">Scenarios</option>
            <option value="Run">Runs</option>
            <option value="Experiment">Experiments</option>
          </SelectField>
          <SelectField
            label="Version"
            onChange={(event) => setVersion(event.target.value)}
            value={version}
          >
            <option value="">All versions</option>
            <option value="2">Version 2</option>
            <option value="1">Version 1</option>
          </SelectField>
        </div>
        {loading ? <p>Reading saved records.</p> : null}
        {legacyFailed ? <p>Version 1 records could not be read.</p> : null}
        {records.status === "unavailable" ? (
          <p>Version 2 records could not be read.</p>
        ) : null}
        {items.length === 0 ? (
          loading || legacyFailed || records.status !== "ready" ? null : (
            <Empty>
              <p>
                Nothing is saved in this browser yet. Save a run in the studio
                or a scenario in the builder, or import a file.
              </p>
              <ButtonLink href="/simulate">Open studio</ButtonLink>
            </Empty>
          )
        ) : (
          <>
            <p aria-live="polite" className={styles.count}>
              {shown.length === items.length
                ? plural(items.length, "record")
                : `${shown.length} of ${plural(items.length, "record")}`}
            </p>
            {shown.length === 0 ? (
              <p>No record matches. Change the search or the filters.</p>
            ) : null}
            <ul className={styles.list}>
              {shown.map((item) => (
                <li className={styles.item} key={`${item.kind}:${item.id}`}>
                  <div>
                    <h3>
                      <Link href={item.href} prefetch={false}>
                        {item.name}
                      </Link>
                      {item.version === 1 ? (
                        <span className={styles.legacy}>Version 1</span>
                      ) : null}
                    </h3>
                    <p>
                      {item.kind}, {formatDate(item.savedAt)}. {item.detail}
                    </p>
                  </div>
                  <Actions>
                    {item.actions}
                    <Button
                      aria-label={`Delete ${item.kind.toLowerCase()} ${item.name}`}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Delete the ${item.kind.toLowerCase()} "${item.name}"?`,
                          )
                        ) {
                          act(`"${item.name}" was deleted.`, item.remove);
                        }
                      }}
                      variant="danger"
                    >
                      Delete
                    </Button>
                  </Actions>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className={styles.storage}>
          The records exist only in this browser profile. Clearing site data
          deletes them, so export what you want to keep.
        </p>
      </Section>
    </Page>
  );
}
