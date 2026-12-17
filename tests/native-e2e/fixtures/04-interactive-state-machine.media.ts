import { video, Frame, Fill, Text } from "@foxworth/superimg";

export default video({
  size: { width: 640, height: 360 },
  fps: 30,
  duration: 2,
  inputs: {
    label: { kind: "string", default: "Launch" },
    accent: { kind: "color", default: "#38bdf8" },
    progress: { kind: "number", default: 0.5, min: 0, max: 1 },
    compact: { kind: "boolean", default: false },
    theme: { kind: "enum", values: ["dark", "light"] as const, default: "dark" },
    activate: { kind: "trigger" },
  },
  sample: {
    label: "Launch",
    accent: "#38bdf8",
    progress: 0.5,
    compact: false,
    theme: "dark",
  },
  render(ctx) {
    const label = String((ctx.data as Record<string, unknown>)?.label ?? "Launch");
    const accent = String((ctx.data as Record<string, unknown>)?.accent ?? "#38bdf8");
    const t = ctx.timeline.progress;
    return Frame(
      { id: "root", width: 640, height: 360 },
      Fill({ id: "bg", color: "#0f172a" }),
      Frame(
        {
          id: "cta-button",
          entity: "cta",
          x: 160 + Math.round(t * 80),
          y: 130,
          width: 240,
          height: 96,
          fill: accent,
          radius: 20,
        },
        Frame(
          { id: "cta-label-box", x: 24, y: 28, width: 192 },
          Text(
            {
              id: "cta-label",
              width: 192,
              size: 32,
              weight: 700,
              align: "center",
              color: "#0f172a",
              fontFamily: "Helvetica, Arial, sans-serif",
            },
            label,
          ),
        ),
      ),
    );
  },
});
