import { defineConfig, devices } from "@playwright/test";

import { sharedConfig, sharedUse } from "./playwright.shared";

export default defineConfig({
  ...sharedConfig,
  testDir: "./screenshots",
  timeout: 120_000,
  expect: { timeout: 10_000 },
  projects: [
    { name: "screenshots-chromium", use: { ...devices["Desktop Chrome"] } },
  ],
  use: { ...sharedUse, colorScheme: "light" },
});
