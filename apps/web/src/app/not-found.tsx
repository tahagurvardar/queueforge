import type { Metadata } from "next";
import type { ReactNode } from "react";

import { ButtonLink } from "@/components/kit";
import { MessageScreen } from "@/components/message-screen";
import { canonicalUrl } from "@/config/site-url";

export const metadata: Metadata = {
  title: "Page not found",
  description: "The requested QueueForge route does not exist.",
  alternates: { canonical: canonicalUrl("/") },
  robots: { index: false, follow: true },
};

export default function NotFound(): ReactNode {
  return (
    <MessageScreen
      actions={
        <>
          <ButtonLink href="/" variant="primary">
            Go to the start page
          </ButtonLink>
          <ButtonLink href="/simulate">Open studio</ButtonLink>
          <ButtonLink href="/library">Open library</ButtonLink>
        </>
      }
      title="This queue has no destination."
    >
      <p>
        There is no page at this address. Links to saved records work only in
        the browser that saved them.
      </p>
    </MessageScreen>
  );
}
