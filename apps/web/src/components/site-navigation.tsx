"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";

import { APPLICATION_NAME } from "@/config/release";

import styles from "./site-navigation.module.css";

const LINKS = [
  ["/overview", "Overview"],
  ["/simulate", "Studio"],
  ["/scenarios", "Scenarios"],
  ["/experiments", "Experiments"],
  ["/jobs", "Jobs"],
  ["/library", "Library"],
] as const;

export function SiteNavigation(): ReactNode {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <Link className={styles.wordmark} href="/">
          <svg aria-hidden="true" viewBox="0 0 38 26">
            <rect fill="var(--waiting)" height="6" width="6" x="0" y="10" />
            <rect fill="var(--waiting)" height="6" width="6" x="9" y="10" />
            <path
              d="M20 1h17v24H20z"
              fill="none"
              stroke="var(--ink)"
              strokeWidth="2"
            />
            <circle cx="28.500" cy="13" fill="var(--working)" r="5" />
          </svg>
          {APPLICATION_NAME}
        </Link>
        <button
          aria-controls="primary-links"
          aria-expanded={open}
          className={styles.toggle}
          onClick={() => setOpen(!open)}
          type="button"
        >
          Menu
        </button>
        <nav
          aria-label="Primary navigation"
          className={styles.links}
          data-open={open}
          id="primary-links"
        >
          {LINKS.map(([href, name]) => (
            <Link
              aria-current={
                pathname === href || pathname?.startsWith(`${href}/`) === true
                  ? "page"
                  : undefined
              }
              href={href}
              key={href}
              onClick={() => setOpen(false)}
            >
              {name}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
