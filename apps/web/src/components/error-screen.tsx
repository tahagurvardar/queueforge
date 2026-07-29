"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { Button } from "@/components/ui";

export function ErrorScreen({
  eyebrow = "Safe recovery",
  title,
  message,
  onRetry,
}: {
  readonly eyebrow?: string;
  readonly title: string;
  readonly message: string;
  readonly onRetry?: () => void;
}): ReactNode {
  return (
    <main className="container system-screen">
      <section className="system-card" role="alert">
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p>{message}</p>
        <p className="projection-disclaimer">
          QueueForge never clears browser-local records as part of error
          recovery.
        </p>
        <div className="card-actions">
          {onRetry === undefined ? null : (
            <Button onClick={onRetry} variant="primary">
              Try again
            </Button>
          )}
          <Link className="button button--secondary" href="/">
            Return home
          </Link>
          <Link className="text-link" href="/library">
            Open local library
          </Link>
        </div>
      </section>
    </main>
  );
}
