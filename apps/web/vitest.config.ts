import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

const directory = fileURLToPath(new URL(".", import.meta.url)).replaceAll(
  "\\",
  "/",
);

export default defineConfig({
  esbuild: {
    jsx: "automatic",
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@queueforge/sim-core": fileURLToPath(
        new URL("../../packages/sim-core/src/index.ts", import.meta.url),
      ),
    },
  },
  test: {
    coverage: {
      include: ["src/**/*.{ts,tsx}"],
      provider: "v8",
      // Just under the current figures, so that a loss of tests fails.
      // Pages and worker entry points are covered by the browser tests.
      thresholds: { statements: 70, branches: 65, functions: 65, lines: 70 },
    },
    // Hang guard only. Coverage instrumentation can push a DOM test past 5 s.
    testTimeout: 15_000,
    projects: [
      {
        extends: true,
        test: {
          name: "logic",
          environment: "node",
          setupFiles: ["fake-indexeddb/auto"],
          include: [`${directory}test/**/*.test.ts`],
        },
      },
      {
        extends: true,
        test: {
          name: "dom",
          environment: "jsdom",
          include: [`${directory}test/**/*.test.tsx`],
          setupFiles: ["./test/setup.ts"],
        },
      },
    ],
  },
});
