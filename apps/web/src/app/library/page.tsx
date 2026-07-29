import type { Metadata } from "next";
import type { ReactNode } from "react";

import { LibraryView } from "@/features/library/library-view";

export const metadata: Metadata = {
  title: "Local library",
};

export default function LibraryPage(): ReactNode {
  return <LibraryView />;
}
