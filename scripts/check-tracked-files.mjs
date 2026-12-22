import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";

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

// Formats with a fixed shape, so that ordinary text does not match. Hosts named
// "example" are reserved for documentation and tests.
const secretPatterns = [
  ["private key", /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/],
  ["AWS access key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_\w{60,})\b/],
  ["Slack token", /\bxox[abeoprs]-[A-Za-z0-9-]{20,}/],
  ["Google API key", /\bAIza[\w-]{35}\b/],
  ["npm token", /\bnpm_[A-Za-z0-9]{36}\b/],
  ["API secret key", /\bsk[-_](?:live|test|ant|proj)[-_][\w-]{20,}/],
  ["JSON web token", /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/],
  [
    "password in a URL",
    /\b[a-z][a-z+]*:\/\/[^\s/:@"'`$]+:[^\s/@"'`$]+@(?![\w.-]*\bexample\b)/,
  ],
  [
    "assigned credential",
    /\b(?:password|passwd|secret|api_?key|access_?token)["']?\s*[:=]\s*["'][^"'\s$]{12,}["']/i,
  ],
];

const secretsIn = (text) =>
  secretPatterns
    .filter(([, pattern]) => pattern.test(text))
    .map(([name]) => name);

// A pattern that matches nothing would pass forever, so prove that it works.
const sample = `-----BEGIN ${"PRIVATE"} KEY-----`;
if (!secretsIn(sample).includes("private key")) {
  throw new Error("The secret scan does not recognise its own sample.");
}

const secrets = repositoryFiles
  .filter((path) => !/\.(png|ico|woff2)$/.test(path))
  .flatMap((path) =>
    readFileSync(path, "utf8")
      .split("\n")
      .flatMap((line, index) =>
        secretsIn(line).map((name) => `${name}: ${path}:${index + 1}`),
      ),
  );

if (secrets.length > 0) {
  // Names the place and never the value, because CI logs can be public.
  throw new Error(`Possible secrets found:\n${secrets.join("\n")}`);
}

if (process.argv.includes("--history")) {
  const history = execFileSync("git", ["log", "--all", "-p", "--no-color"], {
    encoding: "utf8",
    maxBuffer: 1024 ** 3,
  });
  const found = new Set(
    history
      .split("\n")
      .filter((line) => /^[+-]/.test(line))
      .flatMap(secretsIn),
  );
  if (found.size > 0) {
    throw new Error(
      `Possible secrets in the history: ${[...found].join(", ")}`,
    );
  }
  process.stdout.write("No secrets found in the history of all branches.\n");
}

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
