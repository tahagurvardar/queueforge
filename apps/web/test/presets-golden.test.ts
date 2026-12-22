import { digest } from "@queueforge/sim-core";
import { describe, expect, it } from "vitest";

import golden from "../../../packages/sim-core/test/golden/v1-golden.json";
import { SIMULATION_PRESETS } from "../src/features/simulation/presets";

describe("presets", () => {
  it.each(SIMULATION_PRESETS.map((preset) => [preset.id, preset] as const))(
    "%s keeps the configuration behind its frozen V1 results",
    (id, preset) => {
      expect(digest(preset.config)).toBe(
        golden.records[`preset:${id}/FIFO`].configDigest,
      );
    },
  );
});
