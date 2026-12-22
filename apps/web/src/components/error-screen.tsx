"use client";

import type { ReactNode } from "react";

import { Button, ButtonLink } from "./kit";
import { MessageScreen } from "./message-screen";

export function ErrorScreen({
  title,
  message,
  onRetry,
}: {
  readonly title: string;
  readonly message: string;
  readonly onRetry?: () => void;
}): ReactNode {
  return (
    <MessageScreen
      actions={
        <>
          {onRetry === undefined ? null : (
            <Button onClick={onRetry} variant="primary">
              Try again
            </Button>
          )}
          <ButtonLink href="/">Go to the start page</ButtonLink>
          <ButtonLink href="/library">Open library</ButtonLink>
        </>
      }
      title={title}
      urgent
    >
      <p>{message}</p>
      <p>Your saved records were not changed.</p>
    </MessageScreen>
  );
}
