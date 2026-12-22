import { defineConfig, devices } from "@playwright/test";

import { sharedConfig, sharedUse } from "./playwright.shared";

export default defineConfig({
  ...sharedConfig,
  testDir: "./e2e",
  testMatch: "compatibility.spec.ts",
  timeout: 45_000,
  expect: { timeout: 10_000 },
  projects: [
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  use: sharedUse,
});
