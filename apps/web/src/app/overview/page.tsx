import type { Metadata } from "next";
import type { ReactNode } from "react";

import { canonicalUrl } from "@/config/site-url";
import { Overview } from "@/features/overview/overview";

export const metadata: Metadata = {
  title: "Overview",
  description:
    "What runs right now in this browser and on the local service, and what was finished last.",
  alternates: { canonical: canonicalUrl("/overview") },
};

export default function OverviewPage(): ReactNode {
  return <Overview />;
}
