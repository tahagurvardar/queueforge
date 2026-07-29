"use client";

import type { ReactNode } from "react";

import { ErrorScreen } from "@/components/error-screen";

export default function ComparisonError({
  reset,
}: {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}): ReactNode {
  return (
    <ErrorScreen
      message="The comparison view could not continue. Retrying creates a fresh route and Worker generation without deleting saved records."
      onRetry={reset}
      title="The comparison workspace needs a retry."
    />
  );
}
