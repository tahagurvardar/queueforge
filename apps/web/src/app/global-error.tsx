"use client";

import type { ReactNode } from "react";

import { ErrorScreen } from "@/components/error-screen";
import { SiteNavigation } from "@/components/site-navigation";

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
          eyebrow="Fatal application fallback"
          message="The application shell could not continue. Retry without clearing site data, or return later in the same browser profile."
          onRetry={reset}
          title="QueueForge could not start safely."
        />
      </body>
    </html>
  );
}
