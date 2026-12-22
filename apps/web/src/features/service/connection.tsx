"use client";

import { useState, type ReactNode } from "react";

import {
  Actions,
  Button,
  Facts,
  Notice,
  State,
  TextField,
  type Tone,
} from "@/components/kit";
import { errorMessage } from "@/lib/format";

import { useService, type ServiceValue } from "./service-provider";
import styles from "./connection.module.css";

export const SERVICE_STATES: Readonly<
  Record<ServiceValue["status"], readonly [Tone, string]>
> = {
  OFF: ["neutral", "Not connected"],
  CONNECTING: ["neutral", "Connecting"],
  READY: ["good", "Ready"],
  NO_WORKER: ["waiting", "No worker running"],
  UNREACHABLE: ["bad", "Not reachable"],
};

/** Shows the state of the optional local service and connects to it. */
export function ServiceConnection(): ReactNode {
  const service = useService();
  const [address, setAddress] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const [tone, name] = SERVICE_STATES[service.status];
  if (service.status !== "OFF") {
    return (
      <>
        <Facts
          items={[
            [
              "State",
              <State key="state" tone={tone}>
                {name}
              </State>,
            ],
            ["Address", service.address],
            ["Live workers", service.readiness?.liveWorkers ?? "n/a"],
            ["Engine", service.info?.engineVersion ?? "n/a"],
            ["Database version", service.readiness?.schemaVersion ?? "n/a"],
          ]}
        />
        {service.status === "UNREACHABLE" ? (
          <div className={styles.help}>
            <Notice>
              <p>
                Nothing answers at this address. Start the service with{" "}
                <code>pnpm server</code> in the project folder. If it runs on
                another port, or this page is not on port 3000, set{" "}
                <code>QUEUEFORGE_ALLOWED_ORIGINS</code> to this page.
              </p>
            </Notice>
          </div>
        ) : null}
        {service.status === "NO_WORKER" ? (
          <div className={styles.help}>
            <Notice>
              <p>
                The service accepts jobs, but no worker process runs them. They
                wait in the queue until one starts.
              </p>
            </Notice>
          </div>
        ) : null}
        <div className={styles.help}>
          <Button onClick={service.disconnect}>Disconnect</Button>
        </div>
      </>
    );
  }
  if (process.env.NEXT_PUBLIC_LOCAL_SERVICE === "blocked") {
    return (
      <p>
        The public site cannot reach a service on your computer. Run QueueForge
        locally to use it. Everything else works here.
      </p>
    );
  }
  return (
    <form
      className={styles.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        try {
          service.connect(address ?? service.address);
          setError(undefined);
        } catch (caught) {
          setError(errorMessage(caught));
        }
      }}
    >
      <p>
        The local service is optional. It keeps experiments running after you
        close this page and repeats them after a crash. Start it with{" "}
        <code>pnpm server</code>, then connect.
      </p>
      <Actions>
        <TextField
          error={error}
          label="Service address"
          onChange={(event) => setAddress(event.target.value)}
          type="url"
          value={address ?? service.address}
        />
        <Button type="submit" variant="primary">
          Connect
        </Button>
      </Actions>
    </form>
  );
}
