import type { ReactNode } from "react";

import { ButtonLink } from "./kit";
import { MessageScreen } from "./message-screen";

export function InvalidLocalReference({
  title,
  message,
}: {
  readonly title: string;
  readonly message: string;
}): ReactNode {
  return (
    <MessageScreen
      actions={
        <>
          <ButtonLink href="/library" variant="primary">
            Open library
          </ButtonLink>
          <ButtonLink href="/simulate">Open studio</ButtonLink>
        </>
      }
      title={title}
    >
      <p>{message} Nothing was read or changed.</p>
    </MessageScreen>
  );
}
