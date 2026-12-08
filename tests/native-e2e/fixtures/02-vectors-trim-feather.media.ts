import { video, Frame, Fill, Vector, vector } from "@foxworth/superimg";

export default video({
  size: { width: 640, height: 360 },
  fps: 30,
  duration: 1,
  render(ctx) {
    const t = ctx.timeline.progress;
    return Frame(
      { id: "root", width: 640, height: 360 },
      Fill({ id: "bg", color: "#090d16" }),
      Vector(
        { id: "art", width: 640, height: 360, viewBox: { x: 0, y: 0, width: 640, height: 360 } },
        vector.circle({
          id: "orb-glow",
          cx: 180 + t * 120,
          cy: 180,
          r: 68,
          fill: "#38bdf8",
          opacity: 0.45,
          feather: 14,
        }),
        vector.circle({
          id: "orb-core",
          cx: 180 + t * 120,
          cy: 180,
          r: 36,
          fill: "#e0f2fe",
          stroke: "#0284c7",
          strokeWidth: 4,
        }),
        vector.path({
          id: "wave",
          d: "M 60 260 C 180 120 340 320 580 140",
          fill: "none",
          stroke: "#f59e0b",
          strokeWidth: 8,
          strokeLinecap: "round",
          trimStart: 0,
          trimEnd: 0.25 + t * 0.75,
        }),
        vector.rect({
          id: "frame-badge",
          x: 420,
          y: 44,
          width: 168,
          height: 52,
          rx: 12,
          fill: "#1e293b",
          stroke: "#64748b",
          strokeWidth: 2,
        }),
      ),
    );
  },
});
