# Changelog

## 2.0.0 (not released)

### Added

- Engine 2.0.0 for one to eight serial stages, with three queue rules and
  templates for a restaurant, customer service, a warehouse, manufacturing and a
  computing pipeline.
- Experiments with up to 6 variants and 500 replications, confidence intervals,
  paired comparisons, P95 and P99, and the wait gap between types.
- Operations studio with playback, scenario builder, experiment lab, job
  monitor and a new library.
- Import of exported scenarios, runs and experiments. Imported runs are executed
  again, and imported reports are recalculated.
- Optional local service: HTTP API, worker processes and SQLite, with leases,
  retries, cancellation, idempotent submission, metrics, backup and restore.
- Benchmarks, a secret scan, and CI on Windows and Linux with audits and pinned
  actions.
- Coverage thresholds, worker failure tests and a guard against a slowdown of
  the largest version 1 run.

### Fixed

- An experiment variant without a text `id` is rejected.
- `SerialSimulation.advance` rejects a fraction instead of rounding it up.
- Moderate accessibility findings on the home page and version 1 pages. The
  accessibility gate now fails on them.

### Changed

- The version 1 workspaces moved to `/v1/simulate` and `/v1/compare`. Old links
  redirect. Saved records of version 1 stay readable and replayable.
- Next.js 16.5.3 and Vitest 4. No known vulnerability in any dependency on
  2026-12-22; version 1.0.0 had 22 in production, 5 of them critical.
- The consistency checks of engine 1 are much faster, with unchanged results: 300
  customers take 22 ms instead of 522 ms.

### Fixed

- One half of every saved comparison was reported as a mismatch on replay. The
  records were correct, and existing ones now replay.
- One unreadable record made the whole library unavailable.
- An error while refreshing after a save was hidden by the success message.
- Local servers listened on all network interfaces.
- The format check failed on Windows because of line endings.

## 1.0.0 (2026-07-29)

### Added

- Framework-independent deterministic discrete-event simulation engine.
- Seeded workload generation, stable event precedence, FIFO, and
  SEPT-with-ageing scheduling.
- Dedicated simulation Worker with explicit lifecycle controls and bounded live
  projections.
- Preset and validated custom scenario builder.
- Browser-local IndexedDB scenario and terminal-run library.
- Deterministic replay compatibility and authoritative result verification.
- Dedicated same-workload comparison Worker and atomic comparison persistence.
- Versioned JSON exports and formula-safe CSV exports.
- Production metadata, original identity assets, security headers, branded
  failure states, and release documentation.
- Chromium regression, Firefox/WebKit compatibility, accessibility, lifecycle,
  screenshot, and release-candidate automation.

### Security and privacy

- No account, server persistence, external analytics, advertising, or remote
  simulation API.
- Defensive record validation, bounded storage, correlated Worker protocols,
  CSP-compatible Worker loading, and short-lived Blob download URLs.
