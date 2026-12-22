import { spawn } from "node:child_process";
import os from "node:os";

import { chromium, type Page } from "@playwright/test";

/**
 * Measures the production build in Chromium. Run `pnpm build` first.
 * Takes about a minute.
 */
const PORT = 3231;
const ORIGIN = `http://127.0.0.1:${PORT}`;

const quantile = (values: readonly number[], share: number): number =>
  Number(
    (
      [...values].sort((left, right) => left - right)[
        Math.min(values.length - 1, Math.floor(values.length * share))
      ] ?? Number.NaN
    ).toFixed(1),
  );

interface Watch {
  frames: number[];
  longTasks: number[];
}

/** Records frame times and long tasks of the page while `action` runs. */
async function watch(page: Page, action: () => Promise<unknown>) {
  await page.evaluate(() => {
    const state = {
      frames: [] as number[],
      longTasks: [] as number[],
      on: true,
    };
    (globalThis as unknown as { watch: typeof state }).watch = state;
    new PerformanceObserver((list) => {
      state.longTasks.push(
        ...list.getEntries().map(({ duration }) => duration),
      );
    }).observe({ entryTypes: ["longtask"] });
    let last = performance.now();
    const next = (): void => {
      const now = performance.now();
      state.frames.push(now - last);
      last = now;
      if (state.on) {
        requestAnimationFrame(next);
      }
    };
    requestAnimationFrame(next);
  });
  const begun = performance.now();
  await action();
  const seconds = (performance.now() - begun) / 1_000;
  const { frames, longTasks } = await page.evaluate(() => {
    const { watch: state } = globalThis as unknown as {
      watch: Watch & { on: boolean };
    };
    state.on = false;
    return { frames: state.frames, longTasks: state.longTasks };
  });
  return {
    seconds: Number(seconds.toFixed(2)),
    frameMs: {
      p50: quantile(frames, 0.5),
      p95: quantile(frames, 0.95),
      max: quantile(frames, 1),
    },
    longTasks: longTasks.length,
    longestTaskMs: longTasks.length === 0 ? 0 : quantile(longTasks, 1),
  };
}

const server = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "start",
    "--hostname",
    "127.0.0.1",
    "--port",
    String(PORT),
  ],
  { stdio: "ignore" },
);
try {
  for (let attempt = 0; ; attempt += 1) {
    const up = await fetch(ORIGIN).then(
      ({ ok }) => ok,
      () => false,
    );
    if (up) {
      break;
    }
    if (attempt > 100) {
      throw new Error("The web server did not start. Run pnpm build first.");
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 1_440, height: 900 },
  });
  const play = page.getByRole("button", { name: "Play" });

  const opening: number[] = [];
  for (let run = 0; run < 7; run += 1) {
    const begun = performance.now();
    await page.goto(`${ORIGIN}/simulate?template=warehouse`);
    await page.locator("button:enabled", { hasText: "Play" }).waitFor();
    opening.push(performance.now() - begun);
  }

  await page.getByRole("button", { name: "Go to start" }).click();
  await page.getByLabel("Speed").selectOption("fastest");
  const playback = await watch(page, async () => {
    await play.click();
    await page.waitForTimeout(5_000);
  });

  // Every key press jumps to another moment and draws it.
  const slider = page.getByRole("slider", { name: "Position" });
  await slider.focus();
  const scrubbing = await watch(page, async () => {
    for (let key = 0; key < 100; key += 1) {
      await page.keyboard.press("ArrowLeft");
    }
  });

  await page.goto(`${ORIGIN}/experiments/new?template=warehouse`);
  await page.getByLabel("Replications").fill("200");
  const experiment = await watch(page, async () => {
    await page.getByRole("button", { name: "Run experiment" }).click();
    await page.getByRole("link", { name: "Open result" }).waitFor();
  });

  const devtools = await page.context().newCDPSession(page);
  const heapMb = async (): Promise<number> => {
    await devtools.send("HeapProfiler.collectGarbage");
    const { usedSize } = await devtools.send("Runtime.getHeapUsage");
    return Number((usedSize / 1_048_576).toFixed(1));
  };
  await page.goto(`${ORIGIN}/simulate?template=warehouse`);
  await page.locator("button:enabled", { hasText: "Play" }).waitFor();
  const memory: unknown[] = [];
  const digest = page.getByText(/^qf-[0-9a-f]{16}$/).first();
  for (let run = 1; run <= 40; run += 1) {
    const before = await digest.textContent();
    await page.getByLabel("Random seed").fill(`memory-${run}`);
    await page.getByRole("button", { name: "Run simulation" }).click();
    await page.waitForFunction((old) => {
      const shown = [...document.querySelectorAll("*")].find(
        (element) =>
          element.children.length === 0 &&
          /^qf-[0-9a-f]{16}$/.test(element.textContent ?? ""),
      );
      return shown !== undefined && shown.textContent !== old;
    }, before);
    if (run % 10 === 0) {
      memory.push({ runs: run, heapMb: await heapMb() });
    }
  }

  process.stdout.write(
    `${JSON.stringify(
      {
        measuredAt: new Date().toISOString(),
        environment: {
          chromium: browser.version(),
          node: process.version,
          platform: `${process.platform} ${os.release()}`,
          cpu: os.cpus()[0]?.model.trim(),
          freeMemoryMb: Math.round(os.freemem() / 1_048_576),
        },
        openStudioMs: {
          median: quantile(opening, 0.5),
          max: quantile(opening, 1),
        },
        playback,
        scrubbing,
        experiment: { replications: 200, variants: 2, ...experiment },
        memory,
      },
      null,
      2,
    )}\n`,
  );
  await browser.close();
} finally {
  server.kill();
}
