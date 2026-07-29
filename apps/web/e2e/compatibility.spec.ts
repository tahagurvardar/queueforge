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
    page.getByRole("heading", { level: 1, name: "QueueForge" }),
  ).toBeVisible();

  const primaryNavigation = page.getByRole("navigation", {
    name: "Primary navigation",
  });
  await primaryNavigation
    .getByRole("link", { name: "Simulation", exact: true })
    .click();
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

  await primaryNavigation.getByRole("link", { name: "Local library" }).click();
  await expect(
    page.getByRole("heading", { level: 3, name: "Steady Lunch" }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { level: 3, name: "Steady Lunch" }),
  ).toBeVisible();

  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export JSON" }).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toMatch(/scenario\.json$/);

  await primaryNavigation
    .getByRole("link", { name: "Compare", exact: true })
    .click();
  await page.getByRole("button", { name: "Compare selected preset" }).click();
  await expect(
    page.getByRole("heading", { name: "FIFO and SEPT-with-ageing" }),
  ).toBeVisible();
  await expect(page.getByTestId("comparison-workload-digest")).toHaveText(
    /^qf-[0-9a-f]{16}$/,
  );

  expect(browserErrors).toEqual([]);
});
