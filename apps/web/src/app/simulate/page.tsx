import type { Metadata } from "next";
import type { ReactNode } from "react";

import { SimulationWorkspace } from "@/features/simulation/simulation-workspace";

export const metadata: Metadata = {
  title: "Simulation workspace",
};

export default function SimulationPage(): ReactNode {
  return (
    <main>
      <SimulationWorkspace />
    </main>
  );
}
