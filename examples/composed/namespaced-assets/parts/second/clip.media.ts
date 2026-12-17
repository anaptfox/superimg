import { label } from "../../../labels.js";
import { Frame, Image, image } from "@foxworth/superimg";

export default image({
  size: { width: 640, height: 360 },
  // Same local key, separate bytes and source directory.
  assets: {
    logo: {
      bytes: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="8" y="8" width="84" height="84" rx="12" fill="#22d3ee"/></svg>'),
      mimeType: "image/svg+xml",
    },
  },
  render(ctx) {
    return Frame(
      { width: 640, height: 360, fill: "#37213b" },
      Frame({ x: 248, y: 34, width: 144, height: 144 },
        Image({ src: ctx.asset("logo"), fit: "contain", alt: "cyan square logo" })),
      label("second — cyan square", { x: 0, y: 245, width: 640 }, { size: 48, color: "#fff", align: "center" }),
    );
  },
});
