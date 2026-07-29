import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";

async function scanAccessibility(
  page: Page,
  testInfo: TestInfo,
  label: string,
): Promise<void> {
  const result = await new AxeBuilder({ page }).analyze();
  const importantViolations = result.violations.filter((violation) =>
    ["serious", "critical"].includes(violation.impact ?? ""),
  );
  const moderateViolations = result.violations.filter(
    (violation) => violation.impact === "moderate",
  );
  if (moderateViolations.length > 0) {
    testInfo.annotations.push({
      type: `axe-moderate:${label}`,
      description: moderateViolations
        .map((violation) => `${violation.id} (${violation.nodes.length})`)
        .join(", "),
    });
  }
  await testInfo.attach(`axe-${label}`, {
    body: JSON.stringify(result.violations, null, 2),
    contentType: "application/json",
  });
  expect(
    importantViolations,
    `${label}: ${importantViolations
      .map((violation) => `${violation.id} (${violation.nodes.length})`)
      .join(", ")}`,
  ).toEqual([]);
}

async function waitForTerminal(page: Page): Promise<void> {
  await expect(page.locator(".workspace-intro .status-badge")).toContainText(
    "completed",
    {
      timeout: 30_000,
    },
  );
}

test("public, validation, and not-found states have no serious accessibility violations", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  await scanAccessibility(page, testInfo, "landing");

  await page.goto("/simulate");
  await scanAccessibility(page, testInfo, "simulator-before-initialisation");
  await page.getByRole("button", { name: "Use custom scenario" }).click();
  await page.getByLabel(/Complex share/i).fill("10");
  await page
    .getByRole("button", { name: "Initialise custom scenario" })
    .click();
  await expect(page.locator(".error-summary")).toBeFocused();
  await scanAccessibility(page, testInfo, "custom-validation-errors");

  await page.goto("/route-that-does-not-exist");
  await expect(
    page.getByRole("heading", { name: "This queue has no destination." }),
  ).toBeVisible();
  await scanAccessibility(page, testInfo, "not-found");
});

test("populated library, run, replay, and comparison states remain accessible", async ({
  page,
}, testInfo) => {
  await page.goto("/simulate");
  await page.getByRole("button", { name: "Save selected preset" }).click();
  await page
    .getByRole("button", { name: "Initialise selected preset" })
    .click();
  await scanAccessibility(page, testInfo, "simulator-after-initialisation");
  await page.getByLabel("Visual playback speed").selectOption("fast");
  await page.getByRole("button", { name: "Start" }).click();
  await waitForTerminal(page);
  await page.getByRole("button", { name: "Save terminal run" }).click();
  await page.getByRole("link", { name: "View saved run" }).click();
  await scanAccessibility(page, testInfo, "saved-run-detail");

  await page.getByRole("link", { name: "Replay and verify" }).click();
  await page.getByRole("button", { name: "Initialise replay" }).click();
  await page.getByLabel("Visual playback speed").selectOption("fast");
  await page.getByRole("button", { name: "Start" }).click();
  await waitForTerminal(page);
  await expect(page.getByText(/Replay verified:/i)).toBeVisible();
  await scanAccessibility(page, testInfo, "verified-replay");

  await page.getByRole("link", { name: "Compare", exact: true }).click();
  await page.getByRole("button", { name: "Compare selected preset" }).click();
  await expect(
    page.getByRole("heading", { name: "FIFO and SEPT-with-ageing" }),
  ).toBeVisible();
  await scanAccessibility(page, testInfo, "comparison-results");

  await page.getByRole("link", { name: "Local library" }).click();
  await scanAccessibility(page, testInfo, "populated-library");
});
