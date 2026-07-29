import type { Metadata } from "next";
import type { ReactNode } from "react";

import { ComparisonWorkspace } from "@/features/comparison/comparison-workspace";

export const metadata: Metadata = {
  title: "Strategy comparison",
};

export default async function ComparePage({
  searchParams,
}: {
  readonly searchParams: Promise<{ readonly scenario?: string }>;
}): Promise<ReactNode> {
  const query = await searchParams;
  return <ComparisonWorkspace initialScenarioId={query.scenario ?? null} />;
}
