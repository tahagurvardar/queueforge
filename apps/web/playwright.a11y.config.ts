import { defineConfig, devices } from "@playwright/test";

import { sharedConfig, sharedUse } from "./playwright.shared";

export default defineConfig({
  ...sharedConfig,
  testDir: "./e2e",
  testMatch: "accessibility.spec.ts",
  timeout: 90_000,
  expect: { timeout: 10_000 },
  projects: [{ name: "a11y-chromium", use: { ...devices["Desktop Chrome"] } }],
  use: sharedUse,
});
