import { video, Frame, Fill, Stack, Text } from "@foxworth/superimg";

export default video({
  size: { width: 640, height: 360 },
  fps: 30,
  duration: 1,
  render(ctx) {
    const t = ctx.timeline.progress;
    return Frame(
      { id: "root", width: 640, height: 360 },
      Fill({
        id: "bg",
        gradient: {
          kind: "linear",
          angle: 135,
          stops: ["#0f172a 0%", "#1e293b 100%"],
        },
      }),
      Frame(
        {
          id: "card",
          x: 48,
          y: 44,
          width: 544,
          height: 272,
          fill: "#111827",
          radius: 24,
          border: "2px solid #334155",
        },
        Stack(
          { direction: "column", gap: 16, pad: 32, width: "fill", height: "fill" },
          Frame({
            id: "accent-bar",
            width: Math.round(120 + t * 240),
            height: 12,
            fill: "#38bdf8",
            radius: 6,
          }),
          Text(
            {
              id: "title",
              size: 36,
              weight: 700,
              color: "#f8fafc",
              fontFamily: "Helvetica, Arial, sans-serif",
            },
            "SuperImg Native",
          ),
          Text(
            {
              id: "subtitle",
              size: 18,
              weight: 400,
              color: "#94a3b8",
              fontFamily: "Helvetica, Arial, sans-serif",
            },
            "One program across Web and Apple.",
          ),
        ),
      ),
    );
  },
});
