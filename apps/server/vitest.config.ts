import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    globalSetup: ["./test/build.ts"],
    // A guard against hangs, not a performance target.
    testTimeout: 60_000,
  },
});
