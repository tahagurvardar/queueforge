import type { ReactNode } from "react";

/** Two waiting, one being worked on. For images that have no style sheet. */
export function BrandMark({ width }: { readonly width: number }): ReactNode {
  return (
    <svg height={(width * 26) / 38} viewBox="0 0 38 26" width={width}>
      <rect fill="#cf8a1c" height="6" width="6" x="0" y="10" />
      <rect fill="#cf8a1c" height="6" width="6" x="9" y="10" />
      <path d="M20 1h17v24H20z" fill="none" stroke="#eef2f3" strokeWidth="2" />
      <circle cx="28.5" cy="13" fill="#12a5b8" r="5" />
    </svg>
  );
}
