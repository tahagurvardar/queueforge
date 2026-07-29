import { expect, test, type Page } from "@playwright/test";

import {
  SCREENSHOT_CLOCK_ISO,
  SCREENSHOT_SCENARIO_NAME,
  SCREENSHOT_VIEWPORTS,
} from "./fixture";

const screenshotDirectory = "../../docs/assets/screenshots";

async function freezePresentationIdentity(page: Page): Promise<void> {
  await page.addInitScript((clockIso) => {
    const NativeDate = Date;
    const FixedDate = class extends Date {
      public constructor(value?: string | number) {
        super(value ?? clockIso);
      }

      public static override now(): number {
        return NativeDate.parse(clockIso);
      }
    };
    Object.defineProperty(globalThis, "Date", {
      configurable: true,
      value: FixedDate,
    });
    Object.defineProperty(globalThis.crypto, "randomUUID", {
      configurable: true,
      value: () => {
        const storageKey = "queueforge-screenshot-uuid";
        const sequence =
          Number(globalThis.sessionStorage.getItem(storageKey) ?? "0") + 1;
        globalThis.sessionStorage.setItem(storageKey, String(sequence));
        return `00000000-0000-4000-8000-${sequence
          .toString(16)
          .padStart(12, "0")}`;
      },
    });
  }, SCREENSHOT_CLOCK_ISO);
  await page.emulateMedia({ reducedMotion: "reduce" });
}

async function capture(page: Page, filename: string): Promise<void> {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await page.screenshot({
    animations: "disabled",
    caret: "hide",
    fullPage: true,
    path: `${screenshotDirectory}/${filename}`,
  });
}

async function waitForTerminal(page: Page): Promise<void> {
  await expect(page.locator(".status-badge")).toContainText("completed", {
    timeout: 30_000,
  });
}

test("generate deterministic release screenshots", async ({ page }) => {
  await freezePresentationIdentity(page);
  await page.setViewportSize(SCREENSHOT_VIEWPORTS.desktop);

  await page.goto("/");
  await capture(page, "landing.png");

  await page.goto("/simulate");
  await page.getByRole("button", { name: "Use custom scenario" }).click();
  await page.getByLabel("Scenario name").fill(SCREENSHOT_SCENARIO_NAME);
  await page.getByRole("button", { name: "Save valid custom draft" }).click();
  await page
    .getByRole("button", { name: "Initialise custom scenario" })
    .click();
  await page.getByLabel("Visual playback speed").selectOption("fast");
  await page.getByRole("button", { name: "Start" }).click();
  await waitForTerminal(page);
  await page.getByRole("button", { name: "Save terminal run" }).click();
  await capture(page, "simulation-terminal.png");

  await page.goto("/compare");
  await page.getByRole("button", { name: "Compare selected preset" }).click();
  await expect(
    page.getByRole("heading", { name: "FIFO and SEPT-with-ageing" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Save both run records" }).click();
  await capture(page, "comparison.png");

  await page.goto("/library");
  await expect(
    page.getByRole("heading", { name: SCREENSHOT_SCENARIO_NAME }),
  ).toHaveCount(2);
  await capture(page, "library.png");

  await page.setViewportSize(SCREENSHOT_VIEWPORTS.mobile);
  await page.goto("/simulate");
  await page.getByRole("button", { name: "Use custom scenario" }).click();
  await capture(page, "simulation-mobile.png");
});
