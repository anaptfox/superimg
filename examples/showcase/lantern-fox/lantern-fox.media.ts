//! Lantern Fox — Flagship Interactive Mascot & Native Widget (`*.media.ts`).
//!
//! Run with:
//!   just cli check examples/showcase/lantern-fox/lantern-fox.media.ts --craft --target native
//!   just cli inspect examples/showcase/lantern-fox/lantern-fox.media.ts --review
//!   pnpm exec tsx examples/showcase/lantern-fox/verify.mts

import { video } from "@foxworth/superimg";
import {
  DEMO_STATE_EVENTS,
  FOX_STATE_MACHINE,
  LANTERN_FOX_INPUTS,
  renderLanternFox,
  type LanternFoxRenderData,
} from "./rig.js";

export { DEMO_STATE_EVENTS, FOX_STATE_MACHINE, LANTERN_FOX_INPUTS, renderLanternFox };
export {
  lanternFoxInteractive,
  recordedLanternFoxVideo,
  LANTERN_FOX_RECORDED_KEYFRAMES,
} from "./lantern-fox.interactive.js";

export default video<LanternFoxRenderData>({
  inputs: LANTERN_FOX_INPUTS,
  size: { width: 1280, height: 720 },
  fps: 30,
  duration: "8s",
  editions: {
    square: { size: { width: 1080, height: 1080 } },
    portrait: { size: { width: 1080, height: 1920 } },
  },
  render: renderLanternFox,
});
