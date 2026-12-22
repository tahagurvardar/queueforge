"use client";

import type { ReactNode } from "react";

import { ErrorScreen } from "@/components/error-screen";
import { SiteNavigation } from "@/components/site-navigation";

import "@/styles/base.css";

export default function GlobalError({
  reset,
}: {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}): ReactNode {
  return (
    <html lang="en">
      <body>
        <SiteNavigation />
        <ErrorScreen
          message="The page frame itself failed. Try again. You do not need to clear site data."
          onRetry={reset}
          title="QueueForge could not start safely."
        />
      </body>
    </html>
  );
}
