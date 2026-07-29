import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

const directory = fileURLToPath(new URL(".", import.meta.url));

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
    environment: "jsdom",
    include: [`${directory.replaceAll("\\", "/")}test/**/*.test.{ts,tsx}`],
    setupFiles: ["./test/setup.ts"],
  },
});
