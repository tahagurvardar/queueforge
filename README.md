# QueueForge

QueueForge is a deterministic discrete-event simulation of a takeaway restaurant. Phase 1 is intentionally engine-only: there is no React application, browser persistence, database, authentication, or server runtime.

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
- Node.js demonstration harness and automated CI

## Requirements

- Node.js 22 or newer
- pnpm 11.9.0

## Run it

```bash
pnpm install
pnpm check
pnpm harness
```

The harness generates one workload, executes both kitchen strategies against it, and prints compact JSON summaries with the shared workload digest.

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

`advance()` is deliberately synchronous and bounded. A later Web Worker adapter can decide how often to call it; browser timers and playback speed never affect simulated timestamps or strategy decisions.

## Repository layout

```text
packages/
  sim-core/      Framework-independent engine
  sim-testkit/   Node harness and fixture helpers
docs/
  architecture.md
  methodology.md
```

## Verification

The test suite is strictly typechecked with a dedicated no-emit TypeScript configuration and uses deterministic fixtures with independent hand-calculated metric expectations. It covers state-transition rejection, queue ordering, ageing, abandonment, equal-time precedence, pause/step/resume equivalence, batch-size independence, bounds, imported-workload integrity, replay-style reset, and multi-seed invariants.

QueueForge uses synthetic assumptions for engineering education and demonstration. It does not predict real restaurant performance or recommend real staffing.
