import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import { SiteNavigation } from "@/components/site-navigation";
import { APPLICATION_NAME, APPLICATION_VERSION } from "@/config/release";
import { canonicalUrl, getAppUrl } from "@/config/site-url";
import { RunnerProvider } from "@/features/experiments/runner-provider";
import { PersistenceProvider } from "@/features/persistence/persistence-provider";
import { RecordsProvider } from "@/features/records/records-provider";
import { ServiceProvider } from "@/features/service/service-provider";

import "@/styles/base.css";
import "@/styles/v1.css";

export const metadata: Metadata = {
  metadataBase: getAppUrl(),
  title: {
    default: APPLICATION_NAME,
    template: `%s | ${APPLICATION_NAME}`,
  },
  description:
    "Simulate a line of queues, change its capacity and rules, and test with repeated runs whether the change really helps.",
  applicationName: APPLICATION_NAME,
  authors: [{ name: "Taha Gürvardar" }],
  creator: "Taha Gürvardar",
  publisher: "Taha Gürvardar",
  keywords: [
    "discrete-event simulation",
    "queueing",
    "operations research",
    "deterministic simulation",
    "capacity planning",
    "confidence intervals",
  ],
  alternates: {
    canonical: canonicalUrl("/"),
  },
  openGraph: {
    type: "website",
    url: canonicalUrl("/"),
    siteName: APPLICATION_NAME,
    title: "QueueForge, a test bench for queues",
    description:
      "Simulate a line of queues, change its capacity and rules, and test whether the change really helps.",
    images: [
      {
        url: "/opengraph-image",
        width: 1200,
        height: 630,
        alt: "QueueForge, a test bench for queues",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "QueueForge, a test bench for queues",
    description:
      "Simulate a line of queues and test whether a change really helps.",
    images: ["/opengraph-image"],
  },
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/apple-icon" }],
  },
  robots: {
    index: true,
    follow: true,
  },
  category: "technology",
  other: {
    "application-version": APPLICATION_VERSION,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  colorScheme: "dark",
  themeColor: "#2a3137",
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
          <RecordsProvider>
            <ServiceProvider>
              <RunnerProvider>
                <SiteNavigation />
                {children}
              </RunnerProvider>
            </ServiceProvider>
          </RecordsProvider>
        </PersistenceProvider>
      </body>
    </html>
  );
}
