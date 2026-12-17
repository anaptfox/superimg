import { Frame, Image, Stack, Text, Vector, vector, video } from "@foxworth/superimg";

function panel(ctx: { width: number; height: number; timeline: { progress: number }; data: { title: string; accent: string }; asset: (name: string) => string }) {
  const { width, height, timeline, data } = ctx;
  const circleX = Math.round(width * (0.47 + 0.18 * timeline.progress));
  const circleY = Math.round(height * 0.47);
  const titleSize = Math.min(90, Math.max(42, width * 0.07));
  return Frame(
    { id: "panel", width, height, overflow: "hidden", fill: "#172540" },
    Vector({ width, height },
      ...Array.from({ length: Math.ceil(width / 48) }, (_, i) =>
        vector.rect({ x: i * 48, y: 0, width: 1, height, fill: "#ffffff0c" })),
      ...Array.from({ length: Math.ceil(height / 48) }, (_, i) =>
        vector.rect({ x: 0, y: i * 48, width, height: 1, fill: "#ffffff0c" })),
      vector.circle({ cx: circleX, cy: circleY, r: 202, fill: "none", stroke: "#ffffff05", strokeWidth: 48 }),
      vector.circle({ cx: circleX, cy: circleY, r: 154, fill: "none", stroke: "#ffffff08", strokeWidth: 48 }),
      vector.circle({ cx: circleX, cy: circleY, r: 130, fill: "none", stroke: data.accent, strokeWidth: 2 }),
    ),
    Frame({ x: width * 0.08, y: height * 0.19, width: width * 0.8, height: height * 0.74 },
      Stack({ width: "fill", gap: 20 },
        Text({ size: 18, color: data.accent, weight: 700, letterSpacing: 2.52 }, "ONE CHILD · MANY CANVASES"),
        Text({ size: titleSize, maxWidth: 650, lineHeight: 0.95, weight: 700, color: "#f7f3ea" }, data.title),
        Text({ size: 21, color: "#c2ccda" }, "Selected edition · local clock · nested reflow"),
      ),
    ),
    Frame({ x: width * 0.94 - 75, y: height * 0.93 - 75, width: 75, height: 75 },
      Image({ src: ctx.asset("mark"), fit: "contain" })),
  );
}

export default video({
  size: { width: 540, height: 720 },
  fps: 25,
  duration: "50f",
  sample: { title: "A reusable work", accent: "#f4b163" },
  variants: { cool: { title: "A selected version", accent: "#77d6db" } },
  editions: { square: { size: { width: 640, height: 640 }, render: panel } },
  assets: { mark: { url: "./assets/mark.svg", type: "image" } },
  render: panel,
});
