# Operating the local service

The browser application needs none of this. Read it when you run the optional
API and worker. [api.md](api.md) describes the routes and all settings.

## Start

Requirements: Node.js 24, the tested version, and pnpm 11.9.0. No compiler is needed:
the SQLite package contains its binaries for Windows, macOS and Linux.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm server                                    # API and one worker
pnpm --filter @queueforge/web start            # the pages, in a second terminal
```

Open `http://127.0.0.1:3000/jobs` and connect to the service there. For more
computing power, raise `QUEUEFORGE_CONCURRENCY` or start further workers on the
same machine:

```sh
pnpm --filter @queueforge/server start:api
pnpm --filter @queueforge/server start:worker  # as often as needed
```

All processes must use the same `QUEUEFORGE_DATABASE`.

## Stop

Press Ctrl+C, or send `SIGTERM` on Linux and macOS. The API finishes open
requests. A worker stops its jobs and gives them back, and the next worker
continues from the last stored replication.

A killed process loses no stored data. Its jobs wait until their lease has
expired, 15 seconds by default, and then continue.

## Configure

Settings are environment variables. They are checked at the start, and a wrong
value ends the process with a message. There are no secrets.

## Database and migrations

The database is one SQLite file, by default `apps/server/.data/queueforge.db`.
Each process applies missing migrations when it starts, in one transaction. No
separate command exists. A process refuses to start, and leaves the file
unchanged, when the file

- comes from a newer release;
- belongs to another program;
- is damaged.

Migrations only go forward. Make a backup before every upgrade.

## Backup and restore

```sh
pnpm server:backup ../backups/monday.db
pnpm server:restore ../backups/monday.db
```

- A backup can run while the service works. It is one file, and it is checked
  before the command reports success. Existing files are never overwritten.
- Stop the service before a restore. A restore refuses to run otherwise.
- A restore checks the backup first. It renames the current database to
  `queueforge.db.replaced-<time>` and never deletes it.

Do not copy the database file by hand while the service runs. Recent changes
are in the `-wal` file beside it.

## Rollback

1. Stop the service.
2. Check out and build the earlier release.
3. If the newer release had migrated the database, restore the backup from
   before the upgrade. The earlier release refuses the newer file.
4. Start the service and look at `GET /ready`.

The pages roll back on their own. Version 2 keeps its browser data in a separate
database, `queueforge-studio`, so version 1 can still open its own.

## Observe

| Question                      | Where                                                 |
| ----------------------------- | ----------------------------------------------------- |
| Does the API answer?          | `GET /health`                                         |
| Can it work?                  | `GET /ready`: database, schema version, live workers  |
| How are the jobs doing?       | `GET /v1/metrics` or the Jobs page                    |
| What happened to one job?     | `GET /v1/jobs/:id/events`                             |
| What happened to one request? | Search the log for the `X-Request-Id` of the response |

Each process writes one JSON object per line to its standard output. Logs hold
identifiers, states and durations, never scenario contents.

## Problems

| Sign                            | Meaning and remedy                                                  |
| ------------------------------- | ------------------------------------------------------------------- |
| Jobs stay queued                | No worker is alive. `GET /ready` shows the number.                  |
| 429 on submission               | `QUEUEFORGE_MAX_ACTIVE_JOBS` is reached. Wait for jobs to finish.   |
| Storage limit message           | Delete experiments, which deletes their jobs, or raise the limit.   |
| A job ends as `DEAD`            | All attempts were used. Its events name the cause of each one.      |
| `NONDETERMINISTIC_RESULT`       | A replication gave two results. This is a defect; please report it. |
| The page does not reach the API | The address of the page must be in `QUEUEFORGE_ALLOWED_ORIGINS`.    |
