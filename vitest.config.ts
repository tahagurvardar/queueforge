import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      include: ["packages/sim-core/src/**/*.ts"],
      provider: "v8",
    },
    include: ["packages/**/test/**/*.test.ts"],
    // A guard against hangs, not a performance target.
    testTimeout: 15_000,
  },
});
