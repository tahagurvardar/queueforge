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
import SimulationPage from "../src/app/simulate/page";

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

describe("web routes and workspace", () => {
  beforeEach(() => {
    vi.stubGlobal("Worker", RuntimeWorker);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    RuntimeWorker.latest = null;
  });

  it("renders the landing route and Phase 2A boundary", () => {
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
    render(<SimulationPage />);

    expect(screen.getByText("Steady Lunch")).toBeTruthy();
    expect(screen.getByText(/queueforge-phase-2a-steady-lunch/)).toBeTruthy();
    const initialise = screen.getByRole("button", {
      name: "Initialise preset",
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
    render(<SimulationPage />);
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
            name: "Initialise preset",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false);
    });
    expect(failedWorker?.terminated).toBe(true);
  });
});
