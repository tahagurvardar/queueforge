# Version 1 workspaces: Workers and local persistence

This page describes the version 1 workspaces, which version 2 keeps for saved
records. They moved from `/simulate` and `/compare` to `/v1/simulate` and
`/v1/compare`, and old links redirect. For version 2, read
[architecture.md](architecture.md).

## Routes and scope of version 1.0.0

`apps/web` was a Next.js App Router application with five user-facing route shapes:

- `/` explains the deterministic model, FIFO and SEPT-with-ageing, the synthetic-data disclaimer, and the current product boundary.
- `/simulate` provides preset/custom configuration, lifecycle controls, detailed pipeline and customer-flow projections, bounded queue history, a filtered recent-event window, and authoritative terminal metrics.
- `/compare` executes FIFO and SEPT-with-ageing on one shared workload in a separate Worker.
- `/library` lists browser-local scenarios and terminal runs.
- `/runs/[runRecordId]` shows a saved configuration and authoritative summary.

The v1 application provides native browser-local IndexedDB persistence,
explicit replay, and JSON/CSV downloads. It does not provide imports, accounts,
server databases, remote simulation APIs, server simulation, sharing, cloud
sync, external analytics, or offline installation. The public experience is
synthetic and non-predictive.

## Scenario sources and validation

Preset mode retains three deeply immutable, publicly validated scenarios. Custom mode uses a serialisable UI-specific `ScenarioDraft`, so blank and partially entered values never masquerade as a `ScenarioConfig`.

Pure conversion functions translate between scenarios and drafts. User-facing minutes and seconds convert to safe integer milliseconds only during construction. Friendly validation maps errors to fields and checks probability totals and ranges; successful construction must then pass `validateScenario(config, "public")`. The Worker independently runs the same authoritative public validation before generating a workload.

Source selection and custom drafts are main-thread presentation state. They cannot alter a Worker run. Initialisation sends a defensive clone as a deliberate replacement command, stops playback, clears pending progression, and retains a separate read-only clone only after the correlated `INITIALISED` response is accepted.

FIFO submissions ignore the hidden SEPT-ageing draft value and use the validated QueueForge default threshold; switching back to SEPT restores the editable draft value. If replacement validation fails, the controller restores the previous accepted run identity and clearly reports that the latest valid projection remains active.

## Trust boundary

The browser Web Worker is the only owner of the authoritative `Simulation` instance. The main React thread never generates an authoritative workload and never reconstructs domain transitions.

Initialisation crosses the worker boundary with a serialisable scenario. The worker validates it with the `public` profile, generates the seeded workload, creates the simulation, and returns the run ID, workload digest, engine version, immutable initial snapshot, and initial domain events.

There is no server simulation, API route, WebSocket, or Server-Sent Event stream. Persistence is a client-only repository boundary and does not participate in Worker execution.

## Comparison Worker

The comparison Worker has an independent version-1 protocol with bounded command/job identifiers and runtime response validation. A `RUN_COMPARISON` command validates the public scenario, generates one immutable workload, and passes it to both core strategy executions. The response includes the config digest, shared workload digest, engine version, and both authoritative summaries.

The React controller accepts only the response matching its current command and job. Duplicate and stale responses are ignored. Cancellation terminates the Worker and creates a fresh generation, so synchronous engine work cannot leak a late result into the new job. Worker construction/runtime errors are safe and retryable.

## Local repository boundary

The `queueforge` IndexedDB database version `1` has `scenarios` and `runs` stores. Scenario records are indexed by `updatedAt`; run records by `savedAt`, unique `resultKey`, and optional `comparisonGroupId`. Upgrade code only creates missing stores/indexes. Database construction does not open storage during module evaluation or server rendering.

All reads validate record versions, metadata, public configurations, recalculated config digests, terminal summary structure, engine/run/strategy consistency, and comparison identities before returning deep-frozen clones. Unknown future versions and corruption are rejected with safe repository errors.

Limits are 30 scenarios and 50 runs. Capacity is checked before writes and old records are never silently removed. A comparison save prepares and validates both records, checks both idempotency keys and capacity, and inserts both in one read-write transaction. Quota, blocked-open, and transaction failures preserve already loaded UI data and surface concise messages.

The root persistence provider reports checking/available/unavailable states, retained validated lists, refresh/actions, safe errors, and live announcements. An injected memory repository implements the same contract for deterministic tests.

## Replay verification

Loading `/simulate?scenario=…` copies a saved configuration into the custom draft without initialising. Loading `/simulate?replay=…` presents a separate explicit replay action and does not reset the Worker. Only naturally complete, current-engine, current-schema records are eligible.

After the existing simulation Worker reaches terminal completion, replay verification compares workload, operational-event and final-state digests, processed scheduled events, simulated duration, termination, and canonical raw metrics. Lifecycle-only event differences are intentionally excluded through the operational digest. Partial, incompatible, and mismatched results are reported separately.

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
pnpm e2e:compat
pnpm test:a11y
pnpm release:check
```

`pnpm check` preserves the non-browser developer gate. `pnpm e2e` runs the full
Chromium product flow and lifecycle/header regressions. `pnpm e2e:compat` is a
smaller Firefox/WebKit capability smoke. `pnpm test:a11y` scans the important
application states. `pnpm release:check` composes every deterministic
non-deployment gate once.

## Public limits and known boundaries

- At most 30 scenarios and 50 runs are persisted.
- Visible event history is capped at 80; presentation history at 160; queue
  previews at five entities per stage.
- Record and export payloads are capped at 2 MB.
- Workers, timers, database connections, and Blob URLs have explicit cleanup.
- Local-record routes are no-index and are not public share links.
- The production application requires its deployed origin to load; no service
  worker or offline shell exists.
