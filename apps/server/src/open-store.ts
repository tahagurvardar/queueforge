import { readConfig, type ServerConfig } from "./config.js";
import { openDatabase } from "./database.js";
import { log } from "./log.js";
import { SqliteStore } from "./store.js";

/** Common start of both processes. A wrong setting ends with one clear line. */
export function openStore(): {
  readonly config: ServerConfig;
  readonly store: SqliteStore;
} {
  try {
    const config = readConfig();
    return {
      config,
      store: new SqliteStore(openDatabase(config.databasePath)),
    };
  } catch (error) {
    log("start-failed", {
      message: error instanceof Error ? error.message : "Unknown error.",
    });
    process.exit(1);
  }
}
