import { readConfig } from "./config.js";
import { openDatabase } from "./database.js";
import { JobWorker } from "./job-worker.js";
import { log } from "./log.js";
import { onShutdown } from "./shutdown.js";
import { SqliteStore } from "./store.js";

const config = readConfig();
const store = new SqliteStore(openDatabase(config.databasePath));
const worker = new JobWorker(store, config);

worker.start();
log("worker-started", { worker: worker.id, concurrency: config.concurrency });

onShutdown(async () => {
  await worker.stop();
  store.close();
});
