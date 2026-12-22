# QueueForge v1 architecture

```mermaid
flowchart TB
  React["Next.js / React main thread"]
  SimWorker["Interactive simulation Worker"]
  CompareWorker["Strategy comparison Worker"]
  Core["Framework-independent sim-core"]
  IndexedDB["IndexedDB repository"]
  Downloads["Explicit JSON / CSV downloads"]

  React -->|"validated commands"| SimWorker
  React -->|"validated comparison job"| CompareWorker
  SimWorker --> Core
  CompareWorker --> Core
  SimWorker -->|"bounded immutable projections"| React
  CompareWorker -->|"two authoritative summaries"| React
  React <--> IndexedDB
  React --> Downloads
```

## Boundary

`@queueforge/sim-core` is the authoritative domain package. It imports no React, Next.js, DOM, timer, storage, database, or Node-specific API. The same compiled package can run in Node tests or a browser Web Worker.

The engine has four distinct data layers:

1. A validated, immutable scenario.
2. An immutable workload plan generated before strategy execution.
3. Mutable engine-owned runtime state.
4. Immutable domain events and derived summaries exposed to callers.

Callers receive defensive snapshots and cannot mutate the engine’s maps, queues, entities, or scheduler.

Imported workload entries must use the generated `customer-NNNN` identifier
shape and bounded safe-integer timestamps and service durations. This keeps
derived order identifiers unique and prevents invalid numbers from entering the
scheduler.

## Simulated time and control

Simulation time is an integer millisecond offset beginning at zero. The engine never reads wall-clock time.

- `start()` changes `READY` to `RUNNING`.
- `advance(n)` processes at most `n` scheduled events while running.
- `pause()` prevents `advance()` from processing.
- `step()` processes exactly one scheduled event while paused.
- `resume()` returns to running.
- `stop()` records a partial manual result.
- `reset()` reconstructs the runtime from the same immutable inputs.
- `runToCompletion()` is the Node/test convenience loop.

This separation lets a future worker choose batch and presentation frequency without changing the event stream.

## Event scheduler

The binary heap orders scheduled events by:

1. simulated timestamp;
2. explicit precedence;
3. monotonic insertion sequence.

Service completions precede arrivals and patience expiry at an equal timestamp. Consequently, a station released at the exact patience boundary may begin serving the waiting customer before the expiry event is evaluated. The expiry then becomes a safe stale event.

Operational queues use their own monotonic insertion sequence. FIFO and
equal-estimate SEPT ties therefore preserve actual enqueue order independently
of scheduler activity or locale-sensitive string comparison.

Domain events use a separate monotonic sequence. Their payloads include authoritative queue lengths, waits, service durations, resource busy durations, and relevant entity identifiers.

## Determinism

The workload generator normalises a text or numeric seed to an unsigned 32-bit value and derives four named streams:

- arrivals;
- complexity;
- service;
- patience.

Strategy execution consumes no random values. FIFO and SEPT-with-ageing therefore receive byte-for-byte identical workload content.

The current `qf-…` digest is a canonical JSON plus FNV-1a-64 reproducibility identifier. It is used to detect accidental drift and compare runs; it is not a cryptographic signature and must not be treated as a hostile-input security primitive.

The operational-event digest omits lifecycle-only start, pause, and resume events and canonicalises the remaining event facts. That makes an interrupted run comparable with uninterrupted execution. The full event digest remains available for auditing the exact command history.

### What is guaranteed, and where

Engine 1.x draws arrival gaps with `Math.log`. ECMAScript lets each engine
choose the precision of that function, so equal version 1 results across
browsers are something we test, not something the language guarantees. The tested
environments are Node.js 24 and the pinned Playwright builds of Chromium,
Firefox and WebKit.

Engine 2.x computes its own logarithm from operations that have exactly one
correct IEEE 754 result, and experiment statistics follow the same rule. A lint
rule keeps other `Math` functions out. Its runs are pinned by digest in
`packages/sim-core/test/serial/golden.test.ts`, and `pnpm e2e:server` compares
whole experiment reports between Node.js, Chromium, Firefox and WebKit.

## Two engines

| Engine | Scenario schema | Purpose                                                                                           |
| ------ | --------------- | ------------------------------------------------------------------------------------------------- |
| 1.0.1  | 1               | Restaurant with three fixed stages. Frozen: golden digests pin it, so saved runs stay replayable. |
| 2.0.0  | 2               | One to eight serial stages with their own capacity, service times and queue discipline.           |

A saved run is only replayed by the engine that produced it. A version 1
scenario can be converted into a version 2 scenario, which leaves the saved
record unchanged. On identical demand both engines give every customer the same
times. Demand that version 2 generates itself differs, because it draws random
numbers differently.

Version 2 data must not raise the version of the `queueforge` IndexedDB
database: version 1 could then no longer open it after a rollback.

## Failure and bounds

Validation occurs at both scenario and workload boundaries. Invalid commands and transitions throw typed errors without silently mutating the requested entity transition.

Runs terminate through:

- normal completion;
- manual stop;
- processed-event bound;
- simulated-time bound;
- invariant failure.

Bounded and stopped summaries set `isComplete` to `false`. Busy resources are closed at the terminal timestamp so partial utilisation remains event-auditable.

## Browser adapter and persistence seams

The simulation Web Worker owns one simulation instance and translates validated protocol commands to this narrow API. It rejects stale run IDs and version mismatches outside the core. A separate comparison Worker validates one scenario, generates one workload, and invokes the core comparison API for FIFO and SEPT-with-ageing. Neither authoritative execution path runs on the React main thread.

React owns editable drafts, source selection, bounded presentation history, event filtering, layout, playback presentation settings, and explicit persistence actions. A repository interface separates React from native IndexedDB. The `queueforge` database opens only on the client and stores versioned scenario configurations and terminal summaries, never active simulations, events, workload plans, or presentation history.

Replay reuses the simulation Worker rather than introducing another engine path. Eligibility requires a naturally completed record with the current engine and scenario schema. Verification uses the saved operational facts and canonical metrics while ignoring lifecycle-only pause/resume differences.

No release-hardening change modifies scheduling, engine version, or
simulated-time semantics. See
[Web Worker architecture](./web-worker-architecture.md) for the browser
boundaries.

## Persistence, replay, and export trust boundaries

The `queueforge` IndexedDB schema version is `1`. The `scenarios` store contains
version-1 validated configurations; the `runs` store contains version-1
terminal summaries and exact accepted configurations. Scenario and run limits
are 30 and 50. Unique result keys make duplicate run writes idempotent, while
one read-write transaction saves or rejects both sides of a comparison.

Every read recalculates configuration and result digests, checks record
versions, rejects future or malformed data, and returns a deep-frozen defensive
clone. Neither workloads, domain-event streams, active Worker state, nor bounded
React projections cross the persistence boundary.

Replay is compatible only with naturally completed records using engine
`1.0.1` and the current scenario schema. Verification compares raw canonical
engine version, workload, operational events, final state, termination,
processed scheduled events, duration, and each metric field. Historical records
are never rewritten by replay.

Exports use version-1 envelopes, bounded UTF-8 size, safe filenames, RFC 4180
escaping, and spreadsheet-formula protection that preserves legitimate numeric
values. Blob URLs are revoked immediately after the browser receives the
download action.

## Production boundary

The web application has no server simulation, API route, account, remote
database, analytics origin, external font, or third-party runtime script. The
optional [local service](./api.md) is a separate pair of processes for one user
on one machine. It must not be deployed publicly: it has no authentication. Security headers
deny framing and unused browser capabilities, limit origins to self, and retain
only the inline script/style allowances required by Next.js hydration.

The application release is `1.0.0`; engine `1.0.1`, database schema `1`, record
versions, export versions, and Worker protocol versions are independent
compatibility concepts.
