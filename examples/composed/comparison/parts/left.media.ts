import { label } from "../../labels.js";
import { define, Frame } from "@foxworth/superimg";

export default define({
  config: { width: 640, height: 720, fps: 25, duration: "100f" },
  render(ctx) {
    const frame = ctx.timeline.frame;
    const x = 45 + frame * 5.3;
    return Frame(
      { id: "baseline", width: 640, height: 720, overflow: "hidden", fill: "#183a43" },
      label("BASELINE", { x: 28, y: 24, width: 584 }, { size: 25, weight: 600, letterSpacing: 3, color: "#f4f1ea" }),
      Frame({ x, y: 320, width: 54, height: 54, radius: 27, fill: "#78c9b0" }),
      label(`FRAME ${frame}`, { x: 28, y: 682, width: 584 }, { size: 15, weight: 600, color: "#f4f1ea" }),
    );
  },
});
