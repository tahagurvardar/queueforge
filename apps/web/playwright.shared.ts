import type { PlaywrightTestConfig } from "@playwright/test";

/**
 * Suites can run side by side when each one gets its own port through
 * QUEUEFORGE_E2E_PORT. The server is always bound to loopback.
 */
const port = Number(process.env.QUEUEFORGE_E2E_PORT ?? "3100");

export const E2E_ORIGIN = `http://127.0.0.1:${port}`;

export const sharedConfig = {
  forbidOnly: process.env.CI !== undefined,
  fullyParallel: false,
  outputDir: `./test-results/${port}`,
  reporter: "line",
  webServer: {
    command: `pnpm exec next start --hostname 127.0.0.1 --port ${port}`,
    url: E2E_ORIGIN,
    reuseExistingServer: false,
    timeout: 30_000,
  },
} satisfies PlaywrightTestConfig;

export const sharedUse = {
  baseURL: E2E_ORIGIN,
  locale: "en-US",
  timezoneId: "UTC",
  trace: "retain-on-failure",
} as const;
