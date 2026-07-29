import type { ReactNode } from "react";

export default function Loading(): ReactNode {
  return (
    <main className="container system-screen" aria-busy="true">
      <section className="system-card">
        <p className="eyebrow">Loading QueueForge</p>
        <h1>Preparing the operations laboratory.</h1>
        <p>Validated browser-local state will appear when it is ready.</p>
      </section>
    </main>
  );
}
