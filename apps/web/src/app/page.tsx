import Link from "next/link";
import type { ReactNode } from "react";

export default function HomePage(): ReactNode {
  return (
    <main>
      <section className="hero">
        <div className="container hero__grid">
          <div>
            <p className="eyebrow">Deterministic operations laboratory</p>
            <h1>QueueForge</h1>
            <p className="hero__lede">
              Explore how ordering, kitchen, and pickup queues evolve in a
              synthetic takeaway restaurant—one reproducible event at a time.
            </p>
            <div className="hero__actions">
              <Link className="button button--primary" href="/simulate">
                Open simulation workspace
              </Link>
              <a className="text-link" href="#how-it-works">
                Understand the model
              </a>
            </div>
          </div>
          <aside className="hero__signal" aria-label="QueueForge principles">
            <div>
              <span>01</span>
              <strong>Same inputs</strong>
              <small>Explicit seeded workload</small>
            </div>
            <div>
              <span>02</span>
              <strong>Same decisions</strong>
              <small>Stable event precedence</small>
            </div>
            <div>
              <span>03</span>
              <strong>Same result</strong>
              <small>Verifiable output digests</small>
            </div>
          </aside>
        </div>
      </section>

      <section className="section" id="how-it-works">
        <div className="container">
          <p className="eyebrow">What the model contains</p>
          <h2>A small system with visible operational consequences.</h2>
          <div className="concept-grid">
            <article>
              <span className="concept-grid__number">A</span>
              <h3>Discrete events</h3>
              <p>
                The engine advances between scheduled operational events, not
                wall-clock frames. Browser speed changes only how often a
                bounded batch is requested.
              </p>
            </article>
            <article>
              <span className="concept-grid__number">B</span>
              <h3>Worker-owned truth</h3>
              <p>
                A dedicated Web Worker owns the workload and simulation. The
                interface receives immutable snapshots and recent event updates.
              </p>
            </article>
            <article>
              <span className="concept-grid__number">C</span>
              <h3>Auditable outcomes</h3>
              <p>
                Workload, operational-event, and final-state digests make
                repeated deterministic runs directly comparable.
              </p>
            </article>
          </div>
        </div>
      </section>

      <section className="section section--tinted">
        <div className="container strategy-grid">
          <div>
            <p className="eyebrow">Kitchen strategies</p>
            <h2>Two scheduling rules, one shared workload.</h2>
          </div>
          <article className="strategy-card">
            <span>FIFO</span>
            <h3>First in, first out</h3>
            <p>
              Kitchen orders are prepared in their queue arrival order. The rule
              is straightforward and predictable.
            </p>
          </article>
          <article className="strategy-card">
            <span>SEPT + ageing</span>
            <h3>Shortest estimate, with protection</h3>
            <p>
              Short estimated preparation times are preferred until an older
              order crosses the ageing threshold.
            </p>
          </article>
        </div>
      </section>

      <section className="section">
        <div className="container boundary-callout">
          <div>
            <p className="eyebrow">Release boundary</p>
            <h2>An interactive simulation laboratory—not a forecast.</h2>
          </div>
          <p>
            QueueForge provides bounded simulation, browser-local scenarios and
            terminal runs, deterministic replay checks, a shared-workload
            strategy comparison, and explicit JSON/CSV exports. It has no
            accounts, cloud sync, server database, imports, sharing, or
            real-world forecasting. The application must still be loaded from
            its deployed site; it is not an offline-first or installable app.
          </p>
          <p className="disclaimer">
            All data is synthetic. Results are educational model outputs, not
            operational advice or real-world performance predictions.
          </p>
        </div>
      </section>
    </main>
  );
}
