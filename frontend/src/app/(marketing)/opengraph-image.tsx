import { ImageResponse } from "next/og";

export const alt = "professorwhy — Ask why. See it drawn.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// The hero's own sky, with the promise on it. Static, so it costs one build step and no runtime.
export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "96px",
          background: "linear-gradient(160deg, #b9d1f6 0%, #dfeafc 52%, #fff0d6 100%)",
          color: "#112d55",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", fontSize: 108, fontWeight: 700, lineHeight: 0.95, letterSpacing: "-0.035em" }}>
          <span>Ask why.</span>
          <span>See it drawn.</span>
        </div>
        <div style={{ marginTop: 32, fontSize: 36, color: "#41557a", maxWidth: 820 }}>
          Your question, explained step by step on a whiteboard, then a quiz on what stuck.
        </div>
      </div>
    ),
    size,
  );
}
