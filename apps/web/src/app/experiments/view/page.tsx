import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { InvalidLocalReference } from "@/components/invalid-local-reference";
import { readOneId, type Query } from "@/config/query";
import { ExperimentPage } from "@/features/experiments/experiment-page";

export const metadata: Metadata = {
  title: "Experiment result",
  description:
    "A result stored on this computer. The address does not share it.",
  robots: { index: false, follow: false, nocache: true },
};

export default async function ViewExperimentPage({
  searchParams,
}: {
  readonly searchParams: Promise<Query>;
}): Promise<ReactNode> {
  const query = await searchParams;
  const ids = readOneId(query, ["id", "job"]);
  if (ids === null) {
    return (
      <InvalidLocalReference
        message="The address may name one saved experiment or one job."
        title="This experiment link is not valid."
      />
    );
  }
  if (ids.id === null && ids.job === null) {
    redirect("/experiments");
  }
  return <ExperimentPage jobId={ids.job} recordId={ids.id} />;
}
