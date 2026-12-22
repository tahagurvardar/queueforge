import { cleanup, configure } from "@testing-library/react";
import "fake-indexeddb/auto";
import { afterEach } from "vitest";

// Hang guard only, like testTimeout. A busy computer with coverage can need
// more than the default of one second for a deletion and the reload after it.
configure({ asyncUtilTimeout: 8_000 });

afterEach(() => {
  cleanup();
});
