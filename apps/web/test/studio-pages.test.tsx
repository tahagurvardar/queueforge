import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  runReplication,
  summariseExperiment as summarise,
  type ExperimentSpec,
} from "@queueforge/sim-core";
import { IDBFactory } from "fake-indexeddb";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import HomePage from "../src/app/page";
import { ReportView } from "../src/features/experiments/report-view";
import { RunnerProvider } from "../src/features/experiments/runner-provider";
import { ExperimentLab } from "../src/features/experiments/lab";
import { NewExperiment } from "../src/features/experiments/design-form";
import { LibraryView } from "../src/features/library/library-view";
import { MemoryQueueForgeRepository } from "../src/features/persistence/memory-repository";
import { PersistenceProvider } from "../src/features/persistence/persistence-provider";
import {
  experimentFile,
  runFile,
  scenarioFile,
} from "../src/features/records/files";
import { sealRecord } from "../src/features/records/records";
import { RecordsProvider } from "../src/features/records/records-provider";
import { ScenarioBuilder } from "../src/features/scenarios/builder";
import { ServiceProvider } from "../src/features/service/service-provider";
import { runScenario } from "../src/features/studio/run";
import { Studio } from "../src/features/studio/studio";
import { experiment, support } from "./studio-fixtures";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

/** The engine itself, without the worker around it. */
const gate = vi.hoisted(() => ({ stopAfter: Number.POSITIVE_INFINITY }));
vi.mock("../src/features/studio/engine-client", async () => {
  const { runScenario } = await import("../src/features/studio/run");
  class CancelledError extends Error {}
  return {
    CancelledError,
    runInWorker: async (scenario: Parameters<typeof runScenario>[0]) =>
      runScenario(scenario),
    runExperimentInWorker: async (
      spec: ExperimentSpec,
      onResult: (result: ReturnType<typeof runReplication>) => void,
      signal: AbortSignal,
    ) => {
      for (let index = 0; index < spec.replications; index += 1) {
        if (index === gate.stopAfter) {
          await new Promise((_, reject) =>
            signal.addEventListener("abort", () =>
              reject(new CancelledError()),
            ),
          );
        }
        onResult(runReplication(spec, index));
      }
    },
  };
});

function mount(children: ReactNode): void {
  render(
    <PersistenceProvider repository={new MemoryQueueForgeRepository()}>
      <RecordsProvider>
        <ServiceProvider>
          <RunnerProvider>{children}</RunnerProvider>
        </ServiceProvider>
      </RecordsProvider>
    </PersistenceProvider>,
  );
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  gate.stopAfter = Number.POSITIVE_INFINITY;
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      public observe(): void {}
      public disconnect(): void {}
    },
  );
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  vi.unstubAllGlobals();
  push.mockReset();
});

describe("landing page", () => {
  it("shows a real run, stays still when asked to, and says what it is not", async () => {
    const { container } = render(<HomePage />);
    expect(
      screen.getByRole("heading", { level: 1, name: /See where the queue/ }),
    ).toBeTruthy();
    const play = screen.getByRole<HTMLButtonElement>("button", {
      name: "Play",
    });
    // Every state of the page counts, also one that is replaced at once.
    const working = new Set<string | null>();
    const observer = new MutationObserver(() => {
      if (!play.disabled) {
        working.add(screen.getByTestId("working-picking").textContent);
      }
    });
    observer.observe(container, {
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    });
    await waitFor(() => expect(working.size).toBeGreaterThan(0));
    await waitFor(() => expect(working).toContain("7"));
    observer.disconnect();
    expect([...working]).toEqual(["7"]);
    expect(screen.getByText(/All demand is synthetic/)).toBeTruthy();
  });
});

describe("studio", () => {
  it("opens where most is waiting and steps through single events", async () => {
    mount(<Studio runId={null} savedId={null} template="warehouse" />);
    await waitFor(() =>
      expect(screen.getByTestId("waiting-picking").textContent).toBe("18"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Go to start" }));
    expect(screen.getByTestId("arrived").textContent).toBe("0");
    fireEvent.click(screen.getByRole("button", { name: "Next event" }));
    expect(screen.getByTestId("arrived").textContent).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: "Go to end" }));
    expect(screen.getByTestId("completed").textContent).toBe("579");
    expect(screen.getByTestId("working-picking").textContent).toBe("0");
  });

  it("says that a shown run belongs to older settings", async () => {
    mount(<Studio runId={null} savedId={null} template="warehouse" />);
    const servers = await screen.findByLabelText("Servers at Picking");
    await screen.findByRole("button", { name: "Save run" });
    fireEvent.change(servers, { target: { value: "0" } });
    expect(screen.getByText(/still shows the previous settings/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Run simulation" }));
    expect(servers.getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(servers, { target: { value: "9" } });
    fireEvent.click(screen.getByRole("button", { name: "Run simulation" }));
    await waitFor(() =>
      expect(screen.queryByText(/still shows the previous/)).toBeNull(),
    );
    expect(screen.getByText("of 9 working")).toBeTruthy();
  });
});

describe("scenario builder", () => {
  it("moves the focus to a list of problems and saves once they are solved", async () => {
    mount(<ScenarioBuilder savedId={null} template="restaurant" />);
    const save = screen.getByRole("button", { name: "Save" });
    await waitFor(() =>
      expect((save as HTMLButtonElement).disabled).toBe(false),
    );
    const name = screen.getByLabelText("Scenario name");
    fireEvent.change(name, { target: { value: "" } });
    fireEvent.click(save);
    const summary = await screen.findByRole("alert");
    expect(document.activeElement).toBe(summary);
    fireEvent.click(within(summary).getByRole("link", { name: /^Name/ }));
    expect(document.activeElement).toBe(name);

    fireEvent.change(name, { target: { value: "My counter" } });
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(save);
    expect(
      await screen.findByText(/"My counter" is saved in this browser/),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeTruthy();
  });

  it("adds, moves and removes stages and types", async () => {
    mount(<ScenarioBuilder savedId={null} template="restaurant" />);
    fireEvent.click(screen.getByRole("button", { name: "Add stage" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Move Stage 4 earlier" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Add type" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Remove stage Ordering" }),
    );
    expect(
      screen
        .getAllByRole("heading", { level: 3 })
        .map(({ textContent }) => textContent),
    ).toEqual(["1. Kitchen", "2. Stage 4", "3. Pickup"]);
    expect(
      screen.getByLabelText("Stage 4, New type: how long it takes"),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Remove type New type" }),
    );
    expect(screen.queryByLabelText(/New type:/)).toBeNull();
  });
});

describe("experiments", () => {
  it("does not start with invalid fields", async () => {
    mount(<NewExperiment savedId={null} template="customer-service" />);
    fireEvent.change(screen.getByLabelText("Replications"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Run experiment" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Correct 1 field",
    );
    expect(push).not.toHaveBeenCalled();
  });

  it("keeps a cancelled experiment visible, marked and unsaved", async () => {
    gate.stopAfter = 7;
    mount(
      <>
        <NewExperiment savedId={null} template="customer-service" />
        <ExperimentLab />
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Run experiment" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(await screen.findByText("Cancelled")).toBeTruthy();
    expect(
      screen.getByText(/cancelled after 7 of 40 replications/),
    ).toBeTruthy();
    expect(screen.getByText(/This result is not saved/)).toBeTruthy();
    // Once the saved ones are read, the cancelled one is not among them.
    expect(await screen.findByText(/No experiment has finished/)).toBeTruthy();
  });

  it("calls equal variants unclear instead of naming a winner", () => {
    const { spec } = experiment();
    const [baseline] = spec.variants;
    const equal: ExperimentSpec = {
      ...spec,
      variants: spec.variants.map((variant) => ({
        ...variant,
        scenario: (baseline as typeof variant).scenario,
      })),
    };
    render(<ReportView data={experimentOf(equal)} source="This browser" />);
    const findings = screen.getByRole("region", { name: "What the runs show" });
    expect(within(findings).getByText("No clear difference")).toBeTruthy();
    expect(findings.textContent).toContain("was the same as with");
    expect(screen.queryByText("Better")).toBeNull();
  });
});

function experimentOf(spec: ExperimentSpec) {
  const replications = Array.from({ length: spec.replications }, (_, index) =>
    runReplication(spec, index),
  );
  return {
    spec,
    replications,
    report: summarise(spec, replications),
  };
}

describe("library", () => {
  const choose = (content: string): void => {
    fireEvent.change(screen.getByLabelText("Import file"), {
      target: { files: [new File([content], "file.json")] },
    });
  };
  const ready = (): Promise<void> =>
    waitFor(() =>
      expect(
        (screen.getByLabelText("Import file") as HTMLInputElement).disabled,
      ).toBe(false),
    );

  it("imports, finds and deletes records", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    mount(<LibraryView />);
    await ready();
    choose(scenarioFile(support).content);
    expect(await screen.findByText(/was imported/)).toBeTruthy();
    choose(experimentFile(experiment({ name: "Autumn test" })).content);
    await waitFor(() => expect(push).toHaveBeenCalledOnce());
    expect(await screen.findByText("2 records")).toBeTruthy();
    expect(screen.getByText(/Imported file, not verified/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Search"), {
      target: { value: "autumn" },
    });
    expect(screen.getByText("1 of 2 records")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Delete experiment Autumn test" }),
    );
    expect(await screen.findByText(/No record matches/)).toBeTruthy();
  });

  it("imports a run only if running it again gives the same result", async () => {
    mount(<LibraryView />);
    await ready();
    const scenario = {
      ...support,
      arrival: { ...support.arrival, maxEntities: 20 },
    };
    const { result } = runScenario(scenario);
    const { content } = runFile(
      sealRecord<"runs">({ id: "r2-test", savedAt: "", scenario, result }),
    );
    choose(content.replace(/"completed":\d+/, '"completed":3'));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "gives another result",
    );
    expect(screen.getByText(/Nothing is saved in this browser/)).toBeTruthy();
    choose(content);
    expect(await screen.findByText(/gave the same result/)).toBeTruthy();
    expect(screen.getByText("1 record")).toBeTruthy();
  });

  it("explains a file that it refuses and stores nothing", async () => {
    mount(<LibraryView />);
    await ready();
    choose("not json");
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Not imported. The file is not valid JSON.",
    );
    expect(screen.getByText(/Nothing is saved in this browser/)).toBeTruthy();
  });
});
