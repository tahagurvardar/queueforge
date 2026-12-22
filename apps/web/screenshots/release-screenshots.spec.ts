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

async function capture(
  page: Page,
  filename: string,
  fullPage: boolean,
): Promise<void> {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await page.screenshot({
    animations: "disabled",
    caret: "hide",
    fullPage,
    path: `${screenshotDirectory}/${filename}`,
  });
}

test("generate deterministic release screenshots", async ({ page }) => {
  await freezePresentationIdentity(page);
  await page.setViewportSize(SCREENSHOT_VIEWPORTS.desktop);

  await page.goto("/");
  await expect(page.getByRole("button", { name: "Play" })).toBeEnabled();
  await capture(page, "landing.png", false);

  await page.goto("/simulate?template=warehouse");
  await expect(page.getByTestId("waiting-picking")).toHaveText("18");
  await capture(page, "studio.png", false);
  await page.getByRole("button", { name: "Save run" }).click();
  await expect(page.getByText(/This run is saved/)).toBeVisible();

  await page.goto("/scenarios?template=manufacturing");
  await page.getByLabel("Scenario name").fill(SCREENSHOT_SCENARIO_NAME);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/is saved in this browser/)).toBeVisible();
  await capture(page, "scenario-builder.png", false);

  await page.goto("/experiments/new?template=customer-service");
  await page.getByRole("button", { name: "Run experiment" }).click();
  await page.getByRole("link", { name: "Open result" }).click();
  await expect(
    page.getByRole("heading", { name: "What the runs show" }),
  ).toBeVisible();
  await capture(page, "experiment.png", false);

  await page.goto("/library");
  await expect(page.getByText("3 records")).toBeVisible();
  await capture(page, "library.png", false);

  await page.setViewportSize(SCREENSHOT_VIEWPORTS.mobile);
  await page.goto("/simulate?template=warehouse");
  await expect(page.getByTestId("waiting-picking")).toHaveText("18");
  await capture(page, "studio-mobile.png", true);
});
