import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";

import { QueueForgeClient, type JobView } from "@queueforge/api-client";

export interface ServiceProcess {
  readonly child: ChildProcess;
  readonly output: () => string;
  /** Ends the process without any chance to clean up. */
  kill(): Promise<void>;
  /** Asks the process to shut down, as the start script does. */
  stop(): Promise<number | null>;
}

function launch(
  file: "api-main.js" | "worker-main.js" | "start.js",
  env: Readonly<Record<string, string>>,
): ServiceProcess {
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL(`../dist/${file}`, import.meta.url))],
    {
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe", "ipc"],
    },
  );
  let output = "";
  child.stdout?.on("data", (chunk) => (output += String(chunk)));
  child.stderr?.on("data", (chunk) => (output += String(chunk)));
  const ended = new Promise<number | null>((resolve) =>
    child.once("exit", resolve),
  );
  return {
    child,
    output: () => output,
    kill: async () => {
      child.kill("SIGKILL");
      await ended;
    },
    stop: async () => {
      if (child.connected) {
        child.send("shutdown");
      }
      return ended;
    },
  };
}

export async function until<T>(
  read: () => Promise<T> | T,
  accept: (value: T) => boolean,
  description: string,
  timeoutMs = 30_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (accept(value)) {
      return value;
    }
    if (Date.now() > deadline) {
      throw new Error(
        `Timed out: ${description}. Last: ${JSON.stringify(value)}`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

export class Service {
  private readonly processes: ServiceProcess[] = [];

  public constructor(private readonly env: Readonly<Record<string, string>>) {}

  public worker(env: Readonly<Record<string, string>> = {}): ServiceProcess {
    const started = launch("worker-main.js", { ...this.env, ...env });
    this.processes.push(started);
    return started;
  }

  public async api(): Promise<{
    readonly process: ServiceProcess;
    readonly client: QueueForgeClient;
    readonly url: string;
  }> {
    return this.listen("api-main.js");
  }

  /** API and worker together, through the start script. */
  public async both(): Promise<{
    readonly process: ServiceProcess;
    readonly client: QueueForgeClient;
    readonly url: string;
  }> {
    return this.listen("start.js");
  }

  public async stopAll(): Promise<void> {
    await Promise.all(
      this.processes
        .filter(({ child }) => child.exitCode === null && !child.killed)
        .map((started) => started.stop()),
    );
  }

  private async listen(file: "api-main.js" | "start.js") {
    const started = launch(file, { QUEUEFORGE_PORT: "0", ...this.env });
    this.processes.push(started);
    // The start script passes the output of its children through.
    const port = await until(
      () => /"event":"api-listening".*"port":(\d+)/.exec(started.output())?.[1],
      (value) => value !== undefined || started.child.exitCode !== null,
      "API start",
    );
    if (port === undefined) {
      throw new Error(`The API did not start: ${started.output()}`);
    }
    const url = `http://127.0.0.1:${port}`;
    return { process: started, client: new QueueForgeClient(url), url };
  }
}

export function untilJob(
  client: QueueForgeClient,
  id: string,
  accept: (job: JobView) => boolean,
  description: string,
): Promise<JobView> {
  return until(() => client.getJob(id), accept, description);
}
