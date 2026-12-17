import { Frame, Stack, Text, video } from "@foxworth/superimg";

export default video({
  size: { width: 640, height: 360 },
  fps: 30,
  duration: "30f",
  sample: { label: "Live on stage" },
  render(ctx) {
    const d = ctx.director({ enter: "50%", hold: "50%" });
    const p = d.tween(0, 1, { during: "enter", easing: "easeOutCubic" });
    const steady = { style: "", phase: "steady" as const, opacity: 1 };
    return Frame(
      { id: "stage", width: "fill", height: "fill", pad: 24, overflow: "hidden" },
      Stack(
        {
          id: "panel",
          width: "fill",
          height: "fill",
          gap: 16,
          pad: 24,
          justify: "center",
          radius: 16,
          overflow: "hidden",
          fill: "#172334",
          motion: { ...steady, scale: 0.72 + 0.28 * p, y: 48 * (1 - p), x: 0, rotate: 0 },
        },
        Frame({
          id: "mark",
          width: 48,
          height: 48,
          fill: "#fcb67d",
          blendMode: "screen",
          mask: { kind: "path", d: "M24 0 L48 24 L24 48 L0 24 Z" },
          motion: { ...steady, scale: 1, x: 8, y: 0, rotate: -7 },
        }),
        Text(
          {
            id: "label",
            fontFamily: "Inter",
            weight: 700,
            size: 28,
            color: "#ffffff",
            motion: { ...steady, scale: 0.9 + 0.1 * p, x: 0, y: 0, rotate: 0 },
          },
          ctx.data.label,
        ),
      ),
    );
  },
});
