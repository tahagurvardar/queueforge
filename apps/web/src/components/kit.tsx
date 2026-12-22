"use client";

import Link from "next/link";
import {
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type ComponentProps,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";

import styles from "./kit.module.css";

const join = (...names: (string | false | undefined)[]): string =>
  names.filter(Boolean).join(" ");

type Variant = "primary" | "danger" | undefined;

export function Button({
  variant,
  className,
  type = "button",
  ...properties
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  readonly variant?: Variant;
}): ReactNode {
  return (
    <button
      className={join(styles.button, variant && styles[variant], className)}
      type={type}
      {...properties}
    />
  );
}

export function ButtonLink({
  variant,
  className,
  ...properties
}: ComponentProps<typeof Link> & { readonly variant?: Variant }): ReactNode {
  return (
    <Link
      className={join(styles.button, variant && styles[variant], className)}
      {...properties}
    />
  );
}

export function Page({
  title,
  intro,
  actions,
  children,
}: {
  readonly title: string;
  readonly intro?: ReactNode;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <main className={styles.page}>
      <header className={styles.pageHeader}>
        <div>
          <h1>{title}</h1>
          {intro === undefined ? null : <p>{intro}</p>}
        </div>
        {actions === undefined ? null : (
          <div className={styles.actions}>{actions}</div>
        )}
      </header>
      {children}
    </main>
  );
}

export function Section({
  title,
  actions,
  className,
  children,
}: {
  readonly title: string;
  readonly actions?: ReactNode;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}): ReactNode {
  const id = useId();
  return (
    <section aria-labelledby={id} className={join(styles.section, className)}>
      <div className={styles.sectionHeader}>
        <h2 id={id}>{title}</h2>
        {actions === undefined ? null : (
          <div className={styles.actions}>{actions}</div>
        )}
      </div>
      {children}
    </section>
  );
}

export function Actions({
  children,
}: {
  readonly children: ReactNode;
}): ReactNode {
  return <div className={styles.actions}>{children}</div>;
}

interface FieldProps {
  readonly label: string;
  readonly hint?: string | undefined;
  readonly error?: string | undefined;
}

function useFieldIds({ hint, error }: Omit<FieldProps, "label">): {
  readonly id: string;
  readonly describedBy: string | undefined;
} {
  const id = useId();
  const describedBy = join(hint && `${id}-hint`, error && `${id}-error`);
  return { id, describedBy: describedBy === "" ? undefined : describedBy };
}

function FieldFrame({
  id,
  label,
  hint,
  error,
  children,
}: FieldProps & {
  readonly id: string;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      {children}
      {hint === undefined ? null : (
        <span className={styles.hint} id={`${id}-hint`}>
          {hint}
        </span>
      )}
      {error === undefined ? null : (
        <span className={styles.fieldError} id={`${id}-error`}>
          {error}
        </span>
      )}
    </div>
  );
}

export function TextField({
  label,
  hint,
  error,
  ...properties
}: FieldProps & InputHTMLAttributes<HTMLInputElement>): ReactNode {
  const ids = useFieldIds({ hint, error });
  const id = properties.id ?? ids.id;
  return (
    <FieldFrame error={error} hint={hint} id={id} label={label}>
      <input
        autoComplete="off"
        className={styles.control}
        {...properties}
        aria-describedby={
          ids.describedBy === undefined
            ? undefined
            : ids.describedBy.replaceAll(ids.id, id)
        }
        aria-invalid={error === undefined ? undefined : true}
        id={id}
      />
    </FieldFrame>
  );
}

export function SelectField({
  label,
  hint,
  error,
  children,
  ...properties
}: FieldProps & SelectHTMLAttributes<HTMLSelectElement>): ReactNode {
  const ids = useFieldIds({ hint, error });
  const id = properties.id ?? ids.id;
  return (
    <FieldFrame error={error} hint={hint} id={id} label={label}>
      <select
        className={styles.control}
        {...properties}
        aria-describedby={
          ids.describedBy === undefined
            ? undefined
            : ids.describedBy.replaceAll(ids.id, id)
        }
        aria-invalid={error === undefined ? undefined : true}
        id={id}
      >
        {children}
      </select>
    </FieldFrame>
  );
}

export type Tone = "good" | "waiting" | "working" | "bad" | "neutral";

/** Each tone has its own shape, so the state never depends on colour. */
const MARKS: Readonly<Record<Tone, ReactNode>> = {
  good: (
    <path
      d="M2 7l3 3 6-7"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
    />
  ),
  waiting: <rect fill="currentColor" height="9" width="9" x="2" y="2" />,
  working: <circle cx="6.5" cy="6.5" fill="currentColor" r="5" />,
  bad: (
    <path
      d="M2.5 2.5l8 8m0-8l-8 8"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
    />
  ),
  neutral: (
    <circle
      cx="6.5"
      cy="6.5"
      fill="none"
      r="4.5"
      stroke="currentColor"
      strokeWidth="2"
    />
  ),
};

export function State({
  tone,
  children,
}: {
  readonly tone: Tone;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <span className={join(styles.state, styles[tone])}>
      <svg aria-hidden="true" viewBox="0 0 13 13">
        {MARKS[tone]}
      </svg>
      {children}
    </span>
  );
}

export function Notice({
  tone = "info",
  children,
}: {
  readonly tone?: "info" | "bad";
  readonly children: ReactNode;
}): ReactNode {
  return (
    <div
      className={join(styles.notice, tone === "bad" && styles.noticeBad)}
      role={tone === "bad" ? "alert" : undefined}
    >
      {children}
    </div>
  );
}

export function Empty({
  children,
}: {
  readonly children: ReactNode;
}): ReactNode {
  return <div className={styles.empty}>{children}</div>;
}

export function Progress({
  label,
  value,
  total,
}: {
  readonly label: string;
  readonly value: number;
  readonly total: number;
}): ReactNode {
  return (
    <div
      aria-label={label}
      aria-valuemax={total}
      aria-valuemin={0}
      aria-valuenow={value}
      className={styles.progress}
      role="progressbar"
    >
      <div style={{ width: `${(100 * value) / Math.max(1, total)}%` }} />
    </div>
  );
}

export function Facts({
  items,
}: {
  readonly items: readonly (readonly [string, ReactNode])[];
}): ReactNode {
  return (
    <dl className={styles.facts}>
      {items.map(([term, value]) => (
        <div key={term}>
          <dt>{term}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A table that scrolls inside its own box instead of widening the page. */
export function Table({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <div
      aria-label={label}
      className={styles.tableWrap}
      role="region"
      tabIndex={0}
    >
      <table className={styles.table}>{children}</table>
    </div>
  );
}

export const numberCell = styles.number;

export function Tabs<Id extends string>({
  label,
  tabs,
  selected,
  onSelect,
  children,
  className,
}: {
  readonly label: string;
  readonly tabs: readonly { readonly id: Id; readonly name: string }[];
  readonly selected: Id;
  readonly onSelect: (id: Id) => void;
  readonly children: ReactNode;
  readonly className?: string | undefined;
}): ReactNode {
  const base = useId();
  const list = useRef<HTMLDivElement>(null);
  const move = (event: KeyboardEvent): void => {
    const index = tabs.findIndex(({ id }) => id === selected);
    const next = {
      ArrowRight: (index + 1) % tabs.length,
      ArrowLeft: (index - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    const tab = next === undefined ? undefined : tabs[next];
    if (tab !== undefined) {
      event.preventDefault();
      onSelect(tab.id);
      list.current
        ?.querySelector<HTMLElement>(`[data-tab="${tab.id}"]`)
        ?.focus();
    }
  };
  return (
    <div className={className}>
      <div
        aria-label={label}
        className={styles.tabs}
        onKeyDown={move}
        ref={list}
        role="tablist"
      >
        {tabs.map(({ id, name }) => (
          <button
            aria-controls={`${base}-panel`}
            aria-selected={id === selected}
            className={styles.tab}
            data-tab={id}
            id={`${base}-${id}`}
            key={id}
            onClick={() => onSelect(id)}
            role="tab"
            tabIndex={id === selected ? 0 : -1}
            type="button"
          >
            {name}
          </button>
        ))}
      </div>
      <div
        aria-labelledby={`${base}-${selected}`}
        id={`${base}-panel`}
        role="tabpanel"
      >
        {children}
      </div>
    </div>
  );
}
