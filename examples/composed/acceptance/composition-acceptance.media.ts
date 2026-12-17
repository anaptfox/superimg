import { define, Frame, Text } from "@foxworth/superimg";
import { time, together } from "@foxworth/superimg/compose";

const fps = 10;
const size = { width: 320, height: 180 } as const;

function panel(id: string, color: string, label: string, duration: `${number}f`) {
  return define({
    config: { width: 160, height: 180, fps, duration },
    render(ctx) {
      return Frame(
        { id, width: "fill", height: "fill", fill: color, align: "center", justify: "center" },
        Text({ size: 20, weight: 700, color: "#fff" }, `${label}:${ctx.timeline.frame}`),
      );
    },
  });
}

// A deliberately small retained fixture: the right leaf ends at frame 5 and
// holds while the left leaf continues through frame 10.
const scene = together([
  { id: "left", content: panel("left", "#d92828", "LEFT", "10f"), rect: { x: 0, y: 0, width: 160, height: 180 }, fit: "contain" },
  { id: "right", content: panel("right", "#204cce", "RIGHT", "5f"), rect: { x: 160, y: 0, width: 160, height: 180 }, fit: "contain" },
], { end: "hold" });

export default time(scene, { size, fps });
