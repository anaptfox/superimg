import { label } from "../../labels.js";
import { define, Frame } from "@foxworth/superimg";

export default define({
  config: { width: 1200, height: 675, fps: 25, duration: "7f" },
  render(ctx) {
    const frame = ctx.timeline.frame;
    const x = 180 + frame * 110;
    return Frame(
      { id: "demo", width: 1200, height: 675, fill: "#183a43" },
      label("CHAPTER · THE DEMONSTRATION", { x: 80, y: 64, width: 1040 }, { size: 38, weight: 600, color: "#f4f1ea" }),
      Frame({ x, y: 300, width: 90, height: 90, radius: 45, fill: "#78c9b0" }),
      label(`LOCAL FRAME ${frame}`, { x: 80, y: 589, width: 1040 }, { size: 22, weight: 600, color: "#f4f1ea", align: "right" }),
    );
  },
});
