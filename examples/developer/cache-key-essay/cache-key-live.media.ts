import { defineInteractive, type InteractiveRenderContext } from "@foxworth/superimg/interactive";
import { firstTitle, lesson } from "./lesson.mts";
import { essayFrame, panel, stage } from "./panels.js";

export interface EssayData {
  fenceId?: string;
  ttl: number;
}

const fences = new Map(lesson.map((fence) => [fence.id, fence]));
export const initialData: EssayData = { ttl: 90 };

export default defineInteractive<EssayData>({
  size: stage,
  sample: initialData,
  guide: {
    id: "cache-key",
    steps: lesson.map(({ id, label, seconds, note, prompt }) => ({
      id, label, duration: `${seconds}s`, scene: {}, data: { fenceId: id },
      ...(note === undefined ? {} : { note }),
      ...(prompt === undefined ? {} : { prompt }),
    })),
  },
  render({ data, width, height, measureText }: InteractiveRenderContext<EssayData>) {
    const fence = fences.get(data.fenceId ?? "normalize") ?? fences.get("normalize")!;
    const result = panel(fence, Math.round(width * 0.86), Math.round(height * 0.55), data.ttl, {
      live: true,
      ...(measureText === undefined ? {} : { measurer: measureText }),
    });
    return essayFrame(width, height, firstTitle, result.artwork,
      fence.id === "expire" ? "Drag the lifetime value to choose 30–300 seconds." : undefined);
  },
});
