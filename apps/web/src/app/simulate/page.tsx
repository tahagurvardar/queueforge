import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { InvalidLocalReference } from "@/components/invalid-local-reference";
import { readOneId, type Query } from "@/config/query";
import { canonicalUrl, readLocalRecordId } from "@/config/site-url";
import { Studio } from "@/features/studio/studio";

export const metadata: Metadata = {
  title: "Simulation studio",
  description:
    "Run a line of stages, watch every queue, and step through the events.",
  alternates: { canonical: canonicalUrl("/simulate") },
};

export default async function SimulatePage({
  searchParams,
}: {
  readonly searchParams: Promise<Query>;
}): Promise<ReactNode> {
  const query = await searchParams;
  // Links from version 1 used these names for its own records.
  for (const name of ["scenario", "replay"] as const) {
    const id = readLocalRecordId(query[name]);
    if (id !== null) {
      redirect(`/v1/simulate?${name}=${encodeURIComponent(id)}`);
    }
  }
  const ids = readOneId(query, ["template", "saved", "run"]);
  if (ids === null) {
    return (
      <InvalidLocalReference
        message="The address may name one template, one saved scenario or one saved run."
        title="This simulation link is not valid."
      />
    );
  }
  return <Studio runId={ids.run} savedId={ids.saved} template={ids.template} />;
}
