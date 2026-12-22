import type { Metadata } from "next";
import type { ReactNode } from "react";

import { InvalidLocalReference } from "@/components/invalid-local-reference";
import { readLocalRecordId } from "@/config/site-url";
import { RunPage } from "@/features/library/saved-run";

export const metadata: Metadata = {
  title: "Saved run",
  description: "A run stored in this browser. The address does not share it.",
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
      message="The address does not contain a valid record name."
      title="This saved-run reference is not valid."
    />
  ) : (
    <RunPage id={localRecordId} />
  );
}
