import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon(): ImageResponse {
  return new ImageResponse(
    <div
      style={{
        alignItems: "center",
        background: "#165f4a",
        color: "#f7f5ef",
        display: "flex",
        fontSize: 68,
        fontWeight: 800,
        height: "100%",
        justifyContent: "center",
        letterSpacing: "-6px",
        width: "100%",
      }}
    >
      QF
    </div>,
    size,
  );
}
