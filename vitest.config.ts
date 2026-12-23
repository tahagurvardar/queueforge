import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      include: ["packages/sim-core/src/**/*.ts"],
      provider: "v8",
      // Just under the current figures, so that a loss of tests fails.
      thresholds: { statements: 94, branches: 88, functions: 98, lines: 94 },
    },
    include: ["packages/**/test/**/*.test.ts"],
    // A guard against hangs, not a performance target.
    testTimeout: 15_000,
  },
});
