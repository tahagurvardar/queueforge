# Dependency audit

Audit date: 2026-07-29

## Production

`pnpm audit --prod --audit-level low` reports no known vulnerabilities after
two narrow workspace overrides:

- Next.js pins `postcss 8.4.31`; QueueForge resolves it to patched `8.5.23`.
- Next.js permits `sharp ^0.34.5`; QueueForge resolves it to patched `0.35.0`.

The exact production build and browser suites verify both resolutions. No
unused application runtime dependency was added. `fake-indexeddb` and
`@axe-core/playwright` remain development-only.

## Development

The full audit reports one high-severity `brace-expansion` denial-of-service
advisory through ESLint's `minimatch 3` toolchain. QueueForge supplies only
repository-controlled glob patterns to ESLint, so untrusted application input
cannot reach this path.

There is no compatible direct patch in that dependency branch. A tested
override from `brace-expansion 1` to `5.0.8` breaks `minimatch 3`'s CommonJS API
(`expand is not a function`) and was not retained. The appropriate repair is an
upstream ESLint dependency update, not a forced incompatible override.

## Supply-chain boundary

- The lockfile is installed frozen in CI.
- Package build-script allow-list entries are explicit in
  `pnpm-workspace.yaml`.
- GitHub Actions use explicit major versions with read-only repository
  permissions.
- The Actions runner annotation about v4 actions targeting deprecated Node.js
  20 is an upstream action-runtime notice; jobs run on the configured Node.js 24
  project runtime and it is not a QueueForge product defect.
