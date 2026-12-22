import { log } from "./log.js";

/**
 * Runs `close` once, on a signal or when the parent process asks or goes away.
 * Windows cannot deliver SIGTERM, so the parent sends a message instead.
 */
export function onShutdown(close: () => Promise<void>): void {
  let started = false;
  const shutdown = (reason: string): void => {
    if (started) {
      return;
    }
    started = true;
    log("shutdown", { reason });
    close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  if (process.send !== undefined) {
    process.on("message", (message) => {
      if (message === "shutdown") {
        shutdown("parent");
      }
    });
    process.on("disconnect", () => shutdown("parent-gone"));
  }
}
