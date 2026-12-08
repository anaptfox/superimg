import { Fill, Frame, Text, video } from "@foxworth/superimg";

export default video({
  size: { width: 160, height: 80 },
  duration: "5f",
  fps: 10,
  state: { init: () => 0, step: count => count + 2 },
  render(ctx) {
    const frame = ctx.time.frame;
    ctx.report("count", ctx.state);
    return Frame({ width: ctx.width, height: ctx.height },
      Fill({ color: "#fff" }),
      Text({ id: "sample", color: "#000" }, `${frame}:${ctx.state}`));
  },
});
