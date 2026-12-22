import { createSimulation } from "@queueforge/sim-core";
import { describe, expect, it } from "vitest";

import {
  COMPARISON_PROTOCOL_VERSION,
  isComparisonWorkerResponse,
} from "../src/features/comparison/protocol";
import { createComparisonWorkerRuntime } from "../src/features/comparison/runtime";
import type { ComparisonWorkerResponse } from "../src/features/comparison/protocol";
import { scenarioFixture } from "./phase-three-fixtures";

describe("comparison Worker boundary", () => {
  it("runs both strategies on one workload and ignores duplicate commands", () => {
    const responses: ComparisonWorkerResponse[] = [];
    const runtime = createComparisonWorkerRuntime((response) =>
      responses.push(response),
    );
    const command = {
      protocolVersion: COMPARISON_PROTOCOL_VERSION,
      type: "RUN_COMPARISON" as const,
      commandId: "command-1",
      jobId: "job-1",
      scenario: scenarioFixture(),
    };
    runtime.handleMessage(command);
    runtime.handleMessage(command);

    const completed = responses.find(
      (response) => response.type === "COMPARISON_COMPLETED",
    );
    expect(completed?.type).toBe("COMPARISON_COMPLETED");
    if (completed?.type === "COMPARISON_COMPLETED") {
      expect(completed.fifo.strategy).toBe("FIFO");
      expect(completed.septAging.strategy).toBe("SEPT_AGING");
      expect(completed.fifo.workloadDigest).toBe(completed.workloadDigest);
      expect(completed.septAging.workloadDigest).toBe(completed.workloadDigest);
      expect(isComparisonWorkerResponse(completed)).toBe(true);
      // Either half can be replayed from the configuration it is saved with.
      for (const summary of [completed.fifo, completed.septAging]) {
        expect(
          createSimulation({
            ...command.scenario,
            kitchenStrategy: summary.strategy,
          }).runToCompletion(),
        ).toEqual(summary);
      }
    }
    expect(
      responses.filter((response) => response.type === "COMPARISON_COMPLETED"),
    ).toHaveLength(1);
  });

  it("returns a safe protocol error for malformed input", () => {
    const responses: ComparisonWorkerResponse[] = [];
    const runtime = createComparisonWorkerRuntime((response) =>
      responses.push(response),
    );
    runtime.handleMessage({ type: "RUN_COMPARISON" });
    expect(responses.at(-1)).toMatchObject({
      type: "COMPARISON_ERROR",
      code: "UNSUPPORTED_PROTOCOL_VERSION",
    });
  });

  it("rejects a structurally valid but non-complete comparison response", () => {
    const responses: ComparisonWorkerResponse[] = [];
    const runtime = createComparisonWorkerRuntime((response) =>
      responses.push(response),
    );
    runtime.handleMessage({
      protocolVersion: COMPARISON_PROTOCOL_VERSION,
      type: "RUN_COMPARISON",
      commandId: "command-partial",
      jobId: "job-partial",
      scenario: scenarioFixture(),
    });
    const completed = responses.find(
      (response) => response.type === "COMPARISON_COMPLETED",
    );
    if (completed?.type !== "COMPARISON_COMPLETED") {
      throw new Error("Expected a completed comparison response.");
    }
    const partial = {
      ...completed,
      fifo: {
        ...completed.fifo,
        status: "STOPPED" as const,
        terminationReason: "MANUAL_STOP" as const,
        isComplete: false,
      },
    };
    expect(isComparisonWorkerResponse(partial)).toBe(false);
  });
});
