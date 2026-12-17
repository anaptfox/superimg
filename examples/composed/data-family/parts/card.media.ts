import { label } from "../../labels.js";
import { video, Frame } from "@foxworth/superimg";

export interface CardData extends Record<string, unknown> {
  label: string;
  color: string;
  frames: number;
}

export default video<CardData>({
  size: { width: 1280, height: 720 },
  fps: 25,
  duration: "25f", // Authoring preview; each occurrence resolves its own duration.
  sample: { label: "SAMPLE", color: "#78c9b0", frames: 25 },
  resolve({ data }) {
    if (!Number.isSafeInteger(data.frames) || data.frames < 1) {
      throw new TypeError("Card frames must be a positive integer");
    }
    return { duration: `${data.frames}f` };
  },
  render(ctx) {
    const progress = ctx.timeline.progress;
    const x = 140 + progress * 900;
    return Frame(
      { id: "card", width: 1280, height: 720, fill: "#101820", overflow: "hidden" },
      label(ctx.data.label, { x: 110, y: 90, width: 1060 }, { size: 72, color: "#f4f1ea" }),
      Frame({ x: Number(x.toFixed(1)), y: 340, width: 100, height: 100, radius: 50, fill: ctx.data.color }),
      label(`LOCAL FRAME ${ctx.timeline.frame} / ${ctx.data.frames}`, { x: 110, y: 621, width: 1060 }, { size: 24, color: "#f4f1ea", weight: 500 }),
    );
  },
});
