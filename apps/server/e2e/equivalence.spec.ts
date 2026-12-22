import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";
import type * as SimCore from "@queueforge/sim-core";
import { SERIAL_TEMPLATES, type ExperimentSpec } from "@queueforge/sim-core";

import { experiment, temporaryDirectory } from "../test/fixtures.js";
import { Service, untilJob } from "../test/service.js";

const CORE = fileURLToPath(
  new URL("../../../packages/sim-core/dist/", import.meta.url),
);
const ORIGIN = "http://127.0.0.1:3999";

test("the browser and the server compute identical experiments", async ({
  page,
}) => {
  const directory = temporaryDirectory();
  const service = new Service({ QUEUEFORGE_DATABASE: directory.database });
  try {
    const spec: ExperimentSpec = experiment({
      replications: 5,
      variants: SERIAL_TEMPLATES.map(({ id, name, scenario }) => ({
        id,
        name,
        scenario,
      })),
    });
    const { client } = await service.both();
    const { id } = await client.createExperiment(spec);
    const job = await client.submitJob(id, "browser-001");
    await untilJob(
      client,
      job.id,
      ({ state }) => state === "SUCCEEDED",
      "success",
    );
    const { report } = await client.getResult(job.id);

    // Serves the compiled engine to the page without starting a web server.
    await page.route(`${ORIGIN}/**`, (route) => {
      const path = new URL(route.request().url()).pathname.slice(1);
      return route.fulfill(
        path === ""
          ? { contentType: "text/html", body: "<!doctype html>" }
          : {
              contentType: "text/javascript",
              body: readFileSync(`${CORE}${path}`, "utf8"),
            },
      );
    });
    await page.goto(`${ORIGIN}/`);
    const inBrowser = await page.evaluate(
      async ({ url, input }) => {
        const core = (await import(url)) as typeof SimCore;
        return (await core.runExperiment(input)).report;
      },
      { url: `${ORIGIN}/index.js`, input: spec },
    );
    expect(inBrowser.resultDigest).toBe(report.resultDigest);
    expect(inBrowser).toEqual(report);
  } finally {
    await service.stopAll();
    directory.remove();
  }
});
