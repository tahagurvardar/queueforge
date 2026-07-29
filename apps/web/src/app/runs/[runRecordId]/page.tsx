import type { Metadata } from "next";
import type { ReactNode } from "react";

import { InvalidLocalReference } from "@/components/invalid-local-reference";
import { readLocalRecordId } from "@/config/site-url";
import { RunDetail } from "@/features/library/run-detail";

export const metadata: Metadata = {
  title: "Browser-local saved run",
  description:
    "A QueueForge run saved only in the current browser profile. This URL does not share the record.",
  robots: { index: false, follow: false, nocache: true },
};

export default async function RunDetailPage({
  params,
}: {
  readonly params: Promise<{ readonly runRecordId: string }>;
}): Promise<ReactNode> {
  const { runRecordId } = await params;
  const localRecordId = readLocalRecordId(runRecordId);
  return localRecordId === null ? (
    <InvalidLocalReference
      message="Saved-run identifiers are generated locally and must use the expected bounded format."
      title="This saved-run reference is not valid."
    />
  ) : (
    <RunDetail runRecordId={localRecordId} />
  );
}
