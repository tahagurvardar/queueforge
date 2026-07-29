import type { Metadata } from "next";
import type { ReactNode } from "react";

import { SiteNavigation } from "@/components/site-navigation";
import { PersistenceProvider } from "@/features/persistence/persistence-provider";

import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "QueueForge",
    template: "%s · QueueForge",
  },
  description:
    "A deterministic discrete-event restaurant operations simulator for comparing queue scheduling strategies.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>): ReactNode {
  return (
    <html data-scroll-behavior="smooth" lang="en">
      <body>
        <PersistenceProvider>
          <SiteNavigation />
          {children}
        </PersistenceProvider>
      </body>
    </html>
  );
}
