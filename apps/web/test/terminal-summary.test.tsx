import { render, screen } from "@testing-library/react";
import {
  DEFAULT_SCENARIO,
  createSimulation,
  generateWorkload,
  validateScenario,
} from "@queueforge/sim-core";
import { describe, expect, it } from "vitest";

import { TerminalSummary } from "../src/features/simulation/metrics/terminal-summary";

describe("terminal summary", () => {
  it("renders authoritative completed metrics, distributions, heuristic wording, and digests", () => {
    const simulation = createSimulation(
      DEFAULT_SCENARIO,
      generateWorkload(DEFAULT_SCENARIO),
    );
    const summary = simulation.runToCompletion();
    render(<TerminalSummary summary={summary} />);

    expect(
      screen.getByRole("heading", { name: "Completion summary" }),
    ).toBeTruthy();
    expect(screen.getAllByText(/mean .* max .* p95/i).length).toBeGreaterThan(
      4,
    );
    expect(
      screen.getByText(/not a real-world operational diagnosis/i),
    ).toBeTruthy();
    expect(screen.getByTestId("summary-workload-digest").textContent).toBe(
      summary.workloadDigest,
    );
    expect(screen.getByTestId("operational-digest").textContent).toBe(
      summary.operationalEventDigest,
    );
    expect(screen.getByTestId("final-state-digest").textContent).toBe(
      summary.finalStateDigest,
    );
  });

  it("labels a manually stopped run as authoritative partial output", () => {
    const simulation = createSimulation(
      DEFAULT_SCENARIO,
      generateWorkload(DEFAULT_SCENARIO),
    );
    simulation.start();
    simulation.advance(2);
    simulation.stop();
    render(<TerminalSummary summary={simulation.getSummary()} />);

    expect(
      screen.getByRole("heading", { name: "Partial run summary" }),
    ).toBeTruthy();
    expect(screen.getByText("manual stop")).toBeTruthy();
    expect(screen.getByText("Partial")).toBeTruthy();
  });

  it("renders a simulated-time-bound run as finite authoritative partial output", () => {
    const bounded = validateScenario(
      {
        ...structuredClone(DEFAULT_SCENARIO),
        name: "Time-bound summary",
        seed: "terminal-time-limit",
        arrival: {
          ratePerHour: 600,
          horizonMs: 60_000,
          maxCustomers: 5,
        },
        safety: {
          ...DEFAULT_SCENARIO.safety,
          maxSimulatedTimeMs: 60_000,
        },
      },
      "public",
    );
    const summary = createSimulation(
      bounded,
      generateWorkload(bounded),
    ).runToCompletion();
    const { container } = render(<TerminalSummary summary={summary} />);

    expect(summary.isComplete).toBe(false);
    expect(summary.terminationReason).toBe("TIME_LIMIT");
    expect(screen.getByText("time limit")).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Partial run summary" }),
    ).toBeTruthy();
    expect(container.textContent).not.toMatch(/NaN|Infinity/);
  });

  it("reports a bounded incomplete run without presenting it as complete", () => {
    const bounded = validateScenario(
      {
        ...structuredClone(DEFAULT_SCENARIO),
        name: "Bounded summary",
        seed: "bounded-summary",
        safety: {
          ...DEFAULT_SCENARIO.safety,
          maxEvents: 1,
        },
      },
      "public",
    );
    const simulation = createSimulation(bounded, generateWorkload(bounded));
    const summary = simulation.runToCompletion();
    render(<TerminalSummary summary={summary} />);

    expect(summary.isComplete).toBe(false);
    expect(summary.terminationReason).toBe("EVENT_LIMIT");
    expect(screen.getByText("event limit")).toBeTruthy();
    expect(screen.getByText("Partial")).toBeTruthy();
  });
});
