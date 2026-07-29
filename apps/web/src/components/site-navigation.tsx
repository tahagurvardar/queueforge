import Link from "next/link";
import type { ReactNode } from "react";

import { APPLICATION_NAME, APPLICATION_VERSION } from "@/config/release";

export function SiteNavigation(): ReactNode {
  return (
    <header className="site-header">
      <div className="container site-header__inner">
        <Link className="wordmark" href="/">
          <span aria-hidden="true" className="wordmark__mark">
            QF
          </span>
          <span>{APPLICATION_NAME}</span>
          <small>v{APPLICATION_VERSION}</small>
        </Link>
        <nav aria-label="Primary navigation">
          <Link href="/simulate">Simulation</Link>
          <Link href="/compare">Compare</Link>
          <Link href="/library">Local library</Link>
          <Link href="/#how-it-works">Methodology</Link>
        </nav>
      </div>
    </header>
  );
}
