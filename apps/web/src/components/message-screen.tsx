import type { ReactNode } from "react";

import { Actions, Page } from "./kit";

/** One message in the place of a page, with the ways to go on. */
export function MessageScreen({
  title,
  children,
  actions,
  urgent = false,
}: {
  readonly title: string;
  readonly children: ReactNode;
  readonly actions?: ReactNode;
  readonly urgent?: boolean;
}): ReactNode {
  return (
    <Page title={title}>
      <div role={urgent ? "alert" : undefined} style={{ maxWidth: "68ch" }}>
        {children}
      </div>
      {actions === undefined ? null : <Actions>{actions}</Actions>}
    </Page>
  );
}
