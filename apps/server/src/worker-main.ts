import { JobWorker } from "./job-worker.js";
import { log } from "./log.js";
import { openStore } from "./open-store.js";
import { onShutdown } from "./shutdown.js";

const { config, store } = openStore();
const worker = new JobWorker(store, config);

worker.start();
log("worker-started", { worker: worker.id, concurrency: config.concurrency });

onShutdown(async () => {
  await worker.stop();
  store.close();
});
