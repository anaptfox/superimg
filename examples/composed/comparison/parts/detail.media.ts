import { label } from "../../labels.js";
import { define, Frame, Vector, vector } from "@foxworth/superimg";

export default define({
  config: { width: 640, height: 360, fps: 25, duration: "48f" },
  render(ctx) {
    const frame = ctx.timeline.frame;
    const scale = 1 + frame * 0.014;
    return Frame(
      { id: "detail", width: 640, height: 360, overflow: "hidden", fill: "#f0bc65" },
      label("DETAIL · PICTURE IN PICTURE", { x: 20, y: 16, width: 600 }, { size: 20, letterSpacing: 2, color: "#182026" }),
      Vector({ width: 640, height: 360 },
        vector.circle({ cx: 320, cy: 190.8, r: 46 * scale, fill: "none", stroke: "#182026", strokeWidth: 8 * scale })),
      label(`FRAME ${frame}`, { x: 20, y: 330, width: 600 }, { size: 13, color: "#182026" }),
    );
  },
});
