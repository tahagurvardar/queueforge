import { execFileSync } from "node:child_process";
import { statSync } from "node:fs";

const repositoryFiles = [
  ...new Set([
    ...execFileSync("git", ["ls-files", "-z"], {
      encoding: "utf8",
    })
      .split("\0")
      .filter(Boolean),
    ...execFileSync(
      "git",
      ["ls-files", "--others", "--exclude-standard", "-z"],
      { encoding: "utf8" },
    )
      .split("\0")
      .filter(Boolean),
  ]),
];

const forbiddenPatterns = [
  /(^|\/)\.vercel(\/|$)/,
  /(^|\/)\.next(\/|$)/,
  /(^|\/)(playwright-report|test-results|coverage)(\/|$)/,
  /(^|\/)\.env($|\.)/,
  /\.(db|sqlite|sqlite3|log|tmp|temp)$/i,
];

const forbidden = repositoryFiles.filter(
  (path) =>
    !path.endsWith(".env.example") &&
    forbiddenPatterns.some((pattern) => pattern.test(path)),
);
const oversized = repositoryFiles.filter(
  (path) => statSync(path).size > 2.5 * 1024 * 1024,
);

if (forbidden.length > 0 || oversized.length > 0) {
  const details = [
    ...forbidden.map((path) => `forbidden artifact: ${path}`),
    ...oversized.map((path) => `file exceeds 2.5 MB: ${path}`),
  ];
  throw new Error(`Repository hygiene check failed:\n${details.join("\n")}`);
}

process.stdout.write(
  `Repository hygiene verified across ${repositoryFiles.length} tracked and intended files.\n`,
);
