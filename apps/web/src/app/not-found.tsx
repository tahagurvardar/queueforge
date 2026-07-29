import Link from "next/link";
import type { Metadata } from "next";
import type { ReactNode } from "react";

import { canonicalUrl } from "@/config/site-url";

export const metadata: Metadata = {
  title: "Page not found",
  description: "The requested QueueForge route does not exist.",
  alternates: { canonical: canonicalUrl("/") },
  robots: { index: false, follow: true },
};

export default function NotFound(): ReactNode {
  return (
    <main className="container system-screen">
      <section className="system-card">
        <p className="eyebrow">404 · Route not found</p>
        <h1>This queue has no destination.</h1>
        <p>
          The requested QueueForge page does not exist. Browser-local run links
          also work only in the profile where those records were saved.
        </p>
        <div className="card-actions">
          <Link className="button button--primary" href="/">
            Return home
          </Link>
          <Link className="button button--secondary" href="/simulate">
            Open simulation
          </Link>
          <Link className="text-link" href="/library">
            Check local library
          </Link>
        </div>
      </section>
    </main>
  );
}
