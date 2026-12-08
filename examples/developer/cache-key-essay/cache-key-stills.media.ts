import { collection, image } from "@foxworth/superimg";
import { firstTitle, type LessonStep } from "./lesson.mts";
import { loadStills } from "./stills.server.mts";
import { essayFrame, panel, stage } from "./panels.js";

export default collection({
  entries: loadStills,
  media: image<LessonStep>({
    size: stage,
    render({ data, width, height, measureText }) {
      const result = panel(data, Math.round(width * 0.86), Math.round(height * 0.55), 90, {
        ...(measureText === undefined ? {} : { measurer: measureText }),
      });
      return essayFrame(width, height, firstTitle, result.artwork);
    },
  }),
});
