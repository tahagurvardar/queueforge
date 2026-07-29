# Simulation engine architecture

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

No changes to scheduling, engine version, or simulated-time semantics were required. See [Web Worker architecture](./web-worker-architecture.md) for the browser boundaries.
