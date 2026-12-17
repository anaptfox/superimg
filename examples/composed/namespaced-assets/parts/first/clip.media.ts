import { label } from "../../../labels.js";
import { Frame, Image, image } from "@foxworth/superimg";

export default image({
  size: { width: 640, height: 360 },
  // This local key intentionally also appears in the second child.
  assets: {
    logo: {
      bytes: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="42" fill="#ef4444"/></svg>'),
      mimeType: "image/svg+xml",
    },
  },
  render(ctx) {
    return Frame(
      { width: 640, height: 360, fill: "#18223a" },
      Frame({ x: 248, y: 34, width: 144, height: 144 },
        Image({ src: ctx.asset("logo"), fit: "contain", alt: "red circle logo" })),
      label("first — red circle", { x: 0, y: 245, width: 640 }, { size: 48, color: "#fff", align: "center" }),
    );
  },
});
