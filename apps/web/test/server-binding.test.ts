import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { E2E_ORIGIN, sharedConfig } from "../playwright.shared";

const webRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const LOOPBACK = "--hostname 127.0.0.1";

describe("local server binding", () => {
  it.each(["dev", "start"])("binds the %s script to loopback", (name) => {
    const manifest = JSON.parse(
      readFileSync(join(webRoot, "package.json"), "utf8"),
    ) as { scripts: Record<string, string> };
    expect(manifest.scripts[name]).toContain(LOOPBACK);
  });

  it("binds the shared Playwright server to loopback", () => {
    expect(sharedConfig.webServer.command).toContain(LOOPBACK);
    expect(E2E_ORIGIN).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it("gives every Playwright config the shared server", () => {
    const configs = readdirSync(webRoot).filter((name) =>
      /^playwright(\..+)?\.config\.ts$/.test(name),
    );
    expect(configs.length).toBeGreaterThanOrEqual(4);
    for (const name of configs) {
      const source = readFileSync(join(webRoot, name), "utf8");
      expect(source, name).toContain("...sharedConfig");
      expect(source, name).not.toContain("webServer");
    }
  });
});
