import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { DEFAULT_SCENARIO } from "@queueforge/sim-core";
import { IDBFactory } from "fake-indexeddb";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RunnerProvider } from "../src/features/experiments/runner-provider";
import { LibraryView } from "../src/features/library/library-view";
import { RunDetail } from "../src/features/library/run-detail";
import { createQuarantinedJsonExport } from "../src/features/persistence/exports";
import { IndexedDbQueueForgeRepository } from "../src/features/persistence/indexeddb-repository";
import {
  PersistenceProvider,
  usePersistence,
  type PersistenceContextValue,
} from "../src/features/persistence/persistence-provider";
import { RecordsProvider } from "../src/features/records/records-provider";
import { RepositoryError } from "../src/features/persistence/repository";
import fixture from "./fixtures/v1-records.json";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

let indexedDb: IDBFactory;
let repository: IndexedDbQueueForgeRepository;

async function writeRaw(
  store: "scenarios" | "runs",
  ...values: readonly unknown[]
): Promise<void> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDb.open("queueforge", 1);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(store, "readwrite");
    for (const value of values) {
      transaction.objectStore(store).put(value);
    }
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
  database.close();
}

const [goodScenario, otherScenario] = fixture.scenarios;
const [goodRun, otherRun] = fixture.runs;

function mount(children: ReactNode): void {
  render(
    <PersistenceProvider repository={repository}>
      <RecordsProvider>
        <RunnerProvider>{children}</RunnerProvider>
      </RecordsProvider>
    </PersistenceProvider>,
  );
}

beforeEach(async () => {
  indexedDb = new IDBFactory();
  repository = new IndexedDbQueueForgeRepository({ indexedDb });
  await repository.loadLibrary();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("library with unreadable records", () => {
  beforeEach(async () => {
    await writeRaw("scenarios", goodScenario, {
      ...otherScenario,
      id: "damaged",
      configDigest: "qf-0000000000000000",
    });
    await writeRaw("runs", goodRun, {
      ...otherRun,
      id: "future",
      resultKey: "qf-future",
      recordVersion: 2,
    });
  });

  it("shows valid records and quarantines the others with a reason", async () => {
    const library = await repository.loadLibrary();
    expect(library.scenarios.map(({ id }) => id)).toEqual([goodScenario?.id]);
    expect(library.runs.map(({ id }) => id)).toEqual([goodRun?.id]);
    expect(
      library.quarantined.map(({ store, key, reason }) => [store, key, reason]),
    ).toEqual([
      ["scenarios", "damaged", "CORRUPT_RECORD"],
      ["runs", "future", "UNSUPPORTED_VERSION"],
    ]);
  });

  it("exports the stored value unchanged", async () => {
    const [damaged] = (await repository.loadLibrary()).quarantined;
    if (damaged === undefined) {
      throw new Error("Expected a quarantined record.");
    }
    const file = createQuarantinedJsonExport(damaged);
    expect(JSON.parse(file.content).raw).toEqual({
      ...otherScenario,
      id: "damaged",
      configDigest: "qf-0000000000000000",
    });
  });

  it("deletes only the chosen unreadable record from the page", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    mount(<LibraryView />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Delete unreadable scenario" }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("heading", { name: "Unreadable scenario" }),
      ).toBeNull(),
    );
    const library = await repository.loadLibrary();
    expect(library.scenarios).toHaveLength(1);
    expect(library.runs).toHaveLength(1);
    expect(library.quarantined.map(({ key }) => key)).toEqual(["future"]);
  });

  it("explains an unreadable run instead of calling it deleted", async () => {
    mount(<RunDetail runRecordId="future" />);
    expect(
      await screen.findByRole("heading", { name: "Saved run cannot be read" }),
    ).toBeTruthy();
    expect(
      screen.getAllByText(/created by a newer QueueForge version/).length,
    ).toBeGreaterThan(0);
  });
});

describe("saved run deletion", () => {
  beforeEach(() => writeRaw("runs", goodRun, otherRun));

  it("needs confirmation and removes exactly one run", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    mount(<LibraryView />);
    const buttons = await screen.findAllByRole("button", {
      name: /^Delete run/,
    });
    expect(buttons).toHaveLength(2);

    fireEvent.click(buttons[0] as HTMLElement);
    expect(await repository.listRuns()).toHaveLength(2);

    confirm.mockReturnValue(true);
    fireEvent.click(buttons[0] as HTMLElement);
    await waitFor(() =>
      expect(
        screen.getAllByRole("button", { name: /^Delete run/ }),
      ).toHaveLength(1),
    );
    expect(await repository.listRuns()).toHaveLength(1);
  });

  it("confirms deletion on the run page", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    mount(<RunDetail runRecordId={goodRun?.id ?? ""} />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete run" }));
    expect(
      await screen.findByRole("heading", { name: "Saved run deleted" }),
    ).toBeTruthy();
    expect((await repository.listRuns()).map(({ id }) => id)).toEqual([
      otherRun?.id,
    ]);
  });
});

describe("failed refresh", () => {
  it("does not announce plain success after a save", async () => {
    let context: PersistenceContextValue | undefined;
    function Probe(): ReactNode {
      context = usePersistence();
      return null;
    }
    mount(<Probe />);
    await waitFor(() => expect(context?.availability).toBe("available"));
    vi.spyOn(repository, "loadLibrary").mockRejectedValue(
      new RepositoryError("TRANSACTION_FAILED", "read failed"),
    );
    await act(async () => {
      await context?.saveScenario(DEFAULT_SCENARIO);
    });
    expect(context?.error).toMatch(/saved.*could not be refreshed/);
    expect(context?.announcement).toBe(context?.error);
  });

  it("does not present an unreadable library as an empty one", async () => {
    vi.spyOn(repository, "loadLibrary").mockRejectedValue(
      new RepositoryError("TRANSACTION_FAILED", "read failed"),
    );
    mount(<LibraryView />);
    expect(
      await screen.findByText("Version 1 records could not be read."),
    ).toBeTruthy();
    expect(screen.queryByText(/Nothing is saved/)).toBeNull();
  });
});
