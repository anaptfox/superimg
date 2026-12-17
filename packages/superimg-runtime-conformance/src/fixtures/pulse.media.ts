import { Frame, video } from "@foxworth/superimg";

export default video({
  size: { width: 64, height: 16 },
  fps: 60,
  duration: "61f",
  sample: { useInput: false, progress: 0 },
  render(ctx) {
    const p = ctx.data.useInput ? Math.max(0, Math.min(1, ctx.data.progress)) : ctx.timeline.progress;
    const x = Math.round(48 * (1 - (1 - p) ** 3));
    return Frame(
      { id: "stage", width: 64, height: 16, fill: "#000000" },
      Frame({
        id: "marker", entity: "game:marker",
        sourceRef: "pulse.media.ts#marker",
        semantic: { origin: { file: "pulse.media.ts", blockId: "marker" } },
        x, y: 0, width: 16, height: 16, fill: "#ff0000",
      }),
    );
  },
});
