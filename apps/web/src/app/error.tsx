"use client";

import type { ReactNode } from "react";

import { ErrorScreen } from "@/components/error-screen";

export default function ApplicationError({
  reset,
}: {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}): ReactNode {
  return (
    <ErrorScreen
      message="The current page could not be rendered safely. Retry the route or return to a known workspace."
      onRetry={reset}
      title="QueueForge hit a recoverable application error."
    />
  );
}
