import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    coverage: {
      include: ["src/**/*.ts"],
      provider: "v8",
      // Entry points, the worker and its thread run as compiled code, in other
      // processes or from dist. They count as uncovered here.
      thresholds: { statements: 68, branches: 68, functions: 67, lines: 69 },
    },
    globalSetup: ["./test/build.ts"],
    // A guard against hangs, not a performance target.
    testTimeout: 60_000,
  },
});
