import { defineConfig } from "@playwright/test";

import { sharedConfig, sharedUse } from "./playwright.shared";

export default defineConfig({
  ...sharedConfig,
  testDir: "./e2e",
  testIgnore: ["accessibility.spec.ts", "compatibility.spec.ts"],
  timeout: 30_000,
  expect: { timeout: 8_000 },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
  use: sharedUse,
});
