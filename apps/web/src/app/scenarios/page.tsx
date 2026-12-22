import type { Metadata } from "next";
import type { ReactNode } from "react";

import { InvalidLocalReference } from "@/components/invalid-local-reference";
import { readOneId, type Query } from "@/config/query";
import { canonicalUrl } from "@/config/site-url";
import { ScenarioBuilder } from "@/features/scenarios/builder";

export const metadata: Metadata = {
  title: "Scenario builder",
  description: "Describe arrivals, stages, servers and service times.",
  alternates: { canonical: canonicalUrl("/scenarios") },
};

export default async function ScenariosPage({
  searchParams,
}: {
  readonly searchParams: Promise<Query>;
}): Promise<ReactNode> {
  const ids = readOneId(await searchParams, ["template", "saved"]);
  return ids === null ? (
    <InvalidLocalReference
      message="The address may name one template or one saved scenario."
      title="This scenario link is not valid."
    />
  ) : (
    <ScenarioBuilder savedId={ids.saved} template={ids.template} />
  );
}
