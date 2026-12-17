import { Frame, Stack, Text, video } from "@foxworth/superimg";

export default video({
  size: { width: 640, height: 400 },
  fps: 30,
  duration: "12f",
  sample: { title: "Autumn market", detail: "Saturday", price: "$18" },
  render(ctx) {
    const regular = { fontFamily: "Inter", size: 16, weight: 400, color: "#344332" };
    return Frame(
      { id: "page", width: "fill", height: "fill", fill: "#faf7ed", pad: 20 },
      Stack(
        { width: "fill", height: "fill", gap: 16, justify: "center", align: "start" },
        Text({ id: "title", ...regular, weight: 700, size: 30 }, ctx.data.title),
        Frame({ id: "rule", width: "fill", height: 2, fill: "#4d724e" }),
        Stack(
          { direction: "row", width: "fill", gap: 8, justify: "space-between", align: "center" },
          Text({ ...regular, id: "detail", maxWidth: 165 }, ctx.data.detail),
          Text({ ...regular, id: "price", weight: 700 }, ctx.data.price),
        ),
        Stack(
          { width: "fill", columns: 2, gap: 12 },
          Frame(
            { id: "a", pad: 10, fill: "#e2ebcf" },
            Text({ id: "note", ...regular }, "Local producers and seasonal fruit"),
          ),
          Frame(
            { id: "b", pad: 10, fill: "#efe5c7" },
            Text({ id: "pickup", ...regular }, "Pick up before noon"),
          ),
        ),
      ),
    );
  },
});
