import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

/** Process tests run the compiled service, so it must match the source. */
export default function build(): void {
  const compiler = createRequire(import.meta.url).resolve("typescript/bin/tsc");
  execFileSync(process.execPath, [compiler, "-b"], { stdio: "inherit" });
}
