# QueueForge

QueueForge is a deterministic discrete-event simulation of a takeaway restaurant. Phase 2 completes the interactive browser laboratory with preset and bounded custom scenarios while keeping the framework-independent engine as the sole authority over simulation correctness.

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

`pnpm dev` builds the framework-independent engine and starts the web application. Open `/` for the product introduction or `/simulate` for the preset/custom workspace. The production browser paths are available through `pnpm e2e` after `pnpm build` and installing Playwright Chromium.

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

`advance()` is deliberately synchronous and bounded. The Phase 2 Web Worker adapter decides how often to call it; browser timers and playback speed never affect simulated timestamps or strategy decisions.

## Browser scenario model

The `/simulate` route has two explicit sources:

- **Preset** keeps Steady Lunch, Lunch Rush, and Understaffed Kitchen immutable.
- **Custom** starts from QueueForge defaults or a copied preset and stores partially entered user-facing values in a UI-only `ScenarioDraft`.

Custom durations are entered as labelled simulated minutes or seconds. `draftToScenario` converts them to safe integer milliseconds only after friendly field and range validation. The resulting configuration must also pass `validateScenario(config, "public")`; the Worker validates it independently once more before workload generation.

Editing a draft or switching source never alters an active run. Initialisation is a deliberate replacement action. The active configuration panel retains a read-only clone of the exact accepted submission and stays tied to that Worker run.

Live queue maxima and the SVG chart come from at most 160 accepted snapshot samples. Queue previews show at most five entities per stage. The recent event window retains at most 80 events and filters that bounded window without mutating it. These are transient presentation projections, not persisted authoritative analytics.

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

The current product has no persistence, saved scenarios, saved runs, replay, comparison execution in the interface, import/export, authentication, database, remote simulation API, server-side simulation, cloud synchronisation, external analytics, or deployment.
