"use client";

import type { ReactNode } from "react";

import { ErrorScreen } from "@/components/error-screen";

export default function RunDetailError({
  reset,
}: {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}): ReactNode {
  return (
    <ErrorScreen
      message="The saved record could not be displayed safely. Retry the read or return to the local library."
      onRetry={reset}
      title="This browser-local run needs a retry."
    />
  );
}
