import type { Metadata } from "next";
import type { ReactNode } from "react";

import { InvalidLocalReference } from "@/components/invalid-local-reference";
import { readOneId, type Query } from "@/config/query";
import { canonicalUrl } from "@/config/site-url";
import { JobMonitor } from "@/features/service/job-monitor";

export const metadata: Metadata = {
  title: "Job monitor",
  description:
    "Follow experiments on the optional local service: workers, attempts, failures and cancellation.",
  alternates: { canonical: canonicalUrl("/jobs") },
};

export default async function JobsPage({
  searchParams,
}: {
  readonly searchParams: Promise<Query>;
}): Promise<ReactNode> {
  const ids = readOneId(await searchParams, ["job"]);
  return ids === null ? (
    <InvalidLocalReference
      message="The address may name one job."
      title="This job link is not valid."
    />
  ) : (
    <JobMonitor initialJobId={ids.job} />
  );
}
