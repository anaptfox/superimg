import { video, Frame, Fill, Vector, vector } from "@foxworth/superimg";

export default video({
  size: { width: 640, height: 360 },
  fps: 30,
  duration: 1,
  render(ctx) {
    const t = ctx.timeline.progress;
    return Frame(
      { id: "root", width: 640, height: 360 },
      Fill({ id: "bg", color: "#0f172a" }),
      Frame({
        id: "slider-track",
        x: 80,
        y: 164,
        width: 480,
        height: 32,
        fill: "#1e293b",
        radius: 16,
      }),
      Frame({
        id: "slider-thumb",
        x: 80 + t * 384,
        y: 152,
        width: 96,
        height: 56,
        fill: "#38bdf8",
        radius: 28,
        opacity: 0.4 + t * 0.6,
      }),
      Vector(
        { id: "ring-wrap", width: 640, height: 360, viewBox: { x: 0, y: 0, width: 640, height: 360 } },
        vector.path({
          id: "progress-arc",
          d: "M 120 96 L 520 96",
          fill: "none",
          stroke: "#22c55e",
          strokeWidth: 10,
          strokeLinecap: "round",
          trimStart: 0,
          trimEnd: 0.1 + t * 0.9,
        }),
      ),
    );
  },
});
