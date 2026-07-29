import type { ButtonHTMLAttributes, ReactNode } from "react";

export function Panel({
  title,
  eyebrow,
  children,
  className = "",
}: {
  readonly title: string;
  readonly eyebrow?: string;
  readonly children: ReactNode;
  readonly className?: string;
}): ReactNode {
  return (
    <section className={`panel ${className}`.trim()}>
      <header className="panel__header">
        {eyebrow === undefined ? null : <p className="eyebrow">{eyebrow}</p>}
        <h2>{title}</h2>
      </header>
      {children}
    </section>
  );
}

export function StatusBadge({
  status,
}: {
  readonly status: string;
}): ReactNode {
  const normalized = status.toLowerCase().replaceAll("_", "-");
  return (
    <span className={`status-badge status-badge--${normalized}`}>
      <span aria-hidden="true" className="status-badge__mark" />
      {status.replaceAll("_", " ").toLowerCase()}
    </span>
  );
}

export function Button({
  className = "",
  variant = "secondary",
  ...properties
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  readonly variant?: "primary" | "secondary" | "danger";
}): ReactNode {
  return (
    <button
      className={`button button--${variant} ${className}`.trim()}
      {...properties}
    />
  );
}
