//! Lantern Fox — Live `defineInteractive()` experience + scripted `recordPath()` keyframes.

import {
  defineInteractive,
  recordPath,
  type InteractivePathKeyframe,
} from "@foxworth/superimg/interactive";
import {
  FOX_STATE_MACHINE,
  LANTERN_FOX_INPUTS,
  renderLanternFox,
  type LanternFoxRenderData,
} from "./rig.js";

export const lanternFoxInteractive = defineInteractive<LanternFoxRenderData>({
  size: { width: 1280, height: 720 },
  inputs: LANTERN_FOX_INPUTS,
  sample: LANTERN_FOX_INPUTS.defaults(),
  stateMachine: FOX_STATE_MACHINE,
  guide: {
    id: "lantern-fox-guide",
    steps: [
      {
        id: "arrival",
        label: "Quiet Hearth",
        note: "Idle breathing and soft feathered lantern glow",
        duration: "2s",
        scene: {},
        data: { mood: "idle", warmth: 0.72, wind: 0.25 },
      },
      {
        id: "curious",
        label: "Ear Perk",
        note: "Apple spring lifts ears and tilts head toward the lantern",
        duration: "2s",
        scene: {},
        data: { mood: "curious", warmth: 0.85, wind: 0.45 },
      },
      {
        id: "poke-interrupt",
        label: "Mid-Flight Interrupt",
        note: "Poke triggers a puffed brush tail, then interrupts cleanly into cozy",
        duration: "2s",
        scene: {},
        data: { mood: "puffed", warmth: 0.96, wind: 0.7 },
      },
      {
        id: "cozy-settle",
        label: "Cozy Settle",
        note: "Eyes close into warm crescents while the trim orbit continues gliding",
        duration: "2s",
        scene: {},
        data: { mood: "cozy", warmth: 0.68, wind: 0.3 },
      },
    ],
  },
  render(ctx) {
    return renderLanternFox(ctx);
  },
});

/**
 * Deterministic recorded walkthrough exercising mid-flight interruption:
 * `poke` fires at 3.10s (360ms spring), and `cozy` interrupts it 180ms later
 * at 3.28s before the puff finishes — verifying smooth pose retargeting.
 */
export const LANTERN_FOX_RECORDED_KEYFRAMES: readonly InteractivePathKeyframe<LanternFoxRenderData>[] = [
  { atSeconds: 0.0, data: { warmth: 0.72, wind: 0.25, showCallouts: true } },
  { atSeconds: 1.2, trigger: "curious", data: { warmth: 0.85, wind: 0.45 } },
  { atSeconds: 3.1, trigger: "poke", data: { warmth: 0.96, wind: 0.72 } },
  { atSeconds: 3.28, trigger: "cozy", data: { warmth: 0.74, wind: 0.34 } },
  { atSeconds: 5.5, trigger: "curious", data: { warmth: 0.82, wind: 0.42 } },
  { atSeconds: 6.7, trigger: "idle", data: { warmth: 0.76, wind: 0.35 } },
];

/** Deterministic `VideoDefinition` compiled directly from the live interactive experience. */
export const recordedLanternFoxVideo = recordPath(
  lanternFoxInteractive,
  LANTERN_FOX_RECORDED_KEYFRAMES,
  {
    stateMachine: FOX_STATE_MACHINE,
    durationSeconds: 8,
    fps: 30,
  },
);

export default lanternFoxInteractive;
