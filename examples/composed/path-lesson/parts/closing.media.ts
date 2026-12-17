import { label } from "../../labels.js";
import { define, Frame } from "@foxworth/superimg";

export default define({
  config: { width: 1280, height: 720 },
  render() {
    return Frame(
      { id: "closing", width: 1280, height: 720, fill: "#f2b35f" },
      label("ONE QUESTION.", { x: 0, y: 278, width: 1280 }, { size: 68, color: "#142328", align: "center" }),
      label("TWO WAYS IN.", { x: 0, y: 360, width: 1280 }, { size: 68, color: "#142328", align: "center" }),
    );
  },
});
