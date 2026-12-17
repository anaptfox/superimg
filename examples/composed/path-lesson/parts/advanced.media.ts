import { label } from "../../labels.js";
import { define, Frame, Vector, vector } from "@foxworth/superimg";

export default define({
  config: { width: 1280, height: 720, fps: 25, duration: "80f" },
  render(ctx) {
    const frame = ctx.timeline.frame;
    const angle = (frame * 4.5) % 360;
    return Frame(
      { id: "advanced-explanation", width: 1280, height: 720, overflow: "hidden", fill: "#17253b" },
      label("ADVANCED · PARALLAX FROM A ROTATING REFERENCE FRAME", { x: 96, y: 70, width: 1088, height: 84 }, { size: 31, weight: 600, color: "#eff3f5" }),
      Vector({ width: 1280, height: 720 },
        vector.ellipse({ cx: 640, cy: 374.4, rx: 201, ry: 126, fill: "none", stroke: "#65819c", strokeWidth: 2, transform: `rotate(${angle} 640 374.4)` }),
        vector.circle({ cx: 640, cy: 374.4, r: 18, fill: "#f2b35f" }),
        vector.circle({ cx: 820, cy: 370.4, r: 14, fill: "#86d4bd" })),
      label("Observed angular motion combines orbital translation, rotation, and the observer's changing line of sight.", { x: 96, y: 642, width: 1088 }, { size: 20, weight: 600, color: "#b2c1cb" }),
    );
  },
});
