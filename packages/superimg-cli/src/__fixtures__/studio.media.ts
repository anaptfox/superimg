import { video, Fill } from "@foxworth/superimg";

export default video({
  size: { width: 64, height: 64 },
  duration: "4s",
  fps: 30,
  render: ctx => Fill({ color: `rgb(${Math.round(ctx.timeline.progress * 255)},80,160)` }),
});
