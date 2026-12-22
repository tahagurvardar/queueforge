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

`pnpm audit --audit-level high` passes. Vitest moved from 3 to 4, which drops
the vulnerable `tinypool`, and `vite` is pinned to 7.3.8.

Two moderate findings remain, both in `minimatch` 10:

| Advisory            | Path                                                       | Fixed in |
| ------------------- | ---------------------------------------------------------- | -------- |
| GHSA-g3hv-75wg-m249 | `eslint-config-next` > `eslint-import-resolver-typescript` | 11.0.1   |
| GHSA-c859-jr93-m5j4 | `eslint-config-next` > `eslint-import-resolver-typescript` | 11.0.8   |

The fix is a major version outside the range the resolver allows. ESLint only
receives patterns from this repository, so the exposure is negligible. The
finding stays visible in the audit output; it is not suppressed.

## Supply-chain boundary

- CI installs from the frozen lockfile.
- Packages allowed to run build scripts are listed in `pnpm-workspace.yaml`.
- No dependency override is active.
