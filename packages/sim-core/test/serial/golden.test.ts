import { expect, it } from "vitest";

import { SERIAL_TEMPLATES, SerialSimulation } from "../../src/index.js";

/**
 * Pins engine 2.0.0. A changed digest means changed results, which requires a
 * new engine version. Never update these values without one.
 */
it("reproduces the pinned template runs", () => {
  expect(
    Object.fromEntries(
      SERIAL_TEMPLATES.map(({ id, scenario }) => {
        const { workloadDigest, eventDigest } = new SerialSimulation(
          scenario,
        ).run();
        return [id, [workloadDigest, eventDigest]];
      }),
    ),
  ).toMatchInlineSnapshot(`
    {
      "computing": [
        "qf-dfdc449a9ce32866",
        "qf-1a38d59b5b98ff1e",
      ],
      "customer-service": [
        "qf-3951b0f02a35e498",
        "qf-303f135923d6df50",
      ],
      "manufacturing": [
        "qf-9de1e28589321fb2",
        "qf-0cf3fadbc7c973b1",
      ],
      "restaurant": [
        "qf-93ea3cfbccba5d8c",
        "qf-9adc39c8b65ef0bd",
      ],
      "warehouse": [
        "qf-9f3f37a112588d9f",
        "qf-5e4b2462253e9bb9",
      ],
    }
  `);
});
