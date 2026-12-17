import { label } from "../labels.js";
import { define, Frame, Vector, vector } from "@foxworth/superimg";
import { together } from "@foxworth/superimg/compose";

const fps = 25;

function movingPanel(id: string, labelText: string, color: string, duration: `${number}f`) {
  return define({
    config: { width: 640, height: 720, fps, duration },
    render(ctx) {
      const x = Math.round(76 + ctx.timeline.progress * 430);
      return Frame(
        { id, width: 640, height: 720, fill: color, overflow: "hidden" },
        label(labelText, { x: 36, y: 36, width: 568 }, { size: 32, color: "#fff" }),
        Frame({ x, y: 330, width: 66, height: 66, radius: 33, fill: "#fff" }),
      );
    },
  });
}

const baseline = movingPanel("baseline", "BASELINE", "#173e4a", "100f");
const alternative = movingPanel("alternative", "ALTERNATIVE", "#39345f", "72f");

const detail = define({
  config: { width: 640, height: 360, fps, duration: "48f" },
  render(ctx) {
    const scale = Number((1 + ctx.timeline.progress * 0.4).toFixed(2));
    return Frame(
      { id: "detail", width: 640, height: 360, fill: "#f2c15f", overflow: "hidden" },
      label("DETAIL", { x: 28, y: 24, width: 584 }, { size: 30, color: "#222338" }),
      Vector({ width: 640, height: 360 },
        vector.circle({ cx: 320, cy: 194.4, r: 53.5 * scale, stroke: "#222338", strokeWidth: 12 * scale, fill: "none" })),
    );
  },
});

// The nested Program uses its outer 960×540 placement as its canvas.
const split = together([
  { id: "baseline", content: baseline, rect: { x: 0, y: 0, width: 480, height: 540 }, fit: "contain" },
  { id: "alternative", content: alternative, rect: { x: 480, y: 0, width: 480, height: 540 }, fit: "contain" },
], { end: "hold" });

// The whole split becomes one placed child. Its children keep their own IDs,
// local clocks, and inner rectangles after this outer fit is applied.
export const nestedComparison = together([
  { id: "split", content: split, rect: { x: 64, y: 54, width: 960, height: 540 }, fit: "contain" },
  { id: "detail", content: detail, rect: { x: 920, y: 450, width: 300, height: 169 }, fit: "cover" },
], { end: "hold" });
