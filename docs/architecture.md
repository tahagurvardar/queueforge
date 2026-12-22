# Architecture

## Parts

```mermaid
flowchart TB
  subgraph web["apps/web"]
    PAGES["Pages and components"]
    ENGINEW["engine.worker<br/>runs and experiments"]
    V1W["simulation.worker, comparison.worker<br/>version 1"]
    STUDIO[("IndexedDB queueforge-studio")]
    OLD[("IndexedDB queueforge<br/>version 1")]
  end
  subgraph server["apps/server"]
    API["API process"]
    WORKER["Worker process"]
    THREAD["Simulation thread"]
    SQLITE[("SQLite")]
  end
  CLIENT["packages/api-client"]
  CORE["packages/sim-core"]

  PAGES --> ENGINEW --> CORE
  PAGES --> V1W --> CORE
  PAGES <--> STUDIO
  PAGES <--> OLD
  PAGES --> CLIENT --> API
  API <--> SQLITE
  WORKER <--> SQLITE
  WORKER --> THREAD --> CORE
```

Rules that keep the parts apart:

- `sim-core` imports nothing: no React, no Node.js, no browser interface. It is
  the only code that simulates, calculates statistics or decides whether a
  scenario or an exported file is valid.
- Pages never simulate on the main thread.
- The service is optional. No page contacts it before the user connects.
- Data from outside is checked where it enters: files, HTTP bodies, messages from
  Web Workers and records read from storage.

## Two engines

| Engine | Scenario format | Purpose                                                                         |
| ------ | --------------- | ------------------------------------------------------------------------------- |
| 1.0.1  | 1               | Restaurant with three fixed stages. Frozen, so that saved runs can be replayed. |
| 2.0.0  | 2               | One to eight stages with their own servers, service times and queue rule.       |

A saved run is only replayed by the engine that produced it. A version 1
scenario can be converted into a version 2 scenario; the saved record stays as it
is. On identical demand both engines give every customer the same times. Demand
that engine 2 generates itself differs, because it draws random numbers
differently.

## Determinism

Simulated time is a whole number of milliseconds. The engine never reads the
clock. The event queue orders by time, then by a fixed precedence, then by order
of insertion: completions come before arrivals, and both before lost patience.

The seed feeds separate random streams for arrivals, types, service times and
patience. The workload is generated before the run, and queue rules use no random
numbers. Variants of an experiment therefore meet the same customers.

Digests (`qf-…`, FNV-1a over canonical JSON) detect accidental differences. They
are not signatures and give no protection against forgery.

Engine 1 uses `Math.log`, whose last digits may differ between browsers. Equal
results across browsers are tested for it, not guaranteed. Engine 2 and the
statistics calculate logarithms and quantiles from operations with exactly one
correct IEEE 754 result, and a lint rule keeps other `Math` functions out.

Digests of 28 version 1 runs and of the version 2 templates are stored in the
tests. A change that alters one needs a new engine version.

Both engines check their own state while running: nothing is lost or counted
twice, queues and servers match, and every transition is allowed. A violation
ends the run with an error instead of a wrong result.

## A run in the studio

The Web Worker calculates the whole run at once and returns the result and all
events. Playback then moves a position through these events; it changes only what
is shown. Runs with more than 150,000 events give results without playback.

## An experiment

`runExperiment` in `sim-core` runs the variants replication by replication and
reports each one. The browser runs it in a Web Worker, the service in a thread. A
report is a function of the replications alone, so an import is recalculated
instead of trusted.

## The service

The API and the workers are separate processes that share only the database.
[api.md](api.md) explains leases, fences and retries. In short:

- the API validates, stores and answers, and never simulates;
- a worker claims a job in one transaction and runs it in a thread, so that its
  heartbeat continues during calculations;
- every write of a worker checks the number of its claim;
- SQLite runs in WAL mode with full synchronisation. `Store` is the interface that
  another database would implement.

## Storage in the browser

Version 2 has its own database, `queueforge-studio`. Raising the version of the
version 1 database would lock version 1 out of its data after a rollback. A
record that cannot be read is shown as such, can be exported or deleted, and
does not hide the others.

The version 1 workspaces remain at `/v1/simulate` and `/v1/compare`. They are
described in [web-worker-architecture.md](web-worker-architecture.md).

## Security boundary

The server of the pages only renders them. It has no API, no storage and no
secret, and the pages load nothing from other origins. The service has no
login. It accepts loopback addresses, known host names, exact page origins and
JSON bodies only, which keeps other websites and other machines out, but not
other programs on the same computer. Public builds leave the service out of their
Content Security Policy.
