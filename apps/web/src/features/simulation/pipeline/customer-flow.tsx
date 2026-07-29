import type { ReactNode } from "react";
import type { SimulationSnapshot } from "@queueforge/sim-core";

import { Panel } from "@/components/ui";

import { projectCustomerFlow } from "../selectors";

const FLOW_LABELS = [
  ["scheduled", "Scheduled"],
  ["waitingToOrder", "Waiting to order"],
  ["ordering", "Ordering"],
  ["waitingForOrder", "Waiting for order"],
  ["pickingUp", "Picking up"],
  ["completed", "Completed"],
  ["abandoned", "Abandoned"],
] as const;

export function CustomerFlow({
  snapshot,
}: {
  readonly snapshot: SimulationSnapshot | null;
}): ReactNode {
  const counts = snapshot === null ? null : projectCustomerFlow(snapshot);
  return (
    <Panel eyebrow="Actual customer states" title="Customer flow">
      <dl className="flow-grid">
        {FLOW_LABELS.map(([key, label]) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd data-testid={`flow-${key}`}>{counts?.[key] ?? 0}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}
