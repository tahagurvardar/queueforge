import { ImageResponse } from "next/og";

import { BrandMark } from "@/components/brand-mark";

export const alt = "QueueForge: see where the queue forms, then test the fix";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage(): ImageResponse {
  return new ImageResponse(
    <div
      style={{
        background: "#20262a",
        color: "#eef2f3",
        display: "flex",
        flexDirection: "column",
        height: "100%",
        justifyContent: "space-between",
        padding: "72px 80px",
        width: "100%",
      }}
    >
      <div
        style={{ alignItems: "center", display: "flex", fontSize: 40, gap: 24 }}
      >
        <BrandMark width={95} />
        QueueForge
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            fontSize: 88,
            lineHeight: 1.05,
          }}
        >
          <span>See where the queue forms.</span>
          <span>Then test the fix.</span>
        </div>
        <div style={{ color: "#bac5cb", fontSize: 32 }}>
          A queue simulator with replicated, reproducible experiments.
        </div>
      </div>
    </div>,
    size,
  );
}
