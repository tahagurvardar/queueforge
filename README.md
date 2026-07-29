# QueueForge

QueueForge is a deterministic discrete-event operations laboratory for a
synthetic takeaway restaurant. It makes queue behavior visible, compares FIFO
with SEPT-with-ageing against the same workload, and verifies that saved runs
can be reproduced exactly.

The project is an engineering demonstration, not a restaurant forecast or
staffing recommendation.

## Live demo

Explore the production application at
[queueforge-five.vercel.app](https://queueforge-five.vercel.app).

QueueForge keeps scenarios and runs in the current browser. The live demo does
not provide accounts, cloud persistence, or shared record URLs.

| Landing                                                         | Simulation                                                                         |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| ![QueueForge landing page](docs/assets/screenshots/landing.png) | ![QueueForge terminal simulation](docs/assets/screenshots/simulation-terminal.png) |

| Comparison                                                          | Local library                                                                  |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| ![FIFO and SEPT comparison](docs/assets/screenshots/comparison.png) | ![Browser-local scenario and run library](docs/assets/screenshots/library.png) |

## What QueueForge demonstrates

- A pure TypeScript simulation engine with no runtime dependencies.
- Seeded workload generation and independent deterministic random streams.
- Stable scheduling by timestamp, event precedence, and insertion sequence.
- FIFO and SEPT-with-ageing kitchen strategies.
- A dedicated simulation Worker with start, pause, step, resume, stop, and
  reset controls.
- A separate comparison Worker that gives both strategies the same immutable
  workload.
- Preset and validated custom scenarios with explicit draft/active separation.
- Bounded live queue projections, customer flow, SVG history, event filters,
  and terminal metrics.
- Browser-local IndexedDB records with defensive validation and explicit limits.
- Deterministic replay verification across engine, workload, operational events,
  final state, termination, duration, event count, and complete raw metrics.
- Atomic two-record comparison saving.
- Versioned JSON and formula-safe CSV downloads.
- Branded failure handling, metadata, security headers, and release automation.

## Why deterministic discrete-event simulation?

QueueForge advances from one scheduled operational event to the next. Wall-clock
speed controls only how quickly the browser requests bounded batches; it does
not affect simulated timestamps or decisions.

For one validated scenario, seed, workload, strategy, and engine version, the
same run produces the same ordered operational events, final state, and metrics.
That makes regressions inspectable and strategy comparisons fair.

## Architecture

```mermaid
flowchart LR
  UI["Next.js presentation<br/>drafts, controls, bounded projections"]
  SIMW["Simulation Worker"]
  COMPW["Comparison Worker"]
  CORE["sim-core<br/>sole simulation authority"]
  IDB["IndexedDB<br/>validated scenarios + summaries"]
  EXPORT["Explicit JSON / CSV downloads"]

  UI -->|"versioned commands"| SIMW
  UI -->|"comparison job"| COMPW
  SIMW --> CORE
  COMPW --> CORE
  SIMW -->|"immutable snapshots + events"| UI
  COMPW -->|"same-workload summaries"| UI
  UI <--> IDB
  UI --> EXPORT
```

`packages/sim-core` owns simulated time, workload generation, state machines,
scheduling, events, digests, and metrics. React never executes simulation
semantics. The main thread owns only editable drafts, lifecycle intent, bounded
presentation state, browser-local persistence actions, and rendering.

The simulation Worker owns one interactive run. The comparison Worker generates
one workload and runs FIFO and SEPT-with-ageing independently. IndexedDB stores
only validated configurations and terminal summaries—never workloads, event
streams, projection histories, active simulations, or React state.

See [architecture](docs/architecture.md),
[methodology](docs/methodology.md), and
[Worker architecture](docs/web-worker-architecture.md). Dependency findings and
the release decision are recorded in the
[dependency audit](docs/dependency-audit.md).

## Efficiency and fairness

QueueForge reports raw outcomes rather than declaring a winner. SEPT can reduce
some waits by preferring short estimated preparation times, while ageing limits
indefinite delay for older orders. FIFO preserves arrival order. Throughput,
abandonment, waits, queue lengths, utilization, and complexity-group results can
move in different directions; there is no universal score.

## Routes

| Route                 | Purpose                                            |
| --------------------- | -------------------------------------------------- |
| `/`                   | Product and model introduction                     |
| `/simulate`           | Preset/custom interactive simulation and replay    |
| `/compare`            | Same-workload FIFO versus SEPT-with-ageing         |
| `/library`            | Browser-local scenarios and terminal run summaries |
| `/runs/[runRecordId]` | No-index detail view for one local record          |

Query parameters containing local record identifiers are validated and are not
public share links.

## Local development

Requirements:

- Node.js 22 or newer
- pnpm 11.9.0

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Open `http://localhost:3000`. `NEXT_PUBLIC_APP_URL` is optional locally; copy
`.env.example` only when testing canonical metadata.

## Verification

Focused commands remain available:

```bash
pnpm check
pnpm harness
pnpm e2e
pnpm e2e:compat
pnpm test:a11y
```

The complete non-deployment release gate is:

```bash
pnpm release:check
```

It runs formatting, lint, strict typechecking, engine/web tests, the production
build, deterministic harness, Chromium regression, Firefox/WebKit compatibility,
accessibility scans, and repository hygiene without repeating the expensive
suites through `pnpm check`.

Portfolio screenshots are deterministic and intentionally separate from normal
CI:

```bash
pnpm screenshots
```

## Technology

- TypeScript
- Next.js App Router and React
- Dedicated module Web Workers
- Native IndexedDB
- Vitest and Testing Library
- Playwright with Chromium, Firefox, and WebKit
- axe-core browser accessibility analysis
- GitHub Actions

No charting, state-management, database, analytics, font, authentication, or
cloud-storage library is used.

## Version boundaries

| Concept                        | Version                                   |
| ------------------------------ | ----------------------------------------- |
| QueueForge application release | `1.0.0`                                   |
| Deterministic engine           | `1.0.1`                                   |
| IndexedDB schema               | `1`                                       |
| Scenario/run records           | `1`                                       |
| Export envelopes               | `1`                                       |
| Worker protocols               | independently versioned in their adapters |

These values intentionally describe different compatibility boundaries.

## Security, privacy, and storage

QueueForge has no accounts, server database, external analytics, advertising,
remote simulation API, or cloud synchronization. Security headers restrict
framing, capabilities, referrers, content types, and origins while retaining the
narrow inline-script/style allowances Next.js production hydration requires.

Scenarios and summaries exist only in the same browser profile. Clearing site
data removes them; private mode and quotas may behave differently. The deployed
site must still load before local records can be used—QueueForge is not a PWA or
offline-first application. JSON/CSV downloads are the only manual backups and
import is unavailable in `1.0.0`.

Exports leave the application boundary and must be handled like ordinary local
files. See [SECURITY.md](SECURITY.md).

## Repository

```text
apps/web/             Next.js UI, Workers, persistence, and browser tests
packages/sim-core/    Framework-independent deterministic engine
packages/sim-testkit/ Node harness
docs/                 Architecture, methodology, deployment, and release notes
scripts/              Release-candidate repository checks
```

## Deployment readiness

The Vercel Hobby-compatible monorepo workflow is documented in
[docs/deployment.md](docs/deployment.md). This release-candidate task does not
link or deploy a Vercel project.

## Licence

MIT © 2026 Taha Gürvardar. See [LICENSE](LICENSE).
