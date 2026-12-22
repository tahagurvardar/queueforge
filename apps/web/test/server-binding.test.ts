import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const webRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const LOOPBACK = "--hostname 127.0.0.1";

describe("local server binding", () => {
  it.each(["dev", "start"])("binds the %s script to loopback", (name) => {
    const manifest = JSON.parse(
      readFileSync(join(webRoot, "package.json"), "utf8"),
    ) as { scripts: Record<string, string> };
    expect(manifest.scripts[name]).toContain(LOOPBACK);
  });

  it("binds every Playwright web server to loopback", () => {
    const configs = readdirSync(webRoot).filter((name) =>
      /^playwright.*\.config\.ts$/.test(name),
    );
    expect(configs.length).toBeGreaterThanOrEqual(4);
    for (const name of configs) {
      const source = readFileSync(join(webRoot, name), "utf8");
      expect(source, name).toContain(LOOPBACK);
      expect(source, name).toContain('url: "http://127.0.0.1:3100"');
    }
  });
});
