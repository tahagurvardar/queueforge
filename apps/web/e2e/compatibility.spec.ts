import { expect, test, type Page } from "@playwright/test";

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

test("core browser capabilities remain compatible", async ({ page }) => {
  const browserErrors = collectBrowserErrors(page);

  await page.goto("/");
  await expect(
    page.getByRole("heading", { level: 1, name: /See where the queue/ }),
  ).toBeVisible();

  const primaryNavigation = page.getByRole("navigation", {
    name: "Primary navigation",
  });
  await expect(
    page.getByText(/simulated in your browser right now/),
  ).toBeVisible();

  await primaryNavigation
    .getByRole("link", { name: "Studio", exact: true })
    .click();
  // Every browser must compute the same events as the golden file.
  await expect(page.getByText("qf-9adc39c8b65ef0bd")).toBeVisible();
  await page.getByRole("button", { name: "Save run" }).click();
  await page.getByRole("link", { name: "Open saved run" }).click();
  await page.getByRole("link", { name: "Replay in studio" }).click();
  await expect(page.getByText(/Replay verified/)).toBeVisible();

  await page.goto("/experiments/new");
  await page.getByLabel("Replications").fill("10");
  await page.getByRole("button", { name: "Run experiment" }).click();
  await page.getByRole("link", { name: "Open result" }).click();
  await expect(
    page.getByRole("heading", { name: "What the runs show" }),
  ).toBeVisible();

  await page.goto("/v1/simulate");
  await expect(
    page.getByRole("button", { name: "Initialise selected preset" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Save selected preset" }).click();
  await page
    .getByRole("button", { name: "Initialise selected preset" })
    .click();
  await expect(page.getByRole("button", { name: "Start" })).toBeEnabled();
  await page.getByRole("button", { name: "Start" }).click();
  await expect
    .poll(async () =>
      Number(await page.getByTestId("processed-events").textContent()),
    )
    .toBeGreaterThan(0);

  await primaryNavigation
    .getByRole("link", { name: "Library", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { level: 3, name: "Steady Lunch" }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { level: 3, name: "Steady Lunch" }),
  ).toBeVisible();

  const downloadEvent = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export JSON of Steady Lunch" })
    .click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toMatch(/scenario\.json$/);

  await page.goto("/v1/compare");
  await page.getByRole("button", { name: "Compare selected preset" }).click();
  await expect(
    page.getByRole("heading", { name: "FIFO and SEPT-with-ageing" }),
  ).toBeVisible();
  await expect(page.getByTestId("comparison-workload-digest")).toHaveText(
    /^qf-[0-9a-f]{16}$/,
  );

  expect(browserErrors).toEqual([]);
});
