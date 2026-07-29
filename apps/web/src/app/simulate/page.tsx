import type { Metadata } from "next";
import type { ReactNode } from "react";

import { SimulationWorkspace } from "@/features/simulation/simulation-workspace";

export const metadata: Metadata = {
  title: "Simulation workspace",
};

export default async function SimulationPage({
  searchParams,
}: {
  readonly searchParams?: Promise<{
    readonly scenario?: string;
    readonly replay?: string;
  }>;
}): Promise<ReactNode> {
  const query = (await searchParams) ?? {};
  return (
    <SimulationWorkspace
      replayId={query.replay ?? null}
      scenarioId={query.scenario ?? null}
    />
  );
}
