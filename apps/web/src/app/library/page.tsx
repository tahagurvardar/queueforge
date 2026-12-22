import type { Metadata } from "next";
import type { ReactNode } from "react";

import { canonicalUrl } from "@/config/site-url";
import { LibraryView } from "@/features/library/library-view";

export const metadata: Metadata = {
  title: "Library",
  description:
    "Find, export and import scenarios, runs and experiments saved in this browser.",
  alternates: { canonical: canonicalUrl("/library") },
};

export default function LibraryPage(): ReactNode {
  return <LibraryView />;
}
