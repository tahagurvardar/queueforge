import type { Metadata } from "next";
import type { ReactNode } from "react";

import { canonicalUrl } from "@/config/site-url";
import { LibraryView } from "@/features/library/library-view";

export const metadata: Metadata = {
  title: "Local library",
  description:
    "Manage QueueForge scenarios and terminal summaries stored in this browser profile.",
  alternates: { canonical: canonicalUrl("/library") },
};

export default function LibraryPage(): ReactNode {
  return <LibraryView />;
}
