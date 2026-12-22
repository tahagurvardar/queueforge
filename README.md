# QueueForge

QueueForge simulates how work waits. You describe a process as a line of stages,
for example picking, packing and dispatch in a warehouse, and see where queues
build up, who waits and what a change would do. Every run can be repeated
exactly, and every comparison says how certain it is.

It works completely in the browser. An optional service on your own computer
adds durable history and long experiments that survive a closed tab.

All demand is synthetic. QueueForge is an engineering project. It does not
predict a real business and does not recommend real staffing.

![The studio with a warehouse run: three stages, their servers and queues, and the results](docs/assets/screenshots/studio.png)

| Experiment result                                                                                     | Scenario builder                                                                         |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| ![Differences between two variants with confidence intervals](docs/assets/screenshots/experiment.png) | ![A manufacturing scenario in the builder](docs/assets/screenshots/scenario-builder.png) |

Version 1.0.0 is public at
[queueforge-five.vercel.app](https://queueforge-five.vercel.app). This branch
holds version 2.0.0, which is **not deployed**.

## Features

| Feature                                                                               | Browser only                 | With the local service                              |
| ------------------------------------------------------------------------------------- | ---------------------------- | --------------------------------------------------- |
| Simulate one to eight stages, each with its own servers, service times and queue rule | Yes                          | Yes                                                 |
| Five templates: restaurant, customer service, warehouse, manufacturing, computing     | Yes                          | Yes                                                 |
| Play a run back, step through it, jump to any moment                                  | Yes                          | Uses the browser                                    |
| Experiments with up to 6 variants and 500 replications                                | Yes                          | Yes                                                 |
| Confidence intervals and paired comparisons                                           | Yes                          | Yes, with the same digits                           |
| Save scenarios, runs and experiments                                                  | IndexedDB, this browser only | SQLite, experiments. Scenarios through the API only |
| Import and export as JSON, export as CSV                                              | Yes                          | JSON                                                |
| Continue after the tab is closed                                                      | No                           | Yes                                                 |
| Continue after a crash                                                                | No                           | Yes, from the last stored replication               |
| Open, replay and export records of version 1                                          | Yes                          | No                                                  |

There are no accounts, no shared links and no analytics.

## Start

Requirements: Node.js 24 and pnpm 11.9.0.

```sh
pnpm install --frozen-lockfile
pnpm dev                 # http://127.0.0.1:3000
```

With the service, in two terminals:

```sh
pnpm build && pnpm server                  # API on 127.0.0.1:4310 and one worker
pnpm --filter @queueforge/web start        # then connect on the Jobs page
```

[docs/operations.md](docs/operations.md) covers settings, backups and problems.

## Architecture

```mermaid
flowchart LR
  subgraph browser["Browser"]
    UI["React pages"]
    WW["Web Workers"]
    IDB[("IndexedDB")]
  end
  subgraph local["Optional, 127.0.0.1 only"]
    API["API process"]
    DB[("SQLite")]
    W["Worker processes"]
    T["One thread per job"]
  end
  CORE["sim-core<br/>engine and statistics"]

  UI --> WW
  UI <--> IDB
  UI -. "HTTP, after you connect" .-> API
  API <--> DB
  W <--> DB
  W --> T
  WW --> CORE
  T --> CORE
```

`packages/sim-core` has no dependencies and is the only place that simulates or
calculates statistics. The browser and the service run the same code.

| Path                   | Content                                            |
| ---------------------- | -------------------------------------------------- |
| `packages/sim-core`    | Both engines, experiments, statistics, file format |
| `packages/api-client`  | Types and client of the HTTP API                   |
| `packages/sim-testkit` | Command line harness and engine benchmark          |
| `apps/web`             | Next.js pages, Web Workers, browser storage        |
| `apps/server`          | API, worker, SQLite store, backup and restore      |

More: [architecture](docs/architecture.md), [decisions](docs/decisions.md),
[case study](docs/case-study.md).

## Engine

The engine is a discrete-event simulation. It jumps from one event to the next
and never reads the clock of the computer. Events with the same time have a fixed
order, and arrivals, types, service times and patience come from separate seeded
random streams. The same scenario therefore gives the same run, down to a digest
of every event.

Engine 2 also avoids `Math.log` and similar functions, whose last digits differ
between browsers. Tests compare whole experiment reports between Node.js,
Chromium, Firefox and WebKit.

Engine 1 is kept unchanged, so that saved runs of version 1 can be replayed.

### Queue rules

| Rule                        | Who is next                     | Effect                                           |
| --------------------------- | ------------------------------- | ------------------------------------------------ |
| First come, first served    | The one waiting longest         | Even waits. Long work holds up short work.       |
| Shortest first, with ageing | The shortest **estimated** work | Often a lower mean wait. Long work waits longer. |
| Priority, with ageing       | The most important type         | Urgent work is fast at the expense of the rest.  |

Work in progress is never interrupted. The ageing limit serves everything that
waited too long first, so nothing waits forever. The rules see estimates and
never the real duration.

### Statistics

- One run is one sample. Experiments repeat every variant with independent
  seeds, and all variants get the same demand in each replication.
- Results are means with Student t confidence intervals. Comparisons use the
  differences within each replication, adjusted for the number of variants.
- An interval that contains zero is called "no clear difference". Fewer than five
  replications give no interval.
- The wait gap between types shows who pays for a queue rule. No overall winner
  is named.

[docs/methodology.md](docs/methodology.md) has the definitions and their limits.

## Reliability of the service

- A worker holds a job through a lease that it renews. When a worker dies, the
  lease expires and another worker continues with the stored replications.
- Each claim has a number. Writes with an old number change nothing, so a worker
  that was replaced cannot damage newer results.
- Submissions carry an idempotency key. Sending one twice creates one job.
- Execution is **at least once**. A replication can be calculated twice, but it
  is stored once. Two different results for it stop the job.

The tests kill real processes, among them four workers in a row during four
jobs, and compare the results with a direct calculation.
[docs/api.md](docs/api.md) describes the 21 routes and the job states.

## Tests

```sh
pnpm test              # unit, component, database, API and crash tests
pnpm e2e               # Chromium, with the real service for the job tests
pnpm e2e:compat        # Firefox and WebKit
pnpm e2e:server        # equal results in Node.js and three browsers
pnpm test:a11y         # axe
pnpm release:check     # all of these, plus audit, lint, types and secret scan
```

The browser suites need `pnpm exec playwright install chromium firefox webkit`
once.

## Benchmarks

Measured on one laptop in normal use: AMD Ryzen 5 5500U, 7.5 GB RAM, Windows 11,
Node.js 24.20.0. Repeat them with `pnpm bench`, `pnpm bench:browser` and
`pnpm bench:service`.

Engine 1.0.1 with all its consistency checks, on an overloaded kitchen with
first come, first served, median:

| Customers | Version 1.0.0           | Now    |
| --------- | ----------------------- | ------ |
| 100       | 47 ms                   | 6.6 ms |
| 300       | 522 ms                  | 22 ms  |
| 600       | 3,791 ms                | 76 ms  |
| 1,000     | not finished after 14 s | 159 ms |
| 2,000     | not finished after 15 s | 695 ms |

| Browser and service                             | Result                                    |
| ----------------------------------------------- | ----------------------------------------- |
| Playback at the highest speed                   | 60 frames per second, slowest frame 25 ms |
| 200 replications of two variants in the browser | 3.5 s, no blocked frame over 50 ms        |
| Service with 1, 2 and 4 jobs at a time          | 38, 57 and 78 replications per second     |
| 60 submissions at once, limit 20                | 20 accepted and finished, 40 refused      |
| Worker memory over 60 jobs                      | 84 to 89 MB                               |

## Security and deployment limits

- The service has **no login**. It listens on loopback addresses only and refuses
  to start with any other. Do not make it public. Every program on the same
  computer can use it.
- The pages need a host for Next.js, because some are rendered per request. They
  store nothing there. The worker cannot run in functions with a
  time limit, such as Vercel Functions.
- The Content Security Policy allows inline scripts, because Next.js puts its
  start scripts into static pages.
- Records in the browser belong to one browser profile. Deleting the site data
  deletes them. Exports are the only backup.
- WebKit was tested with the build of Playwright, not with Safari on a Mac or an
  iPhone. No test with a screen reader was made.

See [SECURITY.md](SECURITY.md) and [docs/deployment.md](docs/deployment.md).

## Versions

| Part            | Version                                   |
| --------------- | ----------------------------------------- |
| Application     | 2.0.0                                     |
| Engines         | 2.0.0, and 1.0.1 for records of version 1 |
| Scenario format | 2, and 1 for records of version 1         |
| HTTP API        | v1                                        |

## Licence

MIT © 2026 Taha Gürvardar. See [LICENSE](LICENSE).
