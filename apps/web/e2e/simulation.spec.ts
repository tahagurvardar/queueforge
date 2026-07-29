import { expect, test, type Page } from "@playwright/test";

function collectBrowserErrors(page: Page): string[] {
  const browserErrors: string[] = [];
  page.on("pageerror", (error) => {
    browserErrors.push(error.message);
  });
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") {
      browserErrors.push(message.text());
    }
  });
  return browserErrors;
}

async function waitForTerminal(page: Page): Promise<void> {
  await expect(page.locator(".status-badge")).toContainText("completed", {
    timeout: 30_000,
  });
}

test("preset worker simulation retains lifecycle control and deterministic completion", async ({
  page,
}) => {
  const browserErrors = collectBrowserErrors(page);
  await page.goto("/simulate");
  await expect(
    page.getByRole("heading", {
      name: "Build a scenario. Inspect every bounded projection.",
    }),
  ).toBeVisible();

  await page
    .getByRole("button", { name: "Initialise selected preset" })
    .click();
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
  await waitForTerminal(page);
  const firstOperationalDigest = await page
    .getByTestId("operational-digest")
    .textContent();
  const firstStateDigest = await page
    .getByTestId("final-state-digest")
    .textContent();

  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(page.getByRole("button", { name: "Start" })).toBeEnabled();
  await page.getByRole("button", { name: "Start" }).click();
  await waitForTerminal(page);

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
    page.getByRole("heading", { name: "Partial run summary" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(page.locator(".status-badge")).toContainText("ready");

  for (const viewport of [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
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

test("custom scenario remains deterministic across playback speeds", async ({
  page,
}) => {
  const browserErrors = collectBrowserErrors(page);
  await page.goto("/simulate");
  await page.getByRole("button", { name: "Use custom scenario" }).click();

  await page.getByLabel("Scenario name", { exact: true }).fill("E2E custom");
  await page.getByLabel(/Deterministic seed/i).fill("phase-2b-e2e-seed");
  await page.getByLabel(/Average arrivals/i).fill("24");
  await page.getByLabel(/Arrival horizon/i).fill("10");
  await page.getByLabel(/Maximum generated customers/i).fill("20");
  await page.getByRole("radio", { name: /SEPT with ageing/i }).check();
  await page.getByLabel(/Maximum wait before ageing protection/i).fill("2");

  const initialiseCustom = page.getByRole("button", {
    name: "Initialise custom scenario",
  });
  await initialiseCustom.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("active-source")).toHaveText("Custom");
  await expect(page.getByTestId("active-scenario-name")).toHaveText(
    "E2E custom",
  );
  await expect(page.getByTestId("active-strategy")).toHaveText(
    "SEPT with ageing",
  );
  const activeConfiguration = page.locator(".active-config");
  await expect(page.getByTestId("active-seed")).toHaveText("phase-2b-e2e-seed");
  await expect(activeConfiguration).toContainText("24/simulated hour");
  await expect(activeConfiguration).toContainText("10m");
  await expect(activeConfiguration).toContainText("20");
  await expect(activeConfiguration).toContainText(
    "2 ordering · 3 kitchen · 1 pickup",
  );
  await expect(activeConfiguration).toContainText("Ageing protection");
  await expect(activeConfiguration).toContainText(
    "Simple 40% · Standard 40% · Complex 20%",
  );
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
  const pausedAt = Number(
    await page.getByTestId("processed-events").textContent(),
  );
  await page.waitForTimeout(700);
  expect(Number(await page.getByTestId("processed-events").textContent())).toBe(
    pausedAt,
  );
  await page.getByRole("button", { name: "Step one event" }).click();
  await expect
    .poll(async () =>
      Number(await page.getByTestId("processed-events").textContent()),
    )
    .toBe(pausedAt + 1);

  await page.getByLabel("Visual playback speed").selectOption("fast");
  await page.getByRole("button", { name: "Resume" }).click();
  await waitForTerminal(page);
  const firstOperationalDigest = await page
    .getByTestId("operational-digest")
    .textContent();
  const firstStateDigest = await page
    .getByTestId("final-state-digest")
    .textContent();
  const firstMetrics = await page.locator(".summary-panel").innerText();

  await expect(
    page.getByTestId("queue-history-chart").locator("svg"),
  ).toBeVisible();
  const chartPoints = await page
    .getByTestId("queue-history-chart")
    .locator("polyline")
    .evaluateAll((lines) =>
      lines.map((line) => line.getAttribute("points")).join(" "),
    );
  expect(chartPoints).not.toMatch(/NaN|Infinity/);
  await page.getByRole("button", { name: "Kitchen", exact: true }).click();
  await expect(page.getByTestId("filtered-event-list")).toBeVisible();
  await page.getByRole("button", { name: "All", exact: true }).click();
  await expect(page.getByTestId("filtered-event-list")).toBeVisible();

  await page
    .getByRole("button", { name: "Reinitialise custom scenario" })
    .click();
  await expect(page.locator(".status-badge")).toContainText("ready");
  await expect(page.getByTestId("processed-events")).toHaveText("0");
  await page.getByLabel("Visual playback speed").selectOption("brisk");
  await page.getByRole("button", { name: "Start" }).click();
  await waitForTerminal(page);

  expect(await page.getByTestId("workload-digest").textContent()).toBe(
    workloadDigest,
  );
  expect(await page.getByTestId("operational-digest").textContent()).toBe(
    firstOperationalDigest,
  );
  expect(await page.getByTestId("final-state-digest").textContent()).toBe(
    firstStateDigest,
  );
  expect(await page.locator(".summary-panel").innerText()).toBe(firstMetrics);
  expect(browserErrors).toEqual([]);
});

test("invalid custom probability total never initialises and focuses the summary", async ({
  page,
}) => {
  const browserErrors = collectBrowserErrors(page);
  await page.goto("/simulate");
  await page.getByRole("button", { name: "Use custom scenario" }).click();
  await page.getByLabel(/Complex share/i).fill("10");
  await page
    .getByRole("button", { name: "Initialise custom scenario" })
    .click();

  const summary = page.locator(".error-summary");
  await expect(summary).toContainText("must total exactly 100%");
  await expect(page.getByTestId("workload-digest")).toHaveText("—");
  await expect(page.locator(".status-badge")).toContainText("not initialised");
  await expect(summary).toBeFocused();
  expect(browserErrors).toEqual([]);
});
