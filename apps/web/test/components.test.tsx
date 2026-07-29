import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { createSimulationWorkerRuntime } from "../src/features/simulation/runtime";
import type {
  SimulationWorkerCommand,
  SimulationWorkerResponse,
} from "../src/features/simulation/protocol";
import type { WorkerPort } from "../src/features/simulation/use-simulation-worker";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import HomePage from "../src/app/page";
import { MemoryQueueForgeRepository } from "../src/features/persistence/memory-repository";
import { PersistenceProvider } from "../src/features/persistence/persistence-provider";
import { SimulationWorkspace } from "../src/features/simulation/simulation-workspace";

class RuntimeWorker implements WorkerPort {
  public static latest: RuntimeWorker | null = null;
  public onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  public onerror: ((event: ErrorEvent) => void) | null = null;
  public terminated = false;
  private readonly queued: SimulationWorkerResponse[] = [];
  private readonly runtime = createSimulationWorkerRuntime((response) => {
    if (this.onmessage === null) {
      this.queued.push(response);
    } else {
      this.onmessage({ data: response } as MessageEvent<unknown>);
    }
  });

  public constructor() {
    RuntimeWorker.latest = this;
    queueMicrotask(() => {
      for (const response of this.queued.splice(0)) {
        this.onmessage?.({ data: response } as MessageEvent<unknown>);
      }
    });
  }

  public postMessage(message: SimulationWorkerCommand): void {
    this.runtime.handleMessage(message);
  }

  public terminate(): void {
    this.terminated = true;
    this.runtime.dispose();
  }

  public crash(): void {
    this.onerror?.(new ErrorEvent("error"));
  }
}

function renderSimulation(): void {
  render(
    <PersistenceProvider repository={new MemoryQueueForgeRepository()}>
      <SimulationWorkspace replayId={null} scenarioId={null} />
    </PersistenceProvider>,
  );
}

describe("web routes and workspace", () => {
  beforeEach(() => {
    vi.stubGlobal("Worker", RuntimeWorker);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    RuntimeWorker.latest = null;
  });

  it("renders the landing route and synthetic-data boundary", () => {
    render(<HomePage />);

    expect(
      screen.getByRole("heading", { level: 1, name: "QueueForge" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Open simulation workspace" }),
    ).toMatchObject({ href: expect.stringContaining("/simulate") });
    expect(screen.getByText(/All data is synthetic/i)).toBeTruthy();
  });

  it("renders preset metadata and lifecycle-aware controls", async () => {
    renderSimulation();

    expect(screen.getByText("Steady Lunch")).toBeTruthy();
    expect(screen.getByText(/queueforge-phase-2a-steady-lunch/)).toBeTruthy();
    const initialise = screen.getByRole("button", {
      name: "Initialise selected preset",
    });
    await waitFor(() => {
      expect((initialise as HTMLButtonElement).disabled).toBe(false);
    });

    fireEvent.click(initialise);
    await waitFor(() => {
      expect(
        (screen.getByRole("button", { name: "Start" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false);
    });
    expect(screen.getByTestId("ordering-queue").textContent).toBe("0");
    expect(screen.getByTestId("workload-digest").textContent).toMatch(
      /^qf-[0-9a-f]{16}$/,
    );

    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    await waitFor(() => {
      expect(
        (screen.getByRole("button", { name: "Pause" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false);
      expect(
        (
          screen.getByRole("button", {
            name: "Step one event",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(true);
    });
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await waitFor(() => {
      expect(
        (
          screen.getByRole("button", {
            name: "Step one event",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false);
      expect(
        (screen.getByRole("button", { name: "Resume" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false);
    });
  });

  it("shows a safe worker crash message and supports recreation", async () => {
    renderSimulation();
    await waitFor(() => {
      expect(RuntimeWorker.latest).not.toBeNull();
    });
    const failedWorker = RuntimeWorker.latest;
    act(() => {
      RuntimeWorker.latest?.crash();
    });

    expect(screen.getByRole("alert").textContent).toContain(
      "The simulation worker stopped unexpectedly",
    );
    fireEvent.click(screen.getByRole("button", { name: "Recreate worker" }));
    await waitFor(() => {
      expect(RuntimeWorker.latest).not.toBe(failedWorker);
      expect(
        (
          screen.getByRole("button", {
            name: "Initialise selected preset",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false);
    });
    expect(failedWorker?.terminated).toBe(true);
  });

  it("validates custom drafts and keeps active configuration isolated from edits", async () => {
    renderSimulation();
    const customSource = screen.getByRole("button", {
      name: "Use custom scenario",
    });
    fireEvent.click(customSource);

    expect(screen.getByRole("group", { name: "Identity" })).toBeTruthy();
    expect(
      screen.queryByLabelText("Maximum wait before ageing protection"),
    ).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /SEPT with ageing/i }));
    expect(
      screen.getByLabelText(/Maximum wait before ageing protection/i),
    ).toBeTruthy();
    fireEvent.click(screen.getByText("Advanced service assumptions"));
    expect(screen.getByLabelText(/Pickup minimum/i)).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Simple share/i), {
      target: { value: "30" },
    });
    const initialise = screen.getByRole("button", {
      name: "Initialise custom scenario",
    });
    await waitFor(() => {
      expect((initialise as HTMLButtonElement).disabled).toBe(false);
    });
    fireEvent.click(initialise);
    expect(screen.getByRole("alert").textContent).toContain(
      "must total exactly 100%",
    );
    expect(screen.getByTestId("workload-digest").textContent).toBe("—");

    fireEvent.change(screen.getByLabelText(/Simple share/i), {
      target: { value: "40" },
    });
    fireEvent.change(screen.getByLabelText("Scenario name"), {
      target: { value: "Component custom run" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Initialise custom scenario" }),
    );
    await waitFor(() => {
      expect(screen.getByTestId("active-scenario-name").textContent).toBe(
        "Component custom run",
      );
    });
    expect(screen.getByTestId("active-source").textContent).toBe("Custom");

    fireEvent.change(screen.getByLabelText("Scenario name"), {
      target: { value: "Edited draft only" },
    });
    expect(screen.getByTestId("active-scenario-name").textContent).toBe(
      "Component custom run",
    );
    expect(
      screen.getByText(/differs from the active Worker run/i),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Use preset" }));
    expect(screen.getByTestId("active-source").textContent).toBe("Custom");
    expect(
      screen.getByRole("button", { name: "Reinitialise selected preset" }),
    ).toBeTruthy();
  });
});
