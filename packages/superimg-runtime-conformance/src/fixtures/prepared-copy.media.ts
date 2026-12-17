import { Frame, Stack, Text, video } from "@foxworth/superimg";

export default video({
  size: { width: 480, height: 320 },
  fps: 30,
  duration: "12f",
  sample: { title: "Today's menu", price: "$12" },
  render(ctx) {
    return Frame(
      { width: 480, height: 320, fill: "#ffffff" },
      Stack(
        { width: 300, height: 320, gap: 12, align: "start" },
        Text({ id: "title", size: 28, color: "#111111" }, ctx.data.title),
        Text({ id: "detail", size: 16, color: "#444444" }, "Lunch specials"),
        Frame({ id: "rule", fill: "#123456", width: 280, height: 2 }),
      ),
      Frame(
        { x: 320, y: 0, width: 140, height: 100 },
        Text({ id: "price", align: "right", size: 20, color: "#111111" }, ctx.data.price),
      ),
    );
  },
});
