"use client";

import type { ReactNode } from "react";

import { ErrorScreen } from "@/components/error-screen";

export default function LibraryError({
  reset,
}: {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}): ReactNode {
  return (
    <ErrorScreen
      message="The local library could not be displayed. Retry without clearing browser site data."
      onRetry={reset}
      title="The local library needs a retry."
    />
  );
}
