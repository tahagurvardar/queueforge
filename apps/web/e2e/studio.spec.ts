import { readFile } from "node:fs/promises";

import { expect, test, type Page } from "@playwright/test";

import { collectProblems, SIZES, widthOverflow } from "./support";

const digest = (page: Page) => page.getByText(/^qf-[0-9a-f]{16}$/).first();

test("a run can be watched, changed, saved and repeated exactly", async ({
  page,
}) => {
  const problems = collectProblems(page);
  await page.goto("/simulate?template=warehouse");
  await expect(digest(page)).toBeVisible();
  const first = await digest(page).textContent();

  await page.getByRole("button", { name: "Go to start" }).click();
  await expect(page.getByTestId("arrived")).toHaveText("0");
  await page.getByLabel("Speed").selectOption("fastest");
  await page.getByRole("button", { name: "Play" }).click();
  await expect
    .poll(async () => Number(await page.getByTestId("completed").textContent()))
    .toBeGreaterThan(20);
  await page.getByRole("button", { name: "Pause" }).click();
  const clock = await page.getByTestId("clock").textContent();
  await page.waitForTimeout(300);
  await expect(page.getByTestId("clock")).toHaveText(clock ?? "");

  await page
    .getByRole("button", { name: /Go to the longest queue at Picking/ })
    .click();
  await expect(page.getByTestId("waiting-picking")).toHaveText("18");

  await page.getByLabel("Servers at Picking").fill("8");
  await expect(
    page.getByText(/still shows the previous settings/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Run simulation" }).click();
  await expect(digest(page)).not.toHaveText(first ?? "");
  await page.getByLabel("Servers at Picking").fill("7");
  await page.getByRole("button", { name: "Run simulation" }).click();
  await expect(digest(page)).toHaveText(first ?? "");

  await page.getByRole("button", { name: "Save run" }).click();
  await page.getByRole("link", { name: "Open saved run" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Fulfilment shift" }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("link", { name: "Replay in studio" }).click();
  await expect(page.getByText(/Replay verified/)).toBeVisible();
  expect(problems).toEqual([]);
});

test("the studio works with the keyboard alone", async ({ page }) => {
  await page.goto("/simulate");
  await expect(page.getByRole("button", { name: "Play" })).toBeEnabled();

  const position = page.getByRole("slider", { name: "Position" });
  await position.focus();
  await page.keyboard.press("Home");
  await expect(page.getByTestId("arrived")).toHaveText("0");
  await page.keyboard.press("End");
  await expect(page.getByTestId("completed")).not.toHaveText("0");

  await page.getByRole("tab", { name: "Whole run" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Events" })).toBeFocused();
  await expect(page.getByRole("tab", { name: "Events" })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  // Everything is reachable with Tab, and the focus is always visible.
  const reached = new Set<string>();
  await page.reload();
  await expect(page.getByRole("button", { name: "Play" })).toBeEnabled();
  await page.keyboard.press("Tab");
  for (let count = 0; count < 60; count += 1) {
    const focused = await page.evaluate(() => {
      const element = document.activeElement as HTMLElement | null;
      if (element === null || element === document.body) {
        return null;
      }
      const { outlineStyle, outlineWidth } = getComputedStyle(element);
      return {
        name:
          element.getAttribute("aria-label") ??
          (element as HTMLInputElement).labels?.[0]?.textContent ??
          element.textContent ??
          "",
        visible: outlineStyle !== "none" && parseFloat(outlineWidth) >= 2,
      };
    });
    if (focused !== null) {
      expect(focused.visible, focused.name).toBe(true);
      reached.add(focused.name.trim());
    }
    await page.keyboard.press("Tab");
  }
  for (const name of [
    "Scenario",
    "Servers at Kitchen",
    "Run simulation",
    "Play",
    "Position",
  ]) {
    expect([...reached]).toContain(name);
  }
});

test("a scenario is built, corrected, saved and run", async ({ page }) => {
  const problems = collectProblems(page);
  await page.goto("/scenarios?template=computing");
  const name = page.getByLabel("Scenario name");
  await name.fill("");
  await page.getByRole("button", { name: "Save and open in studio" }).click();
  const summary = page.getByRole("alert").filter({ hasText: "Correct these" });
  await expect(summary).toBeFocused();
  await summary.getByRole("link", { name: /^Name/ }).click();
  await expect(name).toBeFocused();
  await name.fill("Three gateways");
  await page.getByRole("button", { name: "Add stage" }).click();
  await page.getByLabel("Stage name").last().fill("Audit");
  await page.getByRole("button", { name: "Save and open in studio" }).click();

  await expect(
    page.getByRole("heading", { name: "Three gateways" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 3, name: "Audit" }),
  ).toBeVisible();
  await page.goto("/library");
  await page.reload();
  await expect(
    page.getByRole("link", { name: "Three gateways", exact: true }),
  ).toBeVisible();
  expect(problems).toEqual([]);
});

test("an experiment runs, survives navigation, and round-trips through a file", async ({
  page,
}) => {
  const problems = collectProblems(page);
  await page.goto("/experiments/new?template=customer-service");
  await page.getByLabel("Experiment name").fill("More agents");
  await page.getByLabel("Replications").fill("60");
  await page.getByRole("button", { name: "Run experiment" }).click();
  // The run belongs to the application, not to the page that started it.
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await page.getByRole("link", { name: "Experiments", exact: true }).click();
  await page.getByRole("link", { name: "Open result" }).click();
  const findings = page.getByRole("region", { name: "What the runs show" });
  await expect(findings).toContainText(/mean lead time is .* lower on average/);

  await page
    .getByLabel("Metric", { exact: true })
    .selectOption("abandonment-rate");
  await expect(findings).toContainText(/no clear difference|the same as/);
  await expect(page.getByText(/All demand is synthetic/)).toBeVisible();

  const [json] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export JSON" }).click(),
  ]);
  const [csv] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export CSV" }).click(),
  ]);
  const rows = (await readFile(await csv.path(), "utf8")).trimEnd().split("\n");
  expect(rows).toHaveLength(1 + 60 * 2);
  const resultDigest = page.getByText("Result digest").locator("+ dd");
  const original = await resultDigest.textContent();

  const content = await readFile(await json.path());
  await page.goto("/library");
  const input = page.getByLabel("Import file");
  await expect(input).toBeEnabled();
  await input.setInputFiles({
    name: "changed.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      content
        .toString()
        .replace('"completedReplications":60', '"completedReplications":61'),
    ),
  });
  await expect(
    page.getByRole("alert").filter({ hasText: "Not imported" }),
  ).toContainText("does not match the replications");
  await input.setInputFiles({
    name: "experiment.json",
    mimeType: "application/json",
    buffer: content,
  });
  await expect(page.getByText(/This result comes from a file/)).toBeVisible();
  await expect(resultDigest).toHaveText(original ?? "");
  expect(problems).toEqual([]);
});

test("a running experiment shows progress and can be cancelled", async ({
  page,
}) => {
  await page.goto("/experiments/new?template=manufacturing");
  await page.getByLabel("Replications").fill("500");
  await page.getByRole("button", { name: "Run experiment" }).click();
  const progress = page.getByRole("progressbar");
  await expect
    .poll(async () => Number(await progress.getAttribute("aria-valuenow")))
    .toBeGreaterThan(5);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(
    page.getByText(/cancelled after \d+ of 500 replications/),
  ).toBeVisible();
  await expect(page.getByText(/This result is not saved/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/No experiment has finished/)).toBeVisible();
});

test("names from a file are shown as text and never run", async ({ page }) => {
  const attack = '<img src=x onerror="window.injected=1">';
  await page.goto("/scenarios?template=restaurant");
  await page.getByLabel("Scenario name").fill(attack);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/is saved in this browser/)).toBeVisible();
  await page.goto("/library");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /^Export JSON/ }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^[\w.-]+$/);
  const content = (await readFile(await download.path(), "utf8"))
    .replaceAll("Kitchen", "<script>window.injected=2</script>")
    .replace('"restaurant', '"other');
  await page.getByLabel("Import file").setInputFiles({
    name: "attack.json",
    mimeType: "application/json",
    buffer: Buffer.from(content),
  });
  await expect(page.getByText("2 records")).toBeVisible();
  await page.getByRole("link", { name: attack, exact: true }).first().click();
  await expect(
    page.getByRole("heading", { level: 2, name: attack }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 3, name: /<script>/ }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => (globalThis as { injected?: number }).injected),
  ).toBeUndefined();
});

test("version 1 links and records still work and can be converted", async ({
  page,
}) => {
  await page.goto("/simulate?scenario=unknown-record");
  await expect(page).toHaveURL(/\/v1\/simulate\?scenario=unknown-record$/);
  await page.goto("/simulate?replay=unknown-record");
  await expect(page).toHaveURL(/\/v1\/simulate\?replay=unknown-record$/);
  await page.goto("/compare?scenario=unknown-record");
  await expect(page).toHaveURL(/\/v1\/compare\?scenario=unknown-record$/);
  await page.goto("/compare");
  await expect(page).toHaveURL(/\/experiments$/);

  await page.goto("/v1/simulate");
  await page.getByRole("button", { name: "Save selected preset" }).click();
  await expect(page.getByRole("status")).toContainText("Selected preset saved");
  await page.goto("/library");
  await page
    .getByRole("button", { name: "Convert Steady Lunch to version 2" })
    .click();
  await expect(page.getByText(/The original is unchanged/)).toBeVisible();
  await expect(page.getByText("2 records")).toBeVisible();
  await page.getByLabel("Version", { exact: true }).selectOption("2");
  await page.getByRole("link", { name: "Steady Lunch", exact: true }).click();
  await expect(page).toHaveURL(/\/simulate\?saved=s2-/);
  await expect(digest(page)).toBeVisible();
});

test("no page scrolls sideways, and the desktop studio fits the window", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto("/simulate?template=manufacturing");
  await page.getByRole("button", { name: "Save run" }).click();
  await expect(page.getByText(/This run is saved/)).toBeVisible();
  const saved = await page
    .getByRole("link", { name: "Open saved run" })
    .getAttribute("href");
  for (const path of [
    "/",
    "/overview",
    "/simulate?template=manufacturing",
    "/scenarios?template=manufacturing",
    "/experiments",
    "/experiments/new?template=manufacturing",
    "/jobs",
    "/library",
    saved ?? "",
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading").first()).toBeVisible();
    for (const size of SIZES) {
      await page.setViewportSize(size);
      expect(await widthOverflow(page), `${path} at ${size.width}`).toBe(0);
      if (path.startsWith("/simulate") && size.width >= 1_440) {
        for (const control of [
          page.getByRole("button", { name: "Run simulation" }),
          page.getByRole("list", { name: "Stages" }),
          page.getByRole("slider", { name: "Position" }),
          page.getByRole("tab", { name: "Whole run" }),
        ]) {
          await expect(control).toBeInViewport({ ratio: 1 });
        }
        expect(
          await page.evaluate(
            () => document.documentElement.scrollHeight - innerHeight,
          ),
        ).toBe(0);
      }
    }
  }
});

test("the menu works on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const link = page.getByRole("link", { name: "Library", exact: true });
  await expect(link).toBeHidden();
  const menu = page.getByRole("button", { name: "Menu" });
  await menu.press("Enter");
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await link.click();
  await expect(page).toHaveURL(/\/library$/);
  await expect(link).toBeHidden();
});

test("reduced motion stops playback that nobody asked for", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const play = page.getByRole("button", { name: "Play" });
  await expect(play).toBeEnabled();
  await page.waitForTimeout(500);
  await expect(play).toBeVisible();

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
});
