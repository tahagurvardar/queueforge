import type { ReactNode } from "react";

/** Workspaces of version 1. They replay its records with its own engine. */
export default function VersionOneLayout({
  children,
}: {
  readonly children: ReactNode;
}): ReactNode {
  return (
    <>
      <aside aria-label="Workspace version" className="v1-banner">
        This is the version 1 workspace. It runs engine 1.0.1, so that saved
        version 1 results can still be repeated.{" "}
        <a href="/simulate">Open the current studio</a>
      </aside>
      {children}
    </>
  );
}
