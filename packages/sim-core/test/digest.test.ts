import { describe, expect, it } from "vitest";

import { DeterministicRandom, digest, stableStringify } from "../src/index.js";

/** The original v1.0.0 implementation, kept as the reference. */
function referenceDigest(value: unknown): string {
  let hash = 0xcbf29ce484222325n;
  for (const unit of stableStringify(value).split("")) {
    hash ^= BigInt(unit.charCodeAt(0));
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return `qf-${hash.toString(16).padStart(16, "0")}`;
}

describe("digest", () => {
  it("equals the original BigInt implementation", () => {
    const random = new DeterministicRandom(42);
    for (let sample = 0; sample < 500; sample += 1) {
      const text = String.fromCharCode(
        ...Array.from({ length: random.integer(0, 60) }, () =>
          random.integer(0, 0xffff),
        ),
      );
      expect(digest(text)).toBe(referenceDigest(text));
    }
    expect(digest({ b: [1, null], a: "çorba 🍲" })).toBe(
      referenceDigest({ a: "çorba 🍲", b: [1, null] }),
    );
  });
});
