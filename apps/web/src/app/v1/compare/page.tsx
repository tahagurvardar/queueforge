import type { Metadata } from "next";
import type { ReactNode } from "react";

import { InvalidLocalReference } from "@/components/invalid-local-reference";
import { canonicalUrl, readLocalRecordId } from "@/config/site-url";
import { ComparisonWorkspace } from "@/features/comparison/comparison-workspace";

export const metadata: Metadata = {
  title: "Strategy comparison",
  description:
    "Compare FIFO and SEPT-with-ageing against one deterministic workload in a dedicated Worker.",
  alternates: { canonical: canonicalUrl("/v1/compare") },
};

export default async function ComparePage({
  searchParams,
}: {
  readonly searchParams: Promise<{
    readonly scenario?: string | readonly string[];
  }>;
}): Promise<ReactNode> {
  const query = await searchParams;
  const scenarioId = readLocalRecordId(query.scenario);
  if (query.scenario !== undefined && scenarioId === null) {
    return (
      <InvalidLocalReference
        message="A comparison link may contain one valid browser-local scenario identifier."
        title="This comparison link is not valid."
      />
    );
  }
  return <ComparisonWorkspace initialScenarioId={scenarioId} />;
}
