import { label } from "../../labels.js";
import { define, Frame } from "@foxworth/superimg";

export default define({
  config: { width: 640, height: 720, fps: 25, duration: "72f" },
  render(ctx) {
    const frame = ctx.timeline.frame;
    const y = 190 + Math.sin(frame / 8) * 90;
    return Frame(
      { id: "alternative", width: 640, height: 720, overflow: "hidden", fill: "#272d48" },
      label("ALTERNATIVE", { x: 28, y: 24, width: 584 }, { size: 25, weight: 600, letterSpacing: 3, color: "#f4f1ea" }),
      Frame({ x: 293, y: Number(y.toFixed(1)), width: 56, height: 180, radius: 28, fill: "#b5a5eb" }),
      label(`FRAME ${frame}`, { x: 28, y: 682, width: 584 }, { size: 15, weight: 600, color: "#f4f1ea" }),
    );
  },
});
