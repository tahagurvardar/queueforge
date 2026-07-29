# Phase 2 web and worker architecture

## Current routes and scope

`apps/web` is a Next.js App Router application with two routes:

- `/` explains the deterministic model, FIFO and SEPT-with-ageing, the synthetic-data disclaimer, and the current product boundary.
- `/simulate` provides preset/custom configuration, lifecycle controls, detailed pipeline and customer-flow projections, bounded queue history, a filtered recent-event window, and authoritative terminal metrics.

Phase 2 does not provide persistence, saved scenarios or runs, replay, comparison execution, import/export, accounts, databases, remote simulation APIs, server simulation, sharing, external analytics, or deployment. The public experience is synthetic and non-predictive.

## Scenario sources and validation

Preset mode retains three deeply immutable, publicly validated scenarios. Custom mode uses a serialisable UI-specific `ScenarioDraft`, so blank and partially entered values never masquerade as a `ScenarioConfig`.

Pure conversion functions translate between scenarios and drafts. User-facing minutes and seconds convert to safe integer milliseconds only during construction. Friendly validation maps errors to fields and checks probability totals and ranges; successful construction must then pass `validateScenario(config, "public")`. The Worker independently runs the same authoritative public validation before generating a workload.

Source selection and custom drafts are main-thread presentation state. They cannot alter a Worker run. Initialisation sends a defensive clone as a deliberate replacement command, stops playback, clears pending progression, and retains a separate read-only clone only after the correlated `INITIALISED` response is accepted.

FIFO submissions ignore the hidden SEPT-ageing draft value and use the validated QueueForge default threshold; switching back to SEPT restores the editable draft value. If replacement validation fails, the controller restores the previous accepted run identity and clearly reports that the latest valid projection remains active.

## Trust boundary

The browser Web Worker is the only owner of the authoritative `Simulation` instance. The main React thread never generates an authoritative workload and never reconstructs domain transitions.

Initialisation crosses the worker boundary with a serialisable scenario. The worker validates it with the `public` profile, generates the seeded workload, creates the simulation, and returns the run ID, workload digest, engine version, immutable initial snapshot, and initial domain events.

There is no server simulation, API route, WebSocket, Server-Sent Event stream, or persistence layer.

## Versioned protocol

Every command includes protocol version `1`, a bounded command ID, and an explicit command type. Commands acting on an initialised run also include its `runId`. `ADVANCE` accepts only an integer batch between 1 and 50.

The current command set is `INITIALISE`, `START`, `PAUSE`, `RESUME`, `STEP`, `ADVANCE`, `STOP`, `RESET`, `GET_SNAPSHOT`, and `DISPOSE`. Each valid command returns a correlated acknowledgement, projection, disposal result, protocol error, or engine error.

The boundary performs runtime checks before dispatch. It rejects malformed objects, unknown versions or commands, missing payloads, invalid batch sizes, commands before initialisation, and stale run IDs. The engine remains responsible for validating lifecycle transitions and scenarios; failures return typed, serialisable error responses rather than mutable engine details.

The protocol implementation is independent of React. `createSimulationWorkerRuntime(sendMessage)` can be exercised directly in tests, while `src/workers/simulation.worker.ts` contains only the real `self.onmessage` bridge.

## Incremental event delivery

The worker tracks the last authoritative domain-event sequence already delivered. Responses after progression include only events with newer sequences and an immutable current snapshot. Each response carries the next chunk of at most 256 new events plus a `hasMoreEvents` marker. The controller requests bounded snapshot chunks until the backlog is drained, so a large burst cannot skip sequence numbers. The visible React timeline retains at most 80.

The complete event history remains inside the worker-owned simulation. Snapshot arrays and entities are treated as immutable projections.

The UI derives a presentation-only history from accepted snapshots. Samples are monotonic, duplicate-suppressed, and capped at 160. Reinitialisation and reset clear them. The dependency-light SVG chart uses only this bounded history, includes a textual summary and line-style labels, and safely handles empty, singleton, all-zero, large, and narrow layouts. It is explicitly not persisted authoritative analytics.

Queue previews retain at most five entities per stage and expose the overflow count. The recent React timeline retains at most 80 events. Customer, ordering, kitchen, pickup, and lifecycle filters preserve source ordering and never mutate or delete the retained window.

`ResourceBecameIdle` is classified as Lifecycle because the event spans all three resource types; its `resourceType` payload remains visible as event detail.

## Main-thread controller

`useSimulationWorker` owns Worker creation, command identifiers, current run identity, reducer state, the recent event window, bounded projection history, errors, and cleanup. Each response must match a still-pending command ID, expected response type, action, and run identity before it can update React state. Duplicate, delayed, superseded-run, reset-invalidated, and disposed-Worker responses are ignored.

Browser timers influence presentation cadence only. Three speeds vary the delay between commands and the bounded `ADVANCE` size. The controller permits only one `ADVANCE` in flight, waits for its response, and cancels scheduling when paused, complete, stopped, failed, reset, or unmounted. Changing speed cannot change simulated timestamps, workload generation, queue decisions, metrics, or digests.

Worker construction and runtime failures stop playback, preserve the latest valid projection, show a concise user-facing error, and offer Worker recreation. Unmount terminates the Worker and clears pending timers through React effect cleanup.

## Development and verification

From the repository root:

```text
pnpm dev
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm check
pnpm harness
pnpm e2e
```

`pnpm check` covers all non-browser Phase 1 and Phase 2 checks. `pnpm e2e` runs bounded preset, deterministic custom, invalid-form, and responsive Chromium paths against the production application after a build.
