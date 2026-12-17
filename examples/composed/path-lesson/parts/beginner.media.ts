import { label } from "../../labels.js";
import { define, Frame, Vector, vector } from "@foxworth/superimg";

export default define({
  config: { width: 1280, height: 720, fps: 25, duration: "40f" },
  render(ctx) {
    const frame = ctx.timeline.frame;
    const x = 180 + frame * 18;
    return Frame(
      { id: "beginner-explanation", width: 1280, height: 720, overflow: "hidden", fill: "#e6dec9" },
      label("BEGINNER · LIGHT TRAVELS FASTER THAN THE EARTH TURNS", { x: 100, y: 90, width: 950, height: 96 }, { size: 32, color: "#142328", weight: 600 }),
      Vector({ width: 1280, height: 720 },
        vector.circle({ cx: 175, cy: 405, r: 55, fill: "#f2b35f" }),
        vector.path({ d: `M${x} 390 l90 -25.81 v24 l-90 25.81 Z`, fill: "#142328" })),
      label("The Sun stays in place. Your viewpoint moves.", { x: 100, y: 658, width: 1080 }, { size: 18, color: "#142328", weight: 600 }),
    );
  },
});
