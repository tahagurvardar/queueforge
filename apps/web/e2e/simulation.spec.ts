import { expect, test } from "@playwright/test";

test("preset worker simulation supports lifecycle control and deterministic completion", async ({
  page,
}) => {
  const browserErrors: string[] = [];
  page.on("pageerror", (error) => {
    browserErrors.push(error.message);
  });
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") {
      browserErrors.push(message.text());
    }
  });

  await page.goto("/simulate");
  await expect(
    page.getByRole("heading", {
      name: "Watch the service pipeline change event by event.",
    }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Initialise preset" }).click();
  await expect(page.getByRole("button", { name: "Start" })).toBeEnabled();
  const workloadDigest = await page
    .getByTestId("workload-digest")
    .textContent();

  await page.getByRole("button", { name: "Start" }).click();
  await expect
    .poll(async () =>
      Number(await page.getByTestId("processed-events").textContent()),
    )
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(
    page.getByRole("button", { name: "Step one event" }),
  ).toBeEnabled();

  const beforeStep = Number(
    await page.getByTestId("processed-events").textContent(),
  );
  await page.waitForTimeout(800);
  expect(Number(await page.getByTestId("processed-events").textContent())).toBe(
    beforeStep,
  );
  await page.getByRole("button", { name: "Step one event" }).click();
  await expect
    .poll(async () =>
      Number(await page.getByTestId("processed-events").textContent()),
    )
    .toBe(beforeStep + 1);

  await page.getByLabel("Visual playback speed").selectOption("fast");
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(page.locator(".status-badge")).toContainText("completed");
  const firstOperationalDigest = await page
    .getByTestId("operational-digest")
    .textContent();
  const firstStateDigest = await page
    .getByTestId("final-state-digest")
    .textContent();

  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(page.getByRole("button", { name: "Start" })).toBeEnabled();
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.locator(".status-badge")).toContainText("completed");

  expect(await page.getByTestId("workload-digest").textContent()).toBe(
    workloadDigest,
  );
  expect(await page.getByTestId("operational-digest").textContent()).toBe(
    firstOperationalDigest,
  );
  expect(await page.getByTestId("final-state-digest").textContent()).toBe(
    firstStateDigest,
  );

  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await page.getByLabel("Visual playback speed").selectOption("measured");
  await page.getByRole("button", { name: "Start" }).click();
  await expect
    .poll(async () =>
      Number(await page.getByTestId("processed-events").textContent()),
    )
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.locator(".status-badge")).toContainText("stopped");
  await expect(
    page.getByRole("heading", { name: "Stopped run summary" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(page.locator(".status-badge")).toContainText("ready");

  for (const viewport of [
    { width: 360, height: 800 },
    { width: 768, height: 1_024 },
    { width: 1_366, height: 768 },
    { width: 1_600, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
    const hasHorizontalOverflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth,
    );
    expect(hasHorizontalOverflow).toBe(false);
  }
  expect(browserErrors).toEqual([]);
});
