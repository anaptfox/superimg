import { label } from "../../labels.js";
import { define, Frame } from "@foxworth/superimg";

export default define({
  config: { width: 1200, height: 675 },
  render() {
    return Frame(
      { id: "result", width: 1200, height: 675, fill: "#f4f1ea" },
      label("RESULT", { x: 0, y: 276, width: 1200 }, { size: 72, color: "#101820", align: "center" }),
      label("THE SIGNAL ARRIVES", { x: 0, y: 362, width: 1200 }, { size: 30, color: "#287965", align: "center" }),
    );
  },
});
