import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

import Database from "better-sqlite3";

export interface Migration {
  readonly version: number;
  readonly name: string;
  readonly sql: string;
}

/** Released migrations never change. Add a new one instead. */
export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: "initial schema",
    sql: `
      CREATE TABLE scenarios (
        id TEXT PRIMARY KEY,
        revision INTEGER NOT NULL,
        scenario TEXT NOT NULL,
        digest TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      ) STRICT;

      CREATE TABLE experiments (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        replications INTEGER NOT NULL,
        variants INTEGER NOT NULL,
        spec TEXT NOT NULL,
        digest TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL
      ) STRICT;

      CREATE TABLE jobs (
        id TEXT PRIMARY KEY,
        experiment_id TEXT NOT NULL REFERENCES experiments(id) ON DELETE CASCADE,
        idempotency_key TEXT NOT NULL UNIQUE,
        origin TEXT NOT NULL CHECK (origin IN ('COMPUTED', 'IMPORTED')),
        state TEXT NOT NULL CHECK (state IN
          ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'DEAD')),
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL,
        run_after INTEGER NOT NULL,
        fence INTEGER NOT NULL DEFAULT 0,
        lease_owner TEXT,
        lease_expires_at INTEGER,
        cancel_requested INTEGER NOT NULL DEFAULT 0,
        completed INTEGER NOT NULL DEFAULT 0,
        total INTEGER NOT NULL,
        error_code TEXT,
        error_message TEXT,
        created_at INTEGER NOT NULL,
        started_at INTEGER,
        finished_at INTEGER,
        CHECK ((state = 'RUNNING') = (lease_owner IS NOT NULL)),
        CHECK ((state = 'RUNNING') = (lease_expires_at IS NOT NULL)),
        CHECK ((state IN ('QUEUED', 'RUNNING')) = (finished_at IS NULL)),
        CHECK (attempts <= max_attempts)
      ) STRICT;
      CREATE INDEX jobs_by_state ON jobs (state, run_after, id);
      CREATE INDEX jobs_by_experiment ON jobs (experiment_id, id);

      CREATE TABLE replications (
        job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        result TEXT NOT NULL,
        PRIMARY KEY (job_id, position)
      ) STRICT, WITHOUT ROWID;

      CREATE TABLE reports (
        job_id TEXT PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
        report TEXT NOT NULL
      ) STRICT;

      CREATE TABLE job_events (
        id INTEGER PRIMARY KEY,
        job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
        at INTEGER NOT NULL,
        type TEXT NOT NULL,
        detail TEXT NOT NULL
      ) STRICT;
      CREATE INDEX job_events_by_job ON job_events (job_id, id);

      CREATE TABLE workers (
        id TEXT PRIMARY KEY,
        seen_at INTEGER NOT NULL
      ) STRICT;
    `,
  },
];

const LOCK_TIMEOUT_MS = 5_000;

/**
 * The API and the worker may create the file at the same moment. SQLite then
 * refuses the change to WAL at once instead of waiting for the lock.
 */
function enableWal(database: Database.Database): void {
  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  const pause = new Int32Array(new SharedArrayBuffer(4));
  for (;;) {
    try {
      database.pragma("journal_mode = WAL");
      return;
    } catch (error) {
      const isBusy =
        error instanceof Database.SqliteError &&
        error.code.startsWith("SQLITE_BUSY");
      if (!isBusy || Date.now() > deadline) {
        throw error;
      }
      Atomics.wait(pause, 0, 0, 20);
    }
  }
}

/** Refuses damaged files and databases of other programs. Changes nothing. */
function assertOwnFile(database: Database.Database, path: string): void {
  let tables: { readonly name: string }[];
  try {
    tables = database
      .prepare("SELECT name FROM sqlite_schema WHERE type = 'table'")
      .all() as { name: string }[];
  } catch (error) {
    if (
      error instanceof Database.SqliteError &&
      /^SQLITE_(NOTADB|CORRUPT)/.test(error.code)
    ) {
      throw new Error(
        `${path} is damaged or is not a SQLite database. Restore a backup, or set QUEUEFORGE_DATABASE to another path. The file was not changed.`,
      );
    }
    throw error;
  }
  if (tables.length > 0 && schemaVersion(database) === 0) {
    throw new Error(
      `${path} belongs to another program. Set QUEUEFORGE_DATABASE to another path. The file was not changed.`,
    );
  }
}

export function openDatabase(
  path: string,
  migrations: readonly Migration[] = MIGRATIONS,
): Database.Database {
  mkdirSync(dirname(path), { recursive: true });
  const database = new Database(path, { timeout: LOCK_TIMEOUT_MS });
  try {
    assertOwnFile(database, path);
    enableWal(database);
    database.pragma("synchronous = FULL");
    database.pragma("foreign_keys = ON");
    migrate(database, migrations);
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}

export function schemaVersion(database: Database.Database): number {
  return database.pragma("user_version", { simple: true }) as number;
}

/** Runs in one write transaction, so two starting processes cannot collide. */
function migrate(
  database: Database.Database,
  migrations: readonly Migration[],
): void {
  database
    .transaction(() => {
      const current = schemaVersion(database);
      const latest = migrations.at(-1)?.version ?? 0;
      if (current > latest) {
        throw new Error(
          `The database has schema version ${current}, but this release only knows version ${latest}. Use the newer release; the file was not changed.`,
        );
      }
      for (const { version, sql } of migrations) {
        if (version > current) {
          database.exec(sql);
          database.pragma(`user_version = ${version}`);
        }
      }
    })
    .immediate();
}
