import type { Metadata } from "next";
import type { ReactNode } from "react";

import { RunDetail } from "@/features/library/run-detail";

export const metadata: Metadata = {
  title: "Saved run",
};

export default async function RunDetailPage({
  params,
}: {
  readonly params: Promise<{ readonly runRecordId: string }>;
}): Promise<ReactNode> {
  const { runRecordId } = await params;
  return <RunDetail runRecordId={runRecordId} />;
}
