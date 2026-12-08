import { time } from "@foxworth/superimg/compose";
import { mixedMedia, mixedMediaFps, mixedMediaSize } from "./mixed-media.js";

export default time(mixedMedia, { size: mixedMediaSize, fps: mixedMediaFps });
