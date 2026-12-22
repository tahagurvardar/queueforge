import type { Metadata } from "next";
import type { ReactNode } from "react";

import { canonicalUrl } from "@/config/site-url";
import { ExperimentLab } from "@/features/experiments/lab";

export const metadata: Metadata = {
  title: "Experiments",
  description:
    "Repeat a scenario with many seeds and see how sure a difference is.",
  alternates: { canonical: canonicalUrl("/experiments") },
};

export default function ExperimentsPage(): ReactNode {
  return <ExperimentLab />;
}
