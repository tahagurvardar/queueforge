# Dependency audit

Audit date: 2026-12-22. Commands: `pnpm audit --prod` and `pnpm audit`.

An audit describes one day. New advisories appear after it, so CI must run the
audit again instead of trusting this page. The previous version of this page
said there were no production findings, which had stopped being true five months
later.

## Production

`pnpm audit --prod` reports no known vulnerabilities.

| Change                                  | Reason                                                            |
| --------------------------------------- | ----------------------------------------------------------------- |
| Next.js 16.2.12 to 16.5.3               | Clears every Next.js advisory, five of them critical              |
| `sharp` and `postcss` overrides removed | Next.js 16.5.3 already resolves patched `sharp` and `postcss`     |
| `nanoid`, `source-map-js`, `semver`     | Updated in the lockfile, inside the ranges their dependents allow |

One critical Next.js advisory (GHSA-p293-qw3h-jr36) allowed unauthenticated
remote code execution on Windows-hosted servers. Development, production-start
and Playwright servers therefore also bind to `127.0.0.1` only.

## Development

`pnpm audit` over the whole workspace reports no known vulnerabilities.

- Vitest moved from 3 to 4, which drops the vulnerable `tinypool`.
- `vite` is a direct development dependency at 7.3.8, so that Vitest resolves
  the patched release.
- `typescript-eslint` and the transitive lint, DOM and shell packages were
  updated inside the ranges their dependents allow.

## Supply-chain boundary

- CI installs from the frozen lockfile.
- Packages allowed to run build scripts are listed in `pnpm-workspace.yaml`.
  `better-sqlite3` is not among them, because it contains its binaries.
- CI runs `pnpm audit` for every change and once a week.
- GitHub Actions are pinned to commits, with the version in a comment.
- No dependency override is active.
