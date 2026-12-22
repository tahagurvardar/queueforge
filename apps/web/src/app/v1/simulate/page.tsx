import type { Metadata } from "next";
import type { ReactNode } from "react";

import { InvalidLocalReference } from "@/components/invalid-local-reference";
import { canonicalUrl, readLocalRecordId } from "@/config/site-url";
import { SimulationWorkspace } from "@/features/simulation/simulation-workspace";

export const metadata: Metadata = {
  title: "Simulation workspace",
  description:
    "Build and run a deterministic restaurant queue scenario in a dedicated Web Worker.",
  alternates: { canonical: canonicalUrl("/v1/simulate") },
};

export default async function SimulationPage({
  searchParams,
}: {
  readonly searchParams?: Promise<{
    readonly scenario?: string | readonly string[];
    readonly replay?: string | readonly string[];
  }>;
}): Promise<ReactNode> {
  const query = (await searchParams) ?? {};
  const scenarioId = readLocalRecordId(query.scenario);
  const replayId = readLocalRecordId(query.replay);
  if (
    (query.scenario !== undefined && scenarioId === null) ||
    (query.replay !== undefined && replayId === null) ||
    (scenarioId !== null && replayId !== null)
  ) {
    return (
      <InvalidLocalReference
        message="Scenario and replay links must contain one valid local record identifier. These identifiers are not public share links."
        title="This simulation link is not valid."
      />
    );
  }
  return <SimulationWorkspace replayId={replayId} scenarioId={scenarioId} />;
}
