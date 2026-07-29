import Link from "next/link";
import type { ReactNode } from "react";

export function InvalidLocalReference({
  title,
  message,
}: {
  readonly title: string;
  readonly message: string;
}): ReactNode {
  return (
    <main className="container system-screen">
      <section className="system-card">
        <p className="eyebrow">Invalid browser-local reference</p>
        <h1>{title}</h1>
        <p>{message}</p>
        <p className="projection-disclaimer">
          No local data was read, changed, or deleted.
        </p>
        <div className="card-actions">
          <Link className="button button--primary" href="/library">
            Open local library
          </Link>
          <Link className="button button--secondary" href="/simulate">
            Start a new simulation
          </Link>
        </div>
      </section>
    </main>
  );
}
