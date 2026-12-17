import { label } from "../../labels.js";
import { define, Frame } from "@foxworth/superimg";

export default define({
  config: { width: 1200, height: 675 },
  render() {
    return Frame(
      { id: "opener", width: 1200, height: 675, fill: "#101820" },
      label("THE SMALL SIGNAL", { x: 0, y: 255, width: 1200 }, { size: 68, color: "#f4f1ea", align: "center" }),
      label("A STORY IN THREE PARTS", { x: 0, y: 337, width: 1200 }, { size: 68, color: "#78c9b0", align: "center" }),
    );
  },
});
