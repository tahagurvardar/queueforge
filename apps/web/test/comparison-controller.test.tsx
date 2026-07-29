import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type ReactNode } from "react";
import { describe, expect, it } from "vitest";

import { createComparisonWorkerRuntime } from "../src/features/comparison/runtime";
import {
  useComparisonWorker,
  type ComparisonWorkerFactory,
  type ComparisonWorkerPort,
} from "../src/features/comparison/use-comparison-worker";
import type {
  ComparisonWorkerCommand,
  ComparisonWorkerResponse,
} from "../src/features/comparison/protocol";
import { scenarioFixture } from "./phase-three-fixtures";

class RuntimeComparisonWorker implements ComparisonWorkerPort {
  public onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  public onerror: ((event: ErrorEvent) => void) | null = null;
  private readonly queued: ComparisonWorkerResponse[] = [];
  private readonly runtime = createComparisonWorkerRuntime((response) => {
    if (this.onmessage === null) {
      this.queued.push(response);
    } else {
      this.onmessage({ data: response } as MessageEvent<unknown>);
    }
  });

  public constructor() {
    queueMicrotask(() => {
      for (const response of this.queued.splice(0)) {
        this.onmessage?.({ data: response } as MessageEvent<unknown>);
      }
    });
  }

  public postMessage(message: ComparisonWorkerCommand): void {
    this.runtime.handleMessage(message);
  }

  public terminate(): void {
    this.runtime.dispose();
  }
}

class InvalidComparisonWorker implements ComparisonWorkerPort {
  public onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  public onerror: ((event: ErrorEvent) => void) | null = null;

  public postMessage(): void {
    queueMicrotask(() =>
      this.onmessage?.({
        data: { type: "COMPARISON_COMPLETED", workloadDigest: "wrong" },
      } as MessageEvent<unknown>),
    );
  }

  public terminate(): void {}
}

class WrongConfigComparisonWorker implements ComparisonWorkerPort {
  public onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  public onerror: ((event: ErrorEvent) => void) | null = null;
  private readonly runtime = createComparisonWorkerRuntime((response) => {
    const data =
      response.type === "COMPARISON_COMPLETED"
        ? { ...response, configDigest: "qf-0000000000000000" }
        : response;
    queueMicrotask(() => this.onmessage?.({ data } as MessageEvent<unknown>));
  });

  public postMessage(message: ComparisonWorkerCommand): void {
    this.runtime.handleMessage(message);
  }

  public terminate(): void {
    this.runtime.dispose();
  }
}

function Harness({
  factory,
}: {
  readonly factory: ComparisonWorkerFactory;
}): ReactNode {
  const controller = useComparisonWorker(factory);
  return (
    <div>
      <span>{controller.connection}</span>
      <span>{controller.running ? "running" : "idle"}</span>
      <span>{controller.result?.workloadDigest ?? "no-result"}</span>
      <span>{controller.error ?? "no-error"}</span>
      <button onClick={() => controller.runComparison(scenarioFixture())}>
        Compare
      </button>
      <button onClick={controller.cancel}>Cancel</button>
    </div>
  );
}

describe("comparison Worker controller", () => {
  it("accepts a correlated runtime result", async () => {
    render(<Harness factory={() => new RuntimeComparisonWorker()} />);
    await waitFor(() => expect(screen.getByText("ready")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    await waitFor(() =>
      expect(screen.getByText(/^qf-[0-9a-f]{16}$/)).toBeTruthy(),
    );
    expect(screen.getByText("idle")).toBeTruthy();
  });

  it("rejects an invalid or workload-mismatched response safely", async () => {
    render(<Harness factory={() => new InvalidComparisonWorker()} />);
    await waitFor(() => expect(screen.getByText("ready")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    await waitFor(() =>
      expect(screen.getByText(/invalid or mismatched result/i)).toBeTruthy(),
    );
    expect(screen.getByText("no-result")).toBeTruthy();
  });

  it("rejects a correlated response for a different scenario digest", async () => {
    render(<Harness factory={() => new WrongConfigComparisonWorker()} />);
    await waitFor(() => expect(screen.getByText("ready")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    await waitFor(() =>
      expect(screen.getByText(/invalid or mismatched result/i)).toBeTruthy(),
    );
    expect(screen.getByText("no-result")).toBeTruthy();
  });
});
