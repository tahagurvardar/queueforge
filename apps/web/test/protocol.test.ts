import { describe, expect, it } from "vitest";

import {
  MAX_ADVANCE_BATCH,
  WORKER_PROTOCOL_VERSION,
  isSimulationWorkerResponse,
  parseWorkerCommand,
} from "../src/features/simulation/protocol";
import {
  getPreset,
  SIMULATION_PRESETS,
} from "../src/features/simulation/presets";
import { validateScenario } from "@queueforge/sim-core";

describe("worker command protocol", () => {
  it("parses a valid initialisation command", () => {
    const parsed = parseWorkerCommand({
      protocolVersion: WORKER_PROTOCOL_VERSION,
      commandId: "command-1",
      type: "INITIALISE",
      payload: {
        scenario: getPreset("steady-lunch").config,
      },
    });

    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.command.type).toBe("INITIALISE");
    }
  });

  it.each([
    null,
    [],
    "INITIALISE",
    { protocolVersion: WORKER_PROTOCOL_VERSION, type: "START" },
  ])("rejects malformed input %#", (input) => {
    expect(parseWorkerCommand(input)).toMatchObject({
      ok: false,
      code: "MALFORMED_COMMAND",
    });
  });

  it("rejects unsupported versions and commands", () => {
    expect(
      parseWorkerCommand({
        protocolVersion: 2,
        commandId: "command-version",
        type: "START",
        runId: "qf-0123456789abcdef",
      }),
    ).toMatchObject({
      ok: false,
      code: "UNSUPPORTED_PROTOCOL_VERSION",
    });
    expect(
      parseWorkerCommand({
        protocolVersion: WORKER_PROTOCOL_VERSION,
        commandId: "command-type",
        type: "EXECUTE_ARBITRARY_CODE",
      }),
    ).toMatchObject({
      ok: false,
      code: "UNSUPPORTED_COMMAND",
    });
  });

  it("rejects missing run IDs and invalid batch sizes", () => {
    expect(
      parseWorkerCommand({
        protocolVersion: WORKER_PROTOCOL_VERSION,
        commandId: "command-run",
        type: "START",
      }),
    ).toMatchObject({
      ok: false,
      code: "INVALID_PAYLOAD",
    });
    expect(
      parseWorkerCommand({
        protocolVersion: WORKER_PROTOCOL_VERSION,
        commandId: "command-batch",
        type: "ADVANCE",
        runId: "qf-0123456789abcdef",
        payload: { maxEvents: MAX_ADVANCE_BATCH + 1 },
      }),
    ).toMatchObject({
      ok: false,
      code: "INVALID_PAYLOAD",
    });
  });

  it("publishes three immutable presets valid under the public profile", () => {
    expect(SIMULATION_PRESETS).toHaveLength(3);
    for (const preset of SIMULATION_PRESETS) {
      expect(validateScenario(preset.config, "public")).toEqual(preset.config);
      expect(Object.isFrozen(preset.config)).toBe(true);
      expect(Object.isFrozen(preset.config.resources)).toBe(true);
    }

    const selectedCopy = {
      ...structuredClone(getPreset("steady-lunch").config),
      name: "Locally changed copy",
    };
    expect(selectedCopy.name).toBe("Locally changed copy");
    expect(getPreset("steady-lunch").config.name).toBe("Steady Lunch");
    expect(SIMULATION_PRESETS[0]?.config.arrival).not.toBe(
      SIMULATION_PRESETS[1]?.config.arrival,
    );
    expect(SIMULATION_PRESETS[1]?.config.resources).not.toBe(
      SIMULATION_PRESETS[2]?.config.resources,
    );
  });

  it("rejects malformed worker responses on the main-thread boundary", () => {
    expect(
      isSimulationWorkerResponse({
        protocolVersion: WORKER_PROTOCOL_VERSION,
        type: "ADVANCE_COMPLETED",
        commandId: "response-1",
        runId: "qf-0123456789abcdef",
        processed: MAX_ADVANCE_BATCH + 1,
        events: [],
        summary: null,
        snapshot: {
          runId: "qf-0123456789abcdef",
          status: "RUNNING",
          simulatedAt: 0,
        },
      }),
    ).toBe(false);
  });

  it("rejects projections that omit snapshot collections needed by the UI", () => {
    expect(
      isSimulationWorkerResponse({
        protocolVersion: WORKER_PROTOCOL_VERSION,
        type: "SNAPSHOT",
        commandId: "response-incomplete",
        runId: "qf-0123456789abcdef",
        events: [],
        hasMoreEvents: false,
        summary: null,
        snapshot: {
          runId: "qf-0123456789abcdef",
          status: "RUNNING",
          simulatedAt: 0,
          processedScheduledEvents: 0,
          pendingScheduledEvents: 1,
          latestEventSequence: 0,
          stateDigest: "qf-0123456789abcdef",
        },
      }),
    ).toBe(false);
  });
});
