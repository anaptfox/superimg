import { time } from "@foxworth/superimg/compose";
import { comparison, comparisonFps, comparisonSize } from "./comparison.js";

export default time(comparison, { size: comparisonSize, fps: comparisonFps });
