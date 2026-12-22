import { fork, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";

import { log } from "./log.js";
import { onShutdown } from "./shutdown.js";

/** Runs the API and the worker as two processes and stops them together. */
let stopping = false;

function launch(file: string): ChildProcess {
  const child = fork(fileURLToPath(new URL(file, import.meta.url)));
  child.on("exit", (code) => {
    if (!stopping) {
      log("process-ended", { file, code });
      stopping = true;
      void stopAll().then(() => process.exit(1));
    }
  });
  return child;
}

const children = [launch("./api-main.js"), launch("./worker-main.js")];

async function stopAll(): Promise<void> {
  stopping = true;
  await Promise.all(
    children.map((child) => {
      if (child.exitCode !== null || !child.connected) {
        return undefined;
      }
      const ended = new Promise((resolve) => child.once("exit", resolve));
      child.send("shutdown", () => undefined);
      return ended;
    }),
  );
}

onShutdown(stopAll);
