import type { Metadata } from "next";
import type { ReactNode } from "react";

import { InvalidLocalReference } from "@/components/invalid-local-reference";
import { readOneId, type Query } from "@/config/query";
import { canonicalUrl } from "@/config/site-url";
import { NewExperiment } from "@/features/experiments/design-form";

export const metadata: Metadata = {
  title: "New experiment",
  description: "Compare variants of a scenario under the same arrivals.",
  alternates: { canonical: canonicalUrl("/experiments/new") },
};

export default async function NewExperimentPage({
  searchParams,
}: {
  readonly searchParams: Promise<Query>;
}): Promise<ReactNode> {
  const ids = readOneId(await searchParams, ["template", "saved"]);
  return ids === null ? (
    <InvalidLocalReference
      message="The address may name one template or one saved scenario."
      title="This experiment link is not valid."
    />
  ) : (
    <NewExperiment savedId={ids.saved} template={ids.template} />
  );
}
