// Responsive version of examples/marketing/lower-thirds. The paper follows
// the speaker copy, including when an editor changes it mid-transition.
import { Frame, Stack, Text, video } from "@foxworth/superimg";

export default video({
  size: { width: 720, height: 405 },
  duration: "4s",
  fps: 30,
  sample: {
    name: "Jane Doe",
    title: "Senior Engineer, Acme Corp",
    accentColor: "#C8452F",
    inset: 24,
  },
  render(ctx) {
    const d = ctx.director({ enter: "0.85s", hold: "2.5s", exit: "0.65s" });
    const enter = d.tween(0, 1, { during: "enter", easing: "easeOutCubic" });
    const exit = d.tween(0, 1, { during: "exit", easing: "easeInCubic" });
    const open = enter - exit;
    const rule = d.tween(4, 120, { during: "enter", at: "25%", for: "75%", easing: "easeOutCubic" });
    const ink = { fontFamily: "Inter", color: "#17140F" };
    return Frame(
      { id: "stage", width: "fill", height: "fill", pad: { x: ctx.data.inset } },
      Stack(
        { width: "fill", height: "fill", justify: "end", pad: { bottom: 24 - 420 * (1 - open) } },
        Stack(
          {
            id: "paper",
            width: "fill",
            fill: "#F2ECE1",
            gap: 4 + 6 * open,
            pad: { x: 18 + 24 * (1 - open), y: 16 },
          },
          Frame({
            id: "rule",
            height: 5,
            width: rule,
            fill: ctx.data.accentColor,
            style: { opacity: 0.4 + 0.55 * open },
          }),
          Text({ id: "speaker", entity: "speaker", ...ink, size: 34, weight: 700 }, ctx.data.name),
          Text({ id: "role", ...ink, size: 17, weight: 400 }, ctx.data.title),
        ),
      ),
    );
  },
});
