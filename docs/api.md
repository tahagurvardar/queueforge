# Local API

The service is optional. The browser runs every simulation without it. It adds
durable history and long experiments that survive a closed tab.

It is a single-user service for one machine. It has no authentication, listens
on a loopback address only and refuses any other `QUEUEFORGE_HOST`.

```sh
pnpm build
pnpm server        # API on http://127.0.0.1:4310 and one worker process
```

## Routes

The contract version is part of the path. Types are in `packages/api-client`.

| Route                            | Purpose                                                                                      |
| -------------------------------- | -------------------------------------------------------------------------------------------- |
| `GET /health`                    | The process answers.                                                                         |
| `GET /ready`                     | The database answers; also schema version and live workers. 200 does not mean a worker runs. |
| `GET /v1`                        | API version, engine version and limits.                                                      |
| `GET /v1/scenarios`              | Newest first. Query: `limit` (1-100, default 50) and `before`.                               |
| `POST /v1/scenarios`             | Body: `scenario`.                                                                            |
| `GET /v1/metrics`                | Jobs by state, waiting time, lost and failed attempts, live workers, median durations.       |
| `GET /v1/scenarios/:id`          | One scenario with its revision.                                                              |
| `PUT /v1/scenarios/:id`          | Body: `revision`, `scenario`. An outdated revision gives 409.                                |
| `DELETE /v1/scenarios/:id`       | Experiments keep their own copy.                                                             |
| `GET /v1/experiments`            | History, each with its latest job. Paged like scenarios.                                     |
| `POST /v1/experiments`           | Body: `spec`. An identical specification returns the stored experiment with 200.             |
| `GET /v1/experiments/:id`        | One experiment with its specification.                                                       |
| `DELETE /v1/experiments/:id`     | Deletes its jobs and results too. 409 while a job is active.                                 |
| `GET /v1/experiments/:id/export` | Specification, replications and report as one file.                                          |
| `POST /v1/imports`               | Body: an exported experiment file, at most 8 MiB. Page and service share the format.         |
| `POST /v1/experiments/:id/jobs`  | Queues a job. Needs an `Idempotency-Key` header.                                             |
| `GET /v1/jobs`                   | All jobs, newest first. Paged like scenarios.                                                |
| `GET /v1/jobs/:id`               | State and progress.                                                                          |
| `POST /v1/jobs/:id/cancel`       | Cancels a queued job at once and a running one shortly after.                                |
| `GET /v1/jobs/:id/result`        | The replications and their report. 409 until the job has succeeded.                          |
| `GET /v1/jobs/:id/events`        | Every state change with its time.                                                            |

Errors have the form `{ "error": { "code", "message", "details" } }`. An import
can fail with `INVALID_FILE` (not an export, or data that contradicts itself),
`UNSUPPORTED_VERSION` or `INVALID_SCENARIO`.

An import answers 201 when it stores something new: the experiment, or an
imported result for an experiment that already exists. Importing the same file
again stores nothing and answers 200.

An import is recomputed from its replications, so a report cannot contradict its
own data. That does not prove that the replications are genuine. Imported results
are marked `IMPORTED`; run the experiment again to verify them.

## How a job runs

```text
QUEUED -> RUNNING -> SUCCEEDED
   ^         |-----> FAILED      the input cannot succeed
   |         |-----> CANCELLED
   |         |-----> DEAD        all attempts used
   +---------+  lease expired, crash or timeout: wait, then try again
```

- A worker claims a job for a limited time and extends that lease with
  heartbeats. Simulations run in a separate thread, so they cannot delay them.
- Each claim raises the job's fence number. A write with an older number changes
  nothing, so a worker that was replaced cannot overwrite newer work.
- Every finished replication is stored. The next attempt continues from there.
- Execution is **at least once**: a replication can be computed again after a
  crash. Results are deterministic and stored once per replication. A repeated
  result that differs stops the job with `NONDETERMINISTIC_RESULT`.
- If a cancellation is accepted before the job completes, the job ends as
  `CANCELLED`, even when its last replication is already stored.

## Settings

| Variable                        | Default                                       | Meaning                                             |
| ------------------------------- | --------------------------------------------- | --------------------------------------------------- |
| `QUEUEFORGE_PORT`               | 4310                                          | API port                                            |
| `QUEUEFORGE_DATABASE`           | `.data/queueforge.db`                         | Database file, relative to `apps/server`            |
| `QUEUEFORGE_ALLOWED_ORIGINS`    | `http://127.0.0.1:3000,http://localhost:3000` | Pages that may call the API                         |
| `QUEUEFORGE_CONCURRENCY`        | 2                                             | Jobs per worker process                             |
| `QUEUEFORGE_MAX_ACTIVE_JOBS`    | 20                                            | Queued and running jobs                             |
| `QUEUEFORGE_MAX_JOBS`           | 2000                                          | Stored jobs, finished ones included                 |
| `QUEUEFORGE_MAX_EXPERIMENTS`    | 500                                           | Stored experiments                                  |
| `QUEUEFORGE_MAX_SCENARIOS`      | 500                                           | Stored scenarios                                    |
| `QUEUEFORGE_MAX_WORK`           | 10000000                                      | Replications x entities x stages, over all variants |
| `QUEUEFORGE_MAX_BODY_BYTES`     | 8388608                                       | Request size, enough for the largest export         |
| `QUEUEFORGE_LEASE_MS`           | 15000                                         | Time until a silent worker is replaced              |
| `QUEUEFORGE_MAX_ATTEMPTS`       | 3                                             | Attempts per job                                    |
| `QUEUEFORGE_ATTEMPT_TIMEOUT_MS` | 900000                                        | Longest attempt                                     |

`apps/server/src/config.ts` lists the rest. [operations.md](operations.md)
describes starting, stopping, backups and rollback.

## Storage

SQLite in WAL mode through `better-sqlite3`. It was compared with `node:sqlite`,
which was equally fast here (about 3 ms per durable commit); `better-sqlite3` was
chosen because its interface is stable on every supported Node.js version.
Migrations run in one transaction when a process starts. A file from a newer
release is refused and left unchanged.

SQLite allows one writer at a time and one machine. For several machines,
implement the `Store` interface on a database server.
