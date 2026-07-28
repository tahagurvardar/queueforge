import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      include: ["packages/sim-core/src/**/*.ts"],
      provider: "v8",
    },
    include: ["packages/**/test/**/*.test.ts"],
  },
});
