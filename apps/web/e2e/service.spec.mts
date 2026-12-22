import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { Service } from "../../server/test/service";
import { E2E_ORIGIN } from "../playwright.shared";
import { collectProblems } from "./support";

let directory: string;
let service: Service;

test.beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "queueforge-ui-"));
  service = new Service({
    QUEUEFORGE_DATABASE: path.join(directory, "test.db"),
    QUEUEFORGE_ALLOWED_ORIGINS: E2E_ORIGIN,
    // Lost workers are noticed quickly.
    QUEUEFORGE_LEASE_MS: "1500",
    QUEUEFORGE_HEARTBEAT_MS: "300",
    QUEUEFORGE_BACKOFF_MS: "200",
  });
});

test.afterEach(async () => {
  await service.stopAll();
  await rm(directory, { recursive: true, force: true, maxRetries: 10 });
});

async function connect(page: Page, url: string): Promise<void> {
  await page.goto("/jobs");
  await page.getByLabel("Service address").fill(url);
  await page.getByRole("button", { name: "Connect" }).click();
}

async function submit(page: Page, replications: number): Promise<void> {
  await page.goto("/experiments/new?template=warehouse");
  await page.getByRole("radio", { name: /Local service/ }).check();
  await page.getByLabel("Replications").fill(String(replications));
  await page.getByRole("button", { name: "Run experiment" }).click();
  await expect(page).toHaveURL(/\/experiments\/view\?job=/);
}

test("nothing is contacted before someone connects", async ({ page }) => {
  const outside: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith("http") && url.origin !== E2E_ORIGIN) {
      outside.push(request.url());
    }
  });
  for (const address of ["/", "/overview", "/experiments/new", "/jobs"]) {
    await page.goto(address);
    await expect(page.getByRole("heading").first()).toBeVisible();
  }
  await page.getByLabel("Service address").fill("http://example.test");
  await page.getByRole("button", { name: "Connect" }).click();
  await expect(
    page.getByText(/Enter an address on this computer/),
  ).toBeVisible();
  expect(outside).toEqual([]);
});

test("browser and service give the same experiment the same result", async ({
  page,
}) => {
  const problems = collectProblems(page);
  const { url } = await service.both();
  await connect(page, url);
  await expect(page.getByText("Ready", { exact: true })).toBeVisible();

  await submit(page, 12);
  await expect(
    page.getByRole("region", { name: "What the runs show" }),
  ).toBeVisible({ timeout: 20_000 });
  const digest = page.getByText("Result digest").locator("+ dd");
  const fromService = await digest.textContent();
  await expect(page.getByText("Computed by").locator("+ dd")).toHaveText(
    "Local service",
  );

  await page.goto("/experiments/new?template=warehouse");
  await page.getByLabel("Replications").fill("12");
  await page.getByRole("button", { name: "Run experiment" }).click();
  await page.getByRole("link", { name: "Open result" }).click();
  await expect(page.getByText("Computed by").locator("+ dd")).toHaveText(
    "This browser",
  );
  await expect(digest).toHaveText(fromService ?? "");
  expect(problems).toEqual([]);
});

test("a job survives a crashed worker, and the monitor shows what happened", async ({
  page,
}) => {
  const { url } = await service.api();
  await connect(page, url);
  await expect(page.getByText("No worker running")).toBeVisible();
  await submit(page, 400);
  await expect(
    page.getByText(/No worker is running, so this job/),
  ).toBeVisible();

  const doomed = service.worker();
  await expect
    .poll(async () =>
      Number(await page.getByRole("progressbar").getAttribute("aria-valuenow")),
    )
    .toBeGreaterThan(5);
  await doomed.kill();
  service.worker();

  await page.goto("/jobs");
  const history = page.getByRole("list").filter({ hasText: "Submitted" });
  await expect(history).toContainText("Attempt 1 was lost", {
    timeout: 15_000,
  });
  await expect(
    page.getByText("Lost attempts", { exact: true }).locator("+ dd"),
  ).toHaveText("1");
  await expect(history).toContainText(
    /Attempt 2 started, keeping [1-9]\d* finished replications/,
    { timeout: 15_000 },
  );

  await page.getByRole("button", { name: "Cancel job" }).click();
  await expect(history).toContainText("Cancelled", { timeout: 15_000 });
  await expect(
    page.getByRole("table").getByText("Cancelled", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Run again" }).click();
  await expect(page.getByRole("row")).toHaveCount(3);
});

test("a stopped service is reported without losing the page", async ({
  page,
}) => {
  const { url } = await service.both();
  await connect(page, url);
  await expect(page.getByText("Ready", { exact: true })).toBeVisible();
  await service.stopAll();
  await expect(page.getByText("Not reachable")).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByText("pnpm server")).toBeVisible();
  await page.getByRole("button", { name: "Disconnect" }).click();
  await expect(page.getByRole("button", { name: "Connect" })).toBeVisible();
});
