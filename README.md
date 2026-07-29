# QueueForge

QueueForge is a deterministic discrete-event simulation of a takeaway restaurant. Phase 3 adds browser-local scenario/run persistence, deterministic replay verification, same-workload strategy comparison, and explicit exports while keeping the framework-independent engine as the sole authority over simulation correctness.

The same validated scenario, seed, workload plan, strategy, and engine version produce the same ordered operational events, final domain state, and metrics.

## What is implemented

- Pure TypeScript simulation package with no runtime dependencies
- Seeded exponential arrivals and immutable workload plans
- Independent random streams for arrivals, complexity, service variation, and patience
- Stable priority scheduling by timestamp, event precedence, and insertion sequence
- Customer, order, resource, and simulation state transitions
- FIFO ordering and pickup queues
- FIFO kitchen scheduling
- Shortest Estimated Processing Time kitchen scheduling with maximum-wait ageing
- Pre-order abandonment with safe stale patience events
- Worker-friendly `start`, `pause`, `resume`, `step`, `advance`, `stop`, and `reset` controls
- Event-derived waits, throughput, abandonment, utilisation, queue-area, fairness, and bottleneck-candidate metrics
- Event-count and simulated-time safety termination
- Workload, event, operational-event, and final-state digests
- Same-workload strategy comparison
- Next.js App Router landing page and responsive simulation workspace
- Three deeply immutable presets plus an editable, serialisable custom draft model
- Friendly UI validation followed by authoritative public engine validation
- Explicit selected-draft versus active-Worker configuration
- Dedicated browser Web Worker with a versioned, runtime-validated protocol
- Incremental event delivery and immutable snapshot projection
- Main-thread playback cadence with single-flight bounded advances
- Capped queue/entity previews and actual customer-state projections
- Capped 160-sample presentation history with an accessible SVG queue chart
- Capped recent-event timeline with stable category filtering
- Expanded authoritative terminal metrics and deterministic digests
- Versioned native IndexedDB repository for up to 30 scenarios and 50 terminal runs
- Browser-local scenario library with rename, duplicate, delete, load, compare, and JSON export actions
- Idempotent saved-run records with complete/partial semantics and JSON/CSV exports
- Deterministic replay eligibility and authoritative digest/metric verification
- Separate comparison Worker that executes FIFO and SEPT-with-ageing against one workload
- Atomic two-record comparison persistence and responsive side-by-side metric reporting
- Node.js demonstration harness and automated CI

## Requirements

- Node.js 22 or newer
- pnpm 11.9.0

## Run it

```bash
pnpm install
pnpm check
pnpm harness
pnpm dev
```

The harness generates one workload, executes both kitchen strategies against it, and prints compact JSON summaries with the shared workload digest.

`pnpm dev` builds the framework-independent engine and starts the web application. Open `/` for the product introduction, `/simulate` for the preset/custom workspace, `/compare` for shared-workload strategy execution, or `/library` for browser-local records. Saved run details use `/runs/[runRecordId]`. The production browser paths are available through `pnpm e2e` after `pnpm build` and installing Playwright Chromium.

## Package API

```ts
import {
  DEFAULT_SCENARIO,
  compareStrategies,
  createSimulation,
  generateWorkload,
} from "@queueforge/sim-core";

const workload = generateWorkload(DEFAULT_SCENARIO);
const simulation = createSimulation(DEFAULT_SCENARIO, workload, "SEPT_AGING");

simulation.start();
simulation.advance(50);
simulation.pause();
simulation.step();
simulation.resume();

const summary = simulation.runToCompletion();
const comparison = compareStrategies(DEFAULT_SCENARIO, workload);
```

`advance()` is deliberately synchronous and bounded. The simulation Web Worker adapter decides how often to call it; browser timers and playback speed never affect simulated timestamps or strategy decisions.

## Browser scenario model

The `/simulate` route has two explicit sources:

- **Preset** keeps Steady Lunch, Lunch Rush, and Understaffed Kitchen immutable.
- **Custom** starts from QueueForge defaults or a copied preset and stores partially entered user-facing values in a UI-only `ScenarioDraft`.

Custom durations are entered as labelled simulated minutes or seconds. `draftToScenario` converts them to safe integer milliseconds only after friendly field and range validation. The resulting configuration must also pass `validateScenario(config, "public")`; the Worker validates it independently once more before workload generation.

Editing a draft or switching source never alters an active run. Initialisation is a deliberate replacement action. The active configuration panel retains a read-only clone of the exact accepted submission and stays tied to that Worker run.

Live queue maxima and the SVG chart come from at most 160 accepted snapshot samples. Queue previews show at most five entities per stage. The recent event window retains at most 80 events and filters that bounded window without mutating it. These are transient presentation projections, not persisted authoritative analytics.

## Browser-local persistence and replay

The `queueforge` IndexedDB database currently uses schema version `1` with `scenarios` and `runs` stores. Opening is lazy and client-only. Repository interfaces isolate React from raw IndexedDB and allow the same semantics to be exercised with an in-memory test double.

Saved scenarios contain only a validated, defensively cloned configuration, its recalculated digest, version, identity, and timestamps. Saved runs contain the exact accepted configuration and authoritative terminal `SimulationSummary`; workloads, domain-event histories, presentation projections, and React state are deliberately excluded. Capacity failures never silently delete older records.

Replay is explicit. `/simulate?replay=…` loads an eligible complete current-engine record into the workspace without initialising it. The existing simulation Worker then executes the saved configuration. Verification compares the workload, operational-event and final-state digests, processed event count, simulated duration, termination, and canonical raw metrics. Results are reported as `VERIFIED`, `MISMATCH`, `INCOMPATIBLE`, or `NOT_COMPLETED`.

JSON exports use versioned readable envelopes. CSV exports use stable headers, raw milliseconds/ratios, RFC 4180 escaping, and spreadsheet-formula protection. Exports are capped at 2 MB, downloaded through a short-lived object URL, and never uploaded or imported.

## Strategy comparison

`/compare` sends a validated preset, custom draft, or copied saved scenario to a separate comparison Worker. That Worker generates one immutable workload and runs FIFO and SEPT-with-ageing independently with `compareStrategies`. Both summaries must report the same workload digest. The interface shows raw side-by-side metrics and differences without declaring a winner. Saving a comparison preflights capacity and writes both run records atomically under one group identity.

## Repository layout

```text
apps/
  web/           Next.js UI, worker protocol, runtime adapter, and browser tests
packages/
  sim-core/      Framework-independent engine
  sim-testkit/   Node harness and fixture helpers
docs/
  architecture.md
  methodology.md
  web-worker-architecture.md
```

## Verification

The test suite is strictly typechecked with a dedicated no-emit TypeScript configuration and uses deterministic fixtures with independent hand-calculated metric expectations. It covers state-transition rejection, queue ordering, ageing, abandonment, equal-time precedence, pause/step/resume equivalence, batch-size independence, bounds, imported-workload integrity, reset determinism, custom draft conversion, UI validation, bounded projections, filters, chart geometry, terminal summaries, and real-Worker preset/custom browser paths.

QueueForge uses synthetic assumptions for engineering education and demonstration. It does not predict real restaurant performance or recommend real staffing.

The current product has no record import, authentication, server database, remote simulation API, server-side simulation, cloud synchronisation, sharing, external analytics, or deployment. Browser-local records disappear when site data is cleared and do not sync between browsers or profiles.

No advertisers or external services receive local library data. Explicit downloads may contain the synthetic scenarios created by the user.
