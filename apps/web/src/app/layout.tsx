import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import { SiteNavigation } from "@/components/site-navigation";
import { APPLICATION_NAME, APPLICATION_VERSION } from "@/config/release";
import { canonicalUrl, getAppUrl } from "@/config/site-url";
import { PersistenceProvider } from "@/features/persistence/persistence-provider";

import "./globals.css";

export const metadata: Metadata = {
  metadataBase: getAppUrl(),
  title: {
    default: APPLICATION_NAME,
    template: `%s · ${APPLICATION_NAME}`,
  },
  description:
    "A deterministic discrete-event operations laboratory for exploring restaurant queues, reproducible scheduling strategies, and browser-local replay.",
  applicationName: APPLICATION_NAME,
  authors: [{ name: "Taha Gürvardar" }],
  creator: "Taha Gürvardar",
  publisher: "Taha Gürvardar",
  keywords: [
    "discrete-event simulation",
    "queueing",
    "operations research",
    "deterministic simulation",
    "Web Workers",
    "FIFO",
    "SEPT",
  ],
  alternates: {
    canonical: canonicalUrl("/"),
  },
  openGraph: {
    type: "website",
    url: canonicalUrl("/"),
    siteName: APPLICATION_NAME,
    title: "QueueForge · Deterministic operations laboratory",
    description:
      "Explore reproducible restaurant queue simulations, compare FIFO and SEPT-with-ageing, and verify deterministic replays.",
    images: [
      {
        url: "/opengraph-image",
        width: 1200,
        height: 630,
        alt: "QueueForge deterministic operations laboratory",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "QueueForge · Deterministic operations laboratory",
    description:
      "Explore reproducible restaurant queue simulations and same-workload strategy comparisons.",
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
  colorScheme: "light",
  themeColor: "#165f4a",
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
