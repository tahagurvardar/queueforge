import { copyFileSync, existsSync, mkdirSync, renameSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import Database from "better-sqlite3";

import { readConfig } from "./config.js";
import { MIGRATIONS, schemaVersion } from "./database.js";

/** Reads every page of the file. Throws unless it is a sound database of ours. */
function verify(path: string): void {
  if (!existsSync(path)) {
    throw new Error(`${path} does not exist.`);
  }
  let database: Database.Database | undefined;
  try {
    database = new Database(path, { readonly: true, fileMustExist: true });
    const integrity = database.pragma("integrity_check", { simple: true });
    const orphans = database.pragma("foreign_key_check") as unknown[];
    const version = schemaVersion(database);
    const latest = MIGRATIONS.at(-1)?.version ?? 0;
    if (integrity !== "ok" || orphans.length > 0) {
      throw new Error("the integrity check failed");
    }
    if (version < 1 || version > latest) {
      throw new Error(
        `it has schema version ${version}, and this release reads 1 to ${latest}`,
      );
    }
  } catch (error) {
    throw new Error(
      `${path} cannot be used: ${error instanceof Error ? error.message : "unknown error"}.`,
    );
  } finally {
    database?.close();
  }
}

/** Copies the database while the service keeps running, then checks the copy. */
export async function backup(source: string, target: string): Promise<void> {
  if (!existsSync(source)) {
    throw new Error(`${source} does not exist.`);
  }
  if (existsSync(target)) {
    throw new Error(`${target} already exists. Choose another name.`);
  }
  mkdirSync(dirname(target), { recursive: true });
  const database = new Database(source, { fileMustExist: true });
  try {
    await database.backup(target);
  } finally {
    database.close();
  }
  const copy = new Database(target);
  // Without the write-ahead log the backup is one file.
  copy.pragma("journal_mode = DELETE");
  copy.close();
  verify(target);
}

/**
 * Puts a backup in place. The current database is renamed and never deleted.
 * Returns its new name, or null when there was none.
 */
export function restore(
  source: string,
  target: string,
  now: Date = new Date(),
): string | null {
  verify(source);
  let kept: string | null = null;
  if (existsSync(target)) {
    const current = new Database(target, { timeout: 200 });
    try {
      // Leaving WAL mode needs the only connection, and it completes the file.
      current.pragma("journal_mode = DELETE");
    } catch (error) {
      const code = error instanceof Database.SqliteError ? error.code : "";
      if (code.startsWith("SQLITE_BUSY")) {
        throw new Error("The service is running. Stop it, then restore.");
      }
      // A damaged database cannot be opened, and that is a reason to restore.
      if (!/^SQLITE_(NOTADB|CORRUPT)/.test(code)) {
        throw error;
      }
    } finally {
      current.close();
    }
    kept = `${target}.replaced-${now.toISOString().replaceAll(/[:.]/g, "-")}`;
    renameSync(target, kept);
    for (const suffix of ["-wal", "-shm"]) {
      // Left over from a damaged database. They must not join the new one.
      if (existsSync(target + suffix)) {
        renameSync(target + suffix, kept + suffix);
      }
    }
  }
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(source, target);
  return kept;
}

async function main(): Promise<void> {
  const [command, file] = process.argv.slice(2);
  if ((command !== "backup" && command !== "restore") || file === undefined) {
    throw new Error("Usage: maintenance.js backup|restore <file>");
  }
  const { databasePath } = readConfig();
  // pnpm changes the directory, but names are meant relative to the caller's.
  const path = resolve(process.env.INIT_CWD ?? ".", file);
  if (command === "backup") {
    await backup(databasePath, path);
    console.log(`Saved and checked: ${path}`);
  } else {
    const kept = restore(path, databasePath);
    console.log(
      `Restored: ${databasePath}${kept === null ? "" : `\nThe previous database is kept as ${kept}`}`,
    );
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
