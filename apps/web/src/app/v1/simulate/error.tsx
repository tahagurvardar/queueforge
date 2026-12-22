"use client";

import type { ReactNode } from "react";

import { ErrorScreen } from "@/components/error-screen";

export default function SimulationError({
  reset,
}: {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}): ReactNode {
  return (
    <ErrorScreen
      message="The simulation workspace stopped rendering safely. Retrying recreates only the route; saved browser data is preserved."
      onRetry={reset}
      title="The simulation workspace needs a retry."
    />
  );
}
