import { ImageResponse } from "next/og";

export const alt = "QueueForge deterministic operations laboratory";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage(): ImageResponse {
  return new ImageResponse(
    <div
      style={{
        background:
          "linear-gradient(135deg, #f7f5ef 0%, #dcebe4 55%, #9ed0b9 100%)",
        color: "#17221f",
        display: "flex",
        flexDirection: "column",
        height: "100%",
        justifyContent: "space-between",
        padding: "74px 82px",
        width: "100%",
      }}
    >
      <div
        style={{
          alignItems: "center",
          display: "flex",
          fontSize: 30,
          fontWeight: 800,
          gap: 18,
        }}
      >
        <div
          style={{
            alignItems: "center",
            background: "#165f4a",
            borderRadius: 18,
            color: "#f7f5ef",
            display: "flex",
            height: 74,
            justifyContent: "center",
            letterSpacing: "-3px",
            width: 74,
          }}
        >
          QF
        </div>
        QueueForge
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div
          style={{
            fontSize: 76,
            fontWeight: 800,
            letterSpacing: "-4px",
            lineHeight: 1.02,
            maxWidth: 900,
          }}
        >
          Deterministic operations, visible one event at a time.
        </div>
        <div style={{ color: "#365149", fontSize: 29 }}>
          Queue simulation · Worker execution · Reproducible comparison
        </div>
      </div>
    </div>,
    size,
  );
}
