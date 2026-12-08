import { video, Frame, Fill, Text } from "@foxworth/superimg";

export default video({
  size: { width: 640, height: 360 },
  fps: 30,
  duration: 1,
  render() {
    return Frame(
      { id: "root", width: 640, height: 360 },
      Fill({ id: "bg", color: "#f8fafc" }),
      // Diamond-masked crimson tile
      Frame({
        id: "diamond-mask",
        x: 60,
        y: 60,
        width: 160,
        height: 160,
        fill: "#ef4444",
        mask: { kind: "path", d: "M 80 0 L 160 80 L 80 160 L 0 80 Z" },
      }),
      // Elevated shadowed emerald card
      Frame({
        id: "shadow-card",
        x: 280,
        y: 60,
        width: 280,
        height: 140,
        fill: "#10b981",
        radius: 20,
        shadow: { color: "rgba(15, 23, 42, 0.35)", offsetX: 0, offsetY: 16, blur: 24 },
      }),
      // Multi-style inline rich text runs
      Text({
        id: "rich-runs",
        x: 60,
        y: 268,
        width: 520,
        size: 32,
        color: "#0f172a",
        fontFamily: "Helvetica, Arial, sans-serif",
        runs: [
          "Build ",
          { text: "Native", color: "#2563eb", weight: 700 },
          " Once",
        ],
      }),
    );
  },
});
