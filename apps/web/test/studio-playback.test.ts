import {
  generateSerialWorkload,
  SERIAL_TEMPLATES,
  SerialSimulation,
  type SerialScenario,
} from "@queueforge/sim-core";
import { describe, expect, it } from "vitest";

import { Playback } from "../src/features/studio/playback";
import type { RunOutput } from "../src/features/studio/protocol";
import { runScenario } from "../src/features/studio/run";

const short = (scenario: SerialScenario): SerialScenario => ({
  ...scenario,
  arrival: { ...scenario.arrival, maxEntities: 120 },
});

describe.each(SERIAL_TEMPLATES.map(({ id, scenario }) => [id, scenario]))(
  "playback of %s",
  (_, template) => {
    const scenario = short(template as SerialScenario);
    const output: RunOutput = runScenario(scenario);
    const playback = new Playback(output);

    it("shows exactly the state of the engine after every step", () => {
      const engine = new SerialSimulation(
        scenario,
        generateSerialWorkload(scenario),
        { recordEvents: true },
      );
      let compared = 0;
      while (engine.advance(1) > 0) {
        const { latestSequence, arrived, completed, abandoned, stages } =
          engine.snapshot();
        const frame = playback.frame(latestSequence);
        expect([frame.arrived, frame.completed, frame.abandoned]).toEqual([
          arrived,
          completed,
          abandoned,
        ]);
        expect(
          frame.stages.map(({ queue, servers }) => ({
            queue,
            servers: servers.map((server) => server?.entity ?? null),
          })),
        ).toEqual(stages.map(({ queue, servers }) => ({ queue, servers })));
        compared += 1;
      }
      expect(compared).toBeGreaterThan(80);
    });

    it("gives the same state in any order of access", () => {
      const last = playback.events.length;
      const forward = [0, 7, 90, last].map((index) => playback.frame(index));
      const backward = [last, 90, 7, 0].map((index) => playback.frame(index));
      expect(backward.reverse()).toEqual(forward);
    });

    it("finds the highest queue that the engine reports", () => {
      output.result.metrics.stages.forEach(({ maximumQueue }, stage) => {
        // The engine measures after all events of one moment. The recording
        // also contains the state between them.
        const highest = Math.max(...playback.queueTrace(stage, 400));
        expect(highest).toBeGreaterThanOrEqual(maximumQueue);
        const at = playback.peakAt(stage);
        expect(at).toBeGreaterThanOrEqual(0);
        expect(at).toBeLessThanOrEqual(playback.durationMs);
      });
    });
  },
);

describe("long runs", () => {
  it("are not recorded, but keep their results", () => {
    const [template] = SERIAL_TEMPLATES;
    const scenario = template?.scenario as SerialScenario;
    const output = runScenario({
      ...scenario,
      arrival: {
        ratePerHour: 3_600,
        horizonMs: 36_000_000,
        maxEntities: 20_000,
      },
      patienceMs: null,
      stages: scenario.stages.map((stage) => ({ ...stage, capacity: 64 })),
    });
    expect(output.recording).toBeNull();
    expect(output.result.metrics.arrived).toBeGreaterThan(5_000);
  });
});
