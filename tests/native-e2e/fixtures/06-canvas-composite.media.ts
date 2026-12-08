import { video, Frame, Fill } from "@foxworth/superimg";

export default video({
  size: { width: 640, height: 360 },
  fps: 30,
  duration: 1,
  render(ctx) {
    const t = ctx.timeline.progress;
    return Frame(
      { id: "root", width: 640, height: 360 },
      Fill({ id: "bg", color: "#1e1b4b" }),
      Frame(
        {
          id: "clip-window",
          x: 80,
          y: 48,
          width: 480,
          height: 264,
          fill: "#0f172a",
          radius: 24,
          overflow: "hidden",
        },
        Frame({
          id: "panel-a",
          x: 40 + Math.round(t * 140),
          y: 36,
          width: 240,
          height: 192,
          fill: "#3b82f6",
          radius: 16,
          opacity: 0.85,
        }),
        Frame({
          id: "panel-b",
          x: 200 - Math.round(t * 100),
          y: 72,
          width: 240,
          height: 160,
          fill: "#f43f5e",
          radius: 16,
          opacity: 0.8,
          blendMode: "screen",
        }),
      ),
    );
  },
});
