import { expect, test, type Page } from "@playwright/test";

import { E2E_ORIGIN } from "../playwright.shared";

declare global {
  interface Window {
    __queueForgeLifecycle?: {
      activeWorkers: number;
      createdWorkers: number;
      indexedDbOpens: number;
    };
  }
}

function collectBrowserErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

function collectExternalRequests(page: Page): string[] {
  const requests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      ["http:", "https:"].includes(url.protocol) &&
      url.origin !== E2E_ORIGIN
    ) {
      requests.push(request.url());
    }
  });
  return requests;
}

test("production headers preserve Workers, local storage, and safe routing", async ({
  page,
  request,
}) => {
  const response = await request.get("/");
  expect(response.headers()["x-content-type-options"]).toBe("nosniff");
  expect(response.headers()["x-frame-options"]).toBe("DENY");
  expect(response.headers()["referrer-policy"]).toBe(
    "strict-origin-when-cross-origin",
  );
  const policy = response.headers()["content-security-policy"] ?? "";
  expect(policy).toContain("frame-ancestors 'none'");
  expect(policy).toContain("worker-src 'self' blob:");
  expect(policy).not.toContain("'unsafe-eval'");

  await page.goto("/simulate?scenario=%20");
  await expect(
    page.getByRole("heading", { name: "This simulation link is not valid." }),
  ).toBeVisible();

  await page.goto("/unknown-release-route");
  await expect(
    page.getByRole("heading", { name: "This queue has no destination." }),
  ).toBeVisible();

  await page.goto("/runs/missing-local-record");
  await expect(
    page.getByRole("heading", { name: "Saved run unavailable" }),
  ).toBeVisible();
  const robots = await page
    .locator('meta[name="robots"]')
    .getAttribute("content");
  expect(robots).toContain("noindex");
});

test("repeated route transitions clean Workers and reuse the database connections", async ({
  page,
}) => {
  const browserErrors = collectBrowserErrors(page);
  const externalRequests = collectExternalRequests(page);
  await page.addInitScript(() => {
    const lifecycle = {
      activeWorkers: 0,
      createdWorkers: 0,
      indexedDbOpens: 0,
    };
    window.__queueForgeLifecycle = lifecycle;

    const NativeWorker = globalThis.Worker;
    class TrackingWorker extends NativeWorker {
      private trackedTermination = false;

      public constructor(scriptURL: string | URL, options?: WorkerOptions) {
        super(scriptURL, options);
        lifecycle.activeWorkers += 1;
        lifecycle.createdWorkers += 1;
      }

      public override terminate(): void {
        if (!this.trackedTermination) {
          this.trackedTermination = true;
          lifecycle.activeWorkers -= 1;
        }
        super.terminate();
      }
    }
    Object.defineProperty(globalThis, "Worker", {
      configurable: true,
      value: TrackingWorker,
    });

    const nativeOpen = indexedDB.open.bind(indexedDB);
    indexedDB.open = ((...arguments_: Parameters<IDBFactory["open"]>) => {
      lifecycle.indexedDbOpens += 1;
      return nativeOpen(...arguments_);
    }) as IDBFactory["open"];
  });

  await page.goto("/v1/simulate");
  await page.getByRole("button", { name: "Save selected preset" }).click();
  await expect(page.getByRole("status")).toContainText("Selected preset saved");
  await page.goto("/library");
  const navigation = page.getByRole("navigation");
  for (let iteration = 0; iteration < 3; iteration += 1) {
    await navigation.getByRole("link", { name: "Studio" }).click();
    await expect(page.getByRole("button", { name: "Play" })).toBeEnabled();
    await navigation.getByRole("link", { name: "Library" }).click();
    await page.getByRole("link", { name: "Steady Lunch", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Initialise custom scenario" }),
    ).toBeEnabled();
    await navigation.getByRole("link", { name: "Library" }).click();
    await expect(
      page.getByRole("heading", { name: "Saved records" }),
    ).toBeVisible();
  }

  await expect
    .poll(() =>
      page.evaluate(() => window.__queueForgeLifecycle?.activeWorkers ?? -1),
    )
    .toBe(0);
  const lifecycle = await page.evaluate(() => window.__queueForgeLifecycle);
  expect(lifecycle?.createdWorkers).toBe(6);
  // One for the records of each version.
  expect(lifecycle?.indexedDbOpens).toBe(2);
  expect(browserErrors).toEqual([]);
  expect(externalRequests).toEqual([]);
});
