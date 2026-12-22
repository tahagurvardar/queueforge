import type { ReactNode } from "react";

import { MessageScreen } from "@/components/message-screen";

export default function Loading(): ReactNode {
  return (
    <MessageScreen title="Loading">
      <p>The page opens in a moment.</p>
    </MessageScreen>
  );
}
