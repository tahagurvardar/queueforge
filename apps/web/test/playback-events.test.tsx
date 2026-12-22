import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ComparisonWorkspace } from "../src/features/comparison/comparison-workspace";
import { createComparisonWorkerRuntime } from "../src/features/comparison/runtime";
import { MemoryQueueForgeRepository } from "../src/features/persistence/memory-repository";
import { PersistenceProvider } from "../src/features/persistence/persistence-provider";
import type { PlaybackSpeed } from "../src/features/simulation/playback";
import {
  SIMULATION_PRESETS,
  getPreset,
} from "../src/features/simulation/presets";
import { createSimulationWorkerRuntime } from "../src/features/simulation/runtime";
import {
  useSimulationWorker,
  type WorkerPort,
} from "../src/features/simulation/use-simulation-worker";

/** The real runtime behind a message queue that the test drains by hand. */
function harness() {
  const messages: unknown[] = [];
  const runtime = createSimulationWorkerRuntime((response) =>
    messages.push(structuredClone(response)),
  );
  const port: WorkerPort = {
    onmessage: null,
    onerror: null,
    postMessage: (command) => runtime.handleMessage(command),
    terminate: () => undefined,
  };
  const { result } = renderHook(() => useSimulationWorker(() => port));
  const flush = (): void =>
    act(() => {
      while (messages.length > 0) {
        port.onmessage?.({ data: messages.shift() } as MessageEvent<unknown>);
      }
    });
  const tick = (ms: number): void =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  flush();
  return { result, flush, tick, messages };
}

describe("playback event delivery", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps the events of a batch that was in flight when paused", () => {
    const { result, flush, tick, messages } = harness();
    act(() => result.current.initialise(getPreset("steady-lunch").config));
    flush();
    act(() => result.current.start());
    flush();
    tick(400);
    flush();
    tick(400);
    expect(messages).toHaveLength(1);
    act(() => result.current.pause());
    flush();

    expect(result.current.snapshot?.status).toBe("PAUSED");
    const sequences = result.current.recentEvents.map(
      ({ sequence }) => sequence,
    );
    const first = sequences[0] ?? 0;
    expect(sequences).toEqual(sequences.map((_, index) => first + index));
    expect(sequences.at(-1)).toBe(result.current.snapshot?.latestEventSequence);
  });

  it("does not report an error when the run ends before a pause arrives", () => {
    const { result, flush, tick, messages } = harness();
    act(() => {
      result.current.setSpeed("fast");
      result.current.initialise(getPreset("steady-lunch").config);
    });
    flush();
    act(() => result.current.start());
    flush();
    for (let batch = 0; batch < 50; batch += 1) {
      tick(20);
      const response = messages[0] as { snapshot?: { status: string } };
      if (response.snapshot?.status === "COMPLETED") {
        act(() => result.current.pause());
        break;
      }
      flush();
    }
    flush();
    expect(result.current.snapshot?.status).toBe("COMPLETED");
    expect(result.current.error).toBeNull();
  });

  it.each(
    SIMULATION_PRESETS.flatMap((preset) =>
      (["brisk", "fast"] as PlaybackSpeed[]).map(
        (speed) => [preset.id, speed, preset.config] as const,
      ),
    ),
  )("live peaks equal the summary for %s at %s speed", (_, speed, config) => {
    const { result, flush, tick } = harness();
    act(() => {
      result.current.setSpeed(speed);
      result.current.initialise(config);
    });
    flush();
    act(() => result.current.start());
    flush();
    for (
      let batch = 0;
      batch < 500 && result.current.summary === null;
      batch += 1
    ) {
      tick(100);
      flush();
    }
    const queue = result.current.summary?.metrics.queue;
    expect(result.current.queueHistory.peaks).toEqual([
      queue?.ordering.maximumLength,
      queue?.kitchen.maximumLength,
      queue?.pickup.maximumLength,
    ]);
  });
});

describe("comparison draft notice", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("appears only when the selected configuration really differs", async () => {
    vi.stubGlobal(
      "Worker",
      class {
        public onmessage: ((event: { data: unknown }) => void) | null = null;
        private readonly runtime = createComparisonWorkerRuntime((response) =>
          queueMicrotask(() => this.onmessage?.({ data: response })),
        );
        public postMessage(command: unknown): void {
          this.runtime.handleMessage(command);
        }
        public terminate(): void {
          this.onmessage = null;
        }
      },
    );
    render(
      <PersistenceProvider repository={new MemoryQueueForgeRepository()}>
        <ComparisonWorkspace initialScenarioId={null} />
      </PersistenceProvider>,
    );
    const compare = await screen.findByRole("button", {
      name: "Compare selected preset",
    });
    await waitFor(() =>
      expect((compare as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.click(compare);
    await screen.findByRole("heading", { name: "FIFO and SEPT-with-ageing" });
    expect(screen.queryByText(/differs from the last compared/)).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: /Lunch Rush/ }));
    expect(screen.getByText(/differs from the last compared/)).toBeTruthy();
  });
});
