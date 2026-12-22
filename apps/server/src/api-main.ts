import type { AddressInfo } from "node:net";

import { createApi } from "./api.js";
import { readConfig } from "./config.js";
import { openDatabase } from "./database.js";
import { log } from "./log.js";
import { onShutdown } from "./shutdown.js";
import { SqliteStore } from "./store.js";

const config = readConfig();
const store = new SqliteStore(openDatabase(config.databasePath));
const server = createApi(store, config);

server.on("error", (error) => {
  log("api-failed", { message: error.message });
  process.exit(1);
});
server.listen(config.port, config.host, () => {
  log("api-listening", {
    host: config.host,
    port: (server.address() as AddressInfo).port,
  });
});

onShutdown(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeIdleConnections();
    setTimeout(() => server.closeAllConnections(), 2_000).unref();
  });
  store.close();
});
