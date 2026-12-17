import { label } from "../../labels.js";
import { define, Frame } from "@foxworth/superimg";

export default define({
  config: { width: 1280, height: 720 },
  render() {
    return Frame(
      { id: "question", width: 1280, height: 720, fill: "#142328" },
      label("WHY DOES THE SHADOW", { x: 0, y: 263, width: 1280 }, { size: 62, color: "#f2eee5", align: "center" }),
      label("MOVE BEFORE THE SUN?", { x: 0, y: 334, width: 1280 }, { size: 62, color: "#f2b35f", align: "center" }),
      label("CHOOSE YOUR EXPLANATION", { x: 0, y: 433, width: 1280 }, { size: 20, letterSpacing: 3.6, color: "#9aafa9", align: "center" }),
    );
  },
});
