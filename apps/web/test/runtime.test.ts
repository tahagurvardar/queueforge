import { describe, expect, it } from "vitest";

import {
  MAX_EVENT_BATCH,
  WORKER_PROTOCOL_VERSION,
  isSimulationWorkerResponse,
  type SimulationWorkerResponse,
} from "../src/features/simulation/protocol";
import { getPreset } from "../src/features/simulation/presets";
import { createSimulationWorkerRuntime } from "../src/features/simulation/runtime";

function createHarness(): {
  readonly responses: SimulationWorkerResponse[];
  readonly send: (command: Record<string, unknown>) => void;
  readonly dispose: () => void;
} {
  const responses: SimulationWorkerResponse[] = [];
  const runtime = createSimulationWorkerRuntime((response) => {
    responses.push(response);
  });
  return {
    responses,
    send(command): void {
      runtime.handleMessage({
        protocolVersion: WORKER_PROTOCOL_VERSION,
        ...command,
      });
    },
    dispose(): void {
      runtime.dispose();
    },
  };
}

function initialise(
  harness: ReturnType<typeof createHarness>,
  presetId: "steady-lunch" | "lunch-rush" = "steady-lunch",
): Extract<SimulationWorkerResponse, { readonly type: "INITIALISED" }> {
  harness.send({
    commandId: `initialise-${presetId}`,
    type: "INITIALISE",
    payload: {
      scenario: getPreset(presetId).config,
    },
  });
  const response = harness.responses.at(-1);
  expect(response?.type).toBe("INITIALISED");
  return response as Extract<
    SimulationWorkerResponse,
    { readonly type: "INITIALISED" }
  >;
}

function complete(
  batchSize: number,
): Extract<SimulationWorkerResponse, { readonly type: "ADVANCE_COMPLETED" }> {
  const harness = createHarness();
  const initialised = initialise(harness);
  harness.send({
    commandId: "start",
    type: "START",
    runId: initialised.runId,
  });
  let sequence = 0;
  let latest: SimulationWorkerResponse | undefined;
  do {
    sequence += 1;
    harness.send({
      commandId: `advance-${sequence}`,
      type: "ADVANCE",
      runId: initialised.runId,
      payload: { maxEvents: batchSize },
    });
    latest = harness.responses.at(-1);
  } while (
    latest?.type === "ADVANCE_COMPLETED" &&
    latest.snapshot.status === "RUNNING"
  );
  expect(sequence).toBeLessThan(1_000);
  expect(latest?.type).toBe("ADVANCE_COMPLETED");
  return latest as Extract<
    SimulationWorkerResponse,
    { readonly type: "ADVANCE_COMPLETED" }
  >;
}

describe("simulation worker runtime", () => {
  it("initialises deterministic workloads inside the worker", () => {
    const first = initialise(createHarness());
    const second = initialise(createHarness());

    expect(first.runId).toBe(second.runId);
    expect(first.workloadDigest).toBe(second.workloadDigest);
    expect(first.snapshot.status).toBe("READY");
    expect(first.events[0]?.type).toBe("SimulationInitialised");
  });

  it("supports start, pause, one-event step, resume, and bounded advance", () => {
    const harness = createHarness();
    const initialised = initialise(harness);

    harness.send({
      commandId: "start",
      type: "START",
      runId: initialised.runId,
    });
    harness.send({
      commandId: "pause",
      type: "PAUSE",
      runId: initialised.runId,
    });
    const beforeStep = harness.responses.at(-1);
    expect(beforeStep?.type).toBe("COMMAND_ACCEPTED");

    harness.send({
      commandId: "step",
      type: "STEP",
      runId: initialised.runId,
    });
    const stepped = harness.responses.at(-1);
    expect(stepped).toMatchObject({
      type: "ADVANCE_COMPLETED",
      action: "STEP",
      processed: 1,
    });

    harness.send({
      commandId: "resume",
      type: "RESUME",
      runId: initialised.runId,
    });
    harness.send({
      commandId: "advance",
      type: "ADVANCE",
      runId: initialised.runId,
      payload: { maxEvents: 4 },
    });
    expect(harness.responses.at(-1)).toMatchObject({
      type: "ADVANCE_COMPLETED",
      action: "ADVANCE",
      processed: 4,
    });
  });

  it("replaces an existing run explicitly and rejects commands for the old run", () => {
    const harness = createHarness();
    const first = initialise(harness, "steady-lunch");
    const second = initialise(harness, "lunch-rush");

    expect(second.runId).not.toBe(first.runId);
    harness.send({
      commandId: "superseded-run",
      type: "START",
      runId: first.runId,
    });
    expect(harness.responses.at(-1)).toMatchObject({
      type: "PROTOCOL_ERROR",
      commandId: "superseded-run",
      runId: second.runId,
      code: "STALE_RUN_ID",
    });
  });

  it("rejects commands before initialisation, stale runs, and invalid lifecycle actions", () => {
    const harness = createHarness();
    harness.send({
      commandId: "too-early",
      type: "START",
      runId: "qf-0123456789abcdef",
    });
    expect(harness.responses.at(-1)).toMatchObject({
      type: "PROTOCOL_ERROR",
      code: "NOT_INITIALISED",
    });

    const initialised = initialise(harness);
    harness.send({
      commandId: "stale",
      type: "START",
      runId: "qf-fedcba9876543210",
    });
    expect(harness.responses.at(-1)).toMatchObject({
      type: "PROTOCOL_ERROR",
      code: "STALE_RUN_ID",
    });

    harness.send({
      commandId: "pause-ready",
      type: "PAUSE",
      runId: initialised.runId,
    });
    expect(harness.responses.at(-1)).toMatchObject({
      type: "ENGINE_ERROR",
      code: "INVALID_COMMAND",
    });
  });

  it("stops, resets, and emits only previously undelivered events", () => {
    const harness = createHarness();
    const initialised = initialise(harness);
    const initialSequences = new Set(
      initialised.events.map((event) => event.sequence),
    );

    harness.send({
      commandId: "start",
      type: "START",
      runId: initialised.runId,
    });
    const started = harness.responses.at(-1);
    expect(started?.type).toBe("COMMAND_ACCEPTED");
    if (started?.type === "COMMAND_ACCEPTED") {
      expect(
        started.events.every((event) => !initialSequences.has(event.sequence)),
      ).toBe(true);
    }

    harness.send({
      commandId: "stop",
      type: "STOP",
      runId: initialised.runId,
    });
    expect(harness.responses.at(-1)).toMatchObject({
      type: "STOPPED",
      snapshot: { status: "STOPPED" },
      summary: { terminationReason: "MANUAL_STOP" },
    });

    harness.send({
      commandId: "reset",
      type: "RESET",
      runId: initialised.runId,
    });
    expect(harness.responses.at(-1)).toMatchObject({
      type: "RESET_COMPLETED",
      snapshot: { status: "READY" },
    });
  });

  it("delivers the same final authoritative output for different presentation batches", () => {
    const measured = complete(5);
    const fast = complete(50);

    expect(measured.snapshot.status).toBe("COMPLETED");
    expect(measured.summary).not.toBeNull();
    expect(fast.summary).not.toBeNull();
    expect(fast.summary?.workloadDigest).toBe(measured.summary?.workloadDigest);
    expect(fast.summary?.operationalEventDigest).toBe(
      measured.summary?.operationalEventDigest,
    );
    expect(fast.summary?.finalStateDigest).toBe(
      measured.summary?.finalStateDigest,
    );
    expect(fast.summary?.metrics).toEqual(measured.summary?.metrics);
  });

  it("returns serialisable, runtime-recognisable responses", () => {
    const response = initialise(createHarness());
    const roundTripped: unknown = JSON.parse(JSON.stringify(response));

    expect(isSimulationWorkerResponse(roundTripped)).toBe(true);
  });

  it("chunks large event bursts without skipping sequence numbers", () => {
    const harness = createHarness();
    const base = structuredClone(getPreset("steady-lunch").config);
    const scenario = {
      ...base,
      name: "Maximum public event delivery",
      seed: "maximum-public-event-delivery",
      arrival: {
        ratePerHour: 600,
        horizonMs: 60 * 60_000,
        maxCustomers: 300,
      },
    };
    harness.send({
      commandId: "initialise-large",
      type: "INITIALISE",
      payload: { scenario },
    });

    let response = harness.responses.at(-1);
    expect(response?.type).toBe("INITIALISED");
    if (response?.type !== "INITIALISED") {
      throw new Error("Expected an initialised response.");
    }
    expect(response.events).toHaveLength(MAX_EVENT_BATCH);
    expect(response.hasMoreEvents).toBe(true);
    const latestEventSequence = response.snapshot.latestEventSequence;
    const sequences = response.events.map((event) => event.sequence);
    let request = 0;
    while (response.hasMoreEvents) {
      request += 1;
      harness.send({
        commandId: `drain-${request}`,
        type: "GET_SNAPSHOT",
        runId: response.runId,
      });
      response = harness.responses.at(-1);
      if (response?.type !== "SNAPSHOT") {
        throw new Error("Expected a snapshot response.");
      }
      sequences.push(...response.events.map((event) => event.sequence));
    }

    expect(sequences).toHaveLength(latestEventSequence);
    expect(sequences).toEqual(
      Array.from({ length: latestEventSequence }, (_, index) => index + 1),
    );
    expect(new Set(sequences).size).toBe(sequences.length);
  });

  it("releases active state when disposed", () => {
    const harness = createHarness();
    initialise(harness);

    harness.dispose();
    harness.send({
      commandId: "after-dispose",
      type: "START",
      runId: "qf-0123456789abcdef",
    });
    expect(harness.responses.at(-1)).toMatchObject({
      type: "PROTOCOL_ERROR",
      code: "NOT_INITIALISED",
    });
  });
});
