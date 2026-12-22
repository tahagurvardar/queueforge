# Architecture decisions

Each entry names the decision, the reason and what was rejected.

## 1. Keep the engine and freeze its output first

The version 1 engine was correct in a sweep of 400 random scenarios, but its
consistency checks searched every queue after every event. Digests of its output
were stored before the first change. Then the searches were replaced by indexes,
with every digest unchanged.

Rejected: a new engine, because nothing was wrong with the results; removing the
checks, because they turn silent errors into visible ones.

## 2. A second engine instead of new names

Warehouses and computing pipelines are not restaurants with other labels. Engine
2 has one to eight stages with their own servers, service times and queue rules.
Engine 1 stays frozen beside it for old records.

Rejected: free process graphs with branches. They need a graph editor and are a
much larger product.

## 3. Repeat before adding infrastructure

Version 1 compared two strategies on one seed. In a calm restaurant 35 of 40
seeds showed no difference at all, and three pointed the wrong way. Experiments
with paired replications and intervals fixed this first, in the browser, without
any server.

## 4. The browser stays complete

The measurements did not justify a server for computing power: 200 replications
of two variants take 3.5 seconds in the browser. The service exists for what a
page cannot do, which is to keep history outside the browser profile and to
finish long work after the tab is closed. It is therefore optional, and pages do
not contact it on their own.

## 5. API, workers and SQLite

Two kinds of processes share one SQLite file in WAL mode.

| Rejected                                    | Reason                                                                                         |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Redis with a job library                    | A second system to operate, and results would still need a database                            |
| PostgreSQL                                  | Right for several machines, too much for one laptop. The `Store` interface keeps the way open. |
| A workflow server                           | Far too heavy for this task                                                                    |
| Simulating in the API process               | Calculations would block requests                                                              |
| Simulating on the main thread of the worker | Calculations would block the heartbeat, and a healthy worker would lose its job                |

SQLite allows one writer at a time. Move to PostgreSQL when workers must run on
several machines.

## 6. At least once, with results that make repetition harmless

A worker can die after calculating and before storing. No lease protocol prevents
that. Each replication is therefore deterministic and stored under its number.
Repeating it changes nothing, and a different result for it is an error that
stops the job.

## 7. Portable arithmetic

The first comparison of reports between Node.js and the browsers failed in the
last digit of the intervals. The cause was `Math.log` and `Math.exp`, whose
precision JavaScript leaves open. Engine 2 and the statistics calculate them from
basic operations, and a lint rule prevents a relapse.

Rejected: rounding before the comparison, which would only have hidden it.

## 8. Loopback only instead of a login

A login for one user on one machine would add risk without a benefit. The server
refuses every address that is not loopback. What a public service would need is
listed in [deployment.md](deployment.md).

## 9. A separate browser database

Raising the version of the version 1 database would have locked version 1 out
after a rollback. Version 2 uses its own database and reads the old one.

## 10. Plain CSS and own charts

The interface uses CSS variables, native controls and about 300 lines of SVG
charts. A component or chart library would have been larger than the need.
