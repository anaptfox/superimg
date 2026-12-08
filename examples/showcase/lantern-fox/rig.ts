//! Lantern Fox — Shared pure vector rig, ViewModel inputs, Apple-spring state
//! machine, and responsive spatial callout layout.
//!
//! 100% pure 7-primitive + typed Vector output (`nativePortable: true`):
//! runs identically across Web DOM, MP4/PNG/SVG export, Apple Metal, and Android Skia.

import {
  Fill,
  Frame,
  Stack,
  Text,
  Vector,
  defineInputs,
  getSafeBox,
  input,
  measureVectorBounds,
  vector,
  type InferInputs,
  type MediaElement,
  type RenderContext,
} from "@foxworth/superimg";
import {
  clamp,
  defineStateMachine,
  evaluateStateMachine,
  lerp,
  mix,
  morphPath,
  resolveSpatialLayout,
  type SpatialObstacle,
  type StateMachineEvaluation,
  type StateMachineEvent,
} from "@foxworth/superimg/stdlib";

export const LANTERN_FOX_INPUTS = defineInputs({
  mood: input.enum(["idle", "curious", "puffed", "cozy"] as const, "idle", {
    label: "Mood",
  }),
  warmth: input.number(0.76, {
    min: 0,
    max: 1,
    step: 0.05,
    label: "Lantern warmth",
  }),
  wind: input.number(0.35, {
    min: 0,
    max: 1,
    step: 0.05,
    label: "Night breeze",
  }),
  showCallouts: input.boolean(true, {
    label: "Spatial callouts",
  }),
  accent: input.color("#f59e0b", {
    label: "Lantern glow",
  }),
  poke: input.trigger({
    label: "Poke fox",
  }),
  pulseLantern: input.trigger({
    label: "Pulse lantern",
  }),
});

export type LanternFoxInputs = InferInputs<typeof LANTERN_FOX_INPUTS.fields>;

export type LanternFoxStateValues = {
  readonly earPerk: number;
  readonly tailPuff: number;
  readonly headTilt: number;
  readonly crouch: number;
  readonly flameScale: number;
  readonly blink: number;
};

export type LanternFoxRenderData = LanternFoxInputs & {
  /** Optional evaluation injected by `recordPath(..., { stateMachine })`. */
  readonly stateMachine?: StateMachineEvaluation<string, LanternFoxStateValues>;
};

/**
 * Pure interruptible state machine using Apple perceptual springs
 * (`{ duration, bounce }`). Every state is reachable and has return edges so
 * `lintStateMachine()` reports zero deadlocks or sinks.
 */
export const FOX_STATE_MACHINE = defineStateMachine({
  id: "lantern-fox",
  initial: "idle",
  states: {
    idle: {
      earPerk: 0.2,
      tailPuff: 0.12,
      headTilt: 0,
      crouch: 0,
      flameScale: 0.94,
      blink: 0,
    },
    curious: {
      earPerk: 0.92,
      tailPuff: 0.28,
      headTilt: -10,
      crouch: 0.08,
      flameScale: 1.06,
      blink: 0,
    },
    puffed: {
      earPerk: 1,
      tailPuff: 1,
      headTilt: 8,
      crouch: 0.22,
      flameScale: 1.24,
      blink: 0.15,
    },
    cozy: {
      earPerk: 0.06,
      tailPuff: 0.62,
      headTilt: 6,
      crouch: 0.34,
      flameScale: 0.88,
      blink: 1,
    },
  },
  transitions: [
    { from: "*", to: "puffed", trigger: "poke", easing: { duration: 0.36, bounce: 0.34 }, interruptible: true },
    { from: "*", to: "curious", trigger: "curious", easing: { duration: 0.44, bounce: 0.24 }, interruptible: true },
    { from: "*", to: "cozy", trigger: "cozy", easing: { duration: 0.56, bounce: 0.16 }, interruptible: true },
    { from: "*", to: "idle", trigger: "idle", easing: { duration: 0.48, bounce: 0.18 }, interruptible: true },
    { from: "puffed", to: "curious", trigger: "settle", easing: { duration: 0.48, bounce: 0.2 }, interruptible: true },
    { from: "curious", to: "idle", trigger: "settle", easing: { duration: 0.5, bounce: 0.16 }, interruptible: true },
    { from: "cozy", to: "idle", trigger: "settle", easing: { duration: 0.52, bounce: 0.14 }, interruptible: true },
  ],
});

/**
 * Authored demonstration timeline events (including a deliberate mid-flight
 * interruption at t=3.28s, 0.18s after the poke at t=3.10s, proving smooth
 * spring retargeting with zero pose snap).
 */
export const DEMO_STATE_EVENTS: readonly StateMachineEvent[] = [
  { atSeconds: 1.2, trigger: "curious" },
  { atSeconds: 3.1, trigger: "poke" },
  { atSeconds: 3.28, trigger: "cozy" },
  { atSeconds: 5.5, trigger: "curious" },
  { atSeconds: 6.7, trigger: "idle" },
];

// Morphable SVG path pairs (mismatched segment counts are handled cleanly by morphPath).
const TAIL_SLEEK =
  "M 170 302 C 122 296 86 266 78 228 C 72 198 92 174 114 180 C 128 184 126 208 138 224 C 154 244 176 254 198 264 Z";
const TAIL_PUFFED =
  "M 170 302 C 102 312 48 274 44 218 C 40 162 82 126 126 138 C 156 146 164 182 178 212 C 190 236 198 250 206 262 Z";

const FLAME_CALM =
  "M 374 226 C 364 214 364 196 374 182 C 384 196 384 214 374 226 Z";
const FLAME_FLARE =
  "M 374 228 C 358 212 362 190 380 168 C 392 186 392 212 374 228 Z";

const ORBIT_PATH =
  "M 374 128 C 436 128 470 168 470 218 C 470 268 430 308 374 308 C 318 308 278 268 278 218 C 278 168 312 128 374 128 Z";

const BREEZE_RIBBON_A =
  "M 46 112 C 118 92 188 128 260 104 C 330 82 406 106 476 86";
const BREEZE_RIBBON_B =
  "M 64 358 C 148 342 222 372 308 352 C 382 334 440 356 496 340";

const RIG_SOURCE = "examples/showcase/lantern-fox/rig.ts";

function resolveStateEvaluation(
  data: Partial<LanternFoxRenderData>,
  seconds: number,
): StateMachineEvaluation<string, LanternFoxStateValues> {
  if (data.stateMachine) return data.stateMachine;

  const pokeCount = typeof data.poke === "number" ? data.poke : 0;
  const mood = data.mood ?? "idle";

  // When a live host has changed mood or fired a poke trigger, honor live state
  // directly while keeping smooth spring evaluation around the current beat.
  if (pokeCount > 0 || mood !== "idle") {
    const liveEvents: StateMachineEvent[] = [];
    if (mood !== "idle") {
      liveEvents.push({ atSeconds: 0, trigger: mood });
    }
    if (pokeCount > 0) {
      const cycle: readonly string[] = ["poke", "curious", "cozy", "idle"];
      const trigger = cycle[(pokeCount - 1) % cycle.length]!;
      liveEvents.push({ atSeconds: Math.max(0, seconds - 0.18), trigger });
    }
    return evaluateStateMachine(FOX_STATE_MACHINE, liveEvents, seconds) as StateMachineEvaluation<string, LanternFoxStateValues>;
  }

  return evaluateStateMachine(FOX_STATE_MACHINE, DEMO_STATE_EVENTS, seconds) as StateMachineEvaluation<string, LanternFoxStateValues>;
}

/**
 * Pure frame renderer shared by `lantern-fox.media.ts` (`video()`),
 * `lantern-fox.interactive.ts` (`defineInteractive()`), and `recordPath()`.
 */
export function renderLanternFox(ctx: RenderContext<LanternFoxRenderData>): MediaElement {
  const { width, height, timeline, reducedMotion } = ctx;
  const defaults = LANTERN_FOX_INPUTS.defaults();
  const data: LanternFoxRenderData = { ...defaults, ...(ctx.data ?? {}) };
  const t = timeline.seconds;
  const d = ctx.director({
    enter: "0.7s",
    showcase: `${Math.max(1.5, timeline.durationSeconds - 1.7)}s`,
    settle: "1.0s",
  });

  const evalState = resolveStateEvaluation(data, t);
  const v = evalState.values;

  const warmth = clamp(data.warmth, 0, 1);
  const wind = clamp(data.wind, 0, 1);
  const accent = data.accent || "#f59e0b";
  const pulseCount = typeof data.pulseLantern === "number" ? data.pulseLantern : 0;

  // Ambient sinusoidal life (honors reduced-motion preference).
  const motionScale = reducedMotion ? 0.15 : 1;
  const breathe = Math.sin(t * 2.1) * 0.5 + 0.5;
  const flicker = Math.sin(t * (4.5 + wind * 5.2)) * 0.5 + 0.5;
  const lanternPulseBoost = pulseCount > 0 ? 0.16 * (0.5 + 0.5 * Math.sin(t * 5 + pulseCount)) : 0;

  const enterP = d.in("enter");
  const isPortrait = height > width * 1.15;
  const isSquare = !isPortrait && Math.abs(width - height) < 120;
  const safe = getSafeBox(width, height, "broadcast");

  // Responsive stage canvas for the 520x420 storybook vector scene.
  const sceneVbW = 520;
  const sceneVbH = 420;
  const sceneMaxW = isPortrait ? safe.width * 0.96 : isSquare ? safe.width * 0.86 : safe.width * 0.62;
  const sceneMaxH = isPortrait ? safe.height * 0.44 : isSquare ? safe.height * 0.56 : safe.height * 0.72;
  const sceneScale = Math.min(sceneMaxW / sceneVbW, sceneMaxH / sceneVbH);
  const sceneW = Math.round(sceneVbW * sceneScale);
  const sceneH = Math.round(sceneVbH * sceneScale);
  const sceneX = Math.round(
    isPortrait
      ? (width - sceneW) / 2
      : isSquare
        ? (width - sceneW) / 2
        : safe.x + (safe.width - sceneW) * 0.52,
  );
  const sceneY = Math.round(
    isPortrait
      ? safe.y + safe.height * 0.24
      : isSquare
        ? safe.y + safe.height * 0.22
        : safe.y + (safe.height - sceneH) * 0.54,
  );

  // Morph paths driven by state machine & breeze.
  const tailD = morphPath(TAIL_SLEEK, TAIL_PUFFED, clamp(v.tailPuff ?? 0.12, 0, 1));
  const flameMorphT = clamp(0.18 + wind * 0.55 + flicker * 0.27 * motionScale, 0, 1);
  const flameD = morphPath(FLAME_CALM, FLAME_FLARE, flameMorphT);

  // Pose transforms from Apple-spring state machine.
  const earLift = (v.earPerk ?? 0.2) * 8;
  const headTilt = (v.headTilt ?? 0) * motionScale;
  const crouchY = (v.crouch ?? 0) * 10;
  const flameScale = (v.flameScale ?? 1) * (0.85 + warmth * 0.35 + lanternPulseBoost);
  const blink = clamp(v.blink ?? 0, 0, 1);

  // Trim-path constellation orbit & breeze ribbons.
  const orbitTrimEnd = lerp(0.12, 0.72, enterP);
  const orbitOffset = reducedMotion ? 0.08 : (t * (0.14 + wind * 0.22)) % 1;
  const breezeOffset = reducedMotion ? 0 : (t * (0.2 + wind * 0.35)) % 1;

  const haloRadius = 46 + warmth * 44 + breathe * 4 * motionScale + lanternPulseBoost * 24;
  const haloFeather = Math.round(14 + warmth * 18);

  // Build Fox vector subtree (separately measurable via measureVectorBounds!).
  const foxSubtree = vector.group(
    {
      id: "fox-group",
      entity: "fox",
      sourceRef: `${RIG_SOURCE}:230`,
      semantic: { origin: { file: RIG_SOURCE, line: 230, blockId: "foxSubtree" } },
      transform: { y: crouchY - breathe * 2.5 * motionScale },
    },
    // Morphing brush tail
    vector.path({
      d: tailD,
      fill: "#D96B27",
      stroke: "#24161A",
      strokeWidth: 3,
      strokeLinejoin: "round",
    }),
    // Cream tail tip highlight
    vector.ellipse({
      cx: lerp(102, 74, clamp(v.tailPuff ?? 0.12, 0, 1)),
      cy: lerp(206, 174, clamp(v.tailPuff ?? 0.12, 0, 1)),
      rx: lerp(16, 26, clamp(v.tailPuff ?? 0.12, 0, 1)),
      ry: lerp(12, 18, clamp(v.tailPuff ?? 0.12, 0, 1)),
      fill: "#FBF3E4",
      opacity: 0.94,
    }),
    // Seated fox torso
    vector.path({
      d: "M 164 316 C 154 276 168 232 204 220 C 238 208 268 234 272 276 C 276 300 268 316 254 318 Z",
      fill: "#E0742E",
      stroke: "#24161A",
      strokeWidth: 3,
    }),
    // Warm chest ruff
    vector.path({
      d: "M 206 238 C 228 234 252 252 252 284 C 240 296 218 296 204 282 C 198 268 198 248 206 238 Z",
      fill: "#FBF3E4",
    }),
    // Paws resting on hill
    vector.ellipse({ cx: 214, cy: 316, rx: 14, ry: 8, fill: "#2B1B1F" }),
    vector.ellipse({ cx: 248, cy: 316, rx: 14, ry: 8, fill: "#2B1B1F" }),
    // Articulated fox head
    vector.group(
      {
        id: "fox-head",
        transform: { rotate: headTilt, originX: 222, originY: 214 },
      },
      // Left ear
      vector.path({
        d: `M 186 190 L ${172 - earLift * 0.4} ${138 - earLift} L 214 170 Z`,
        fill: "#D96B27",
        stroke: "#24161A",
        strokeWidth: 3,
        strokeLinejoin: "round",
      }),
      vector.path({
        d: `M 189 182 L ${180 - earLift * 0.25} ${150 - earLift * 0.7} L 206 171 Z`,
        fill: "#F7C59F",
      }),
      // Right ear
      vector.path({
        d: `M 232 170 L ${262 + earLift * 0.35} ${134 - earLift} L 260 190 Z`,
        fill: "#D96B27",
        stroke: "#24161A",
        strokeWidth: 3,
        strokeLinejoin: "round",
      }),
      vector.path({
        d: `M 238 171 L ${255 + earLift * 0.25} ${148 - earLift * 0.7} L 254 183 Z`,
        fill: "#F7C59F",
      }),
      // Head silhouette
      vector.path({
        d: "M 178 196 C 180 166 206 154 232 158 C 258 162 276 184 274 206 C 272 224 252 238 224 238 C 194 238 176 220 178 196 Z",
        fill: "#E87D35",
        stroke: "#24161A",
        strokeWidth: 3,
      }),
      // Cheek fur & muzzle
      vector.path({
        d: "M 182 206 C 198 202 214 212 228 220 C 248 214 264 204 273 206 C 270 226 250 238 224 238 C 196 238 182 224 182 206 Z",
        fill: "#FBF3E4",
      }),
      // Eyes (open vs cozy crescent)
      blink > 0.55
        ? vector.group(
            {},
            vector.path({
              d: "M 202 198 Q 210 191 218 198",
              fill: "none",
              stroke: "#1C1418",
              strokeWidth: 3.2,
              strokeLinecap: "round",
            }),
            vector.path({
              d: "M 238 198 Q 246 191 254 198",
              fill: "none",
              stroke: "#1C1418",
              strokeWidth: 3.2,
              strokeLinecap: "round",
            }),
          )
        : vector.group(
            {},
            vector.circle({ cx: 210, cy: 196, r: 5.5, fill: "#1C1418" }),
            vector.circle({ cx: 212, cy: 194, r: 1.8, fill: "#FFFBEB" }),
            vector.circle({ cx: 246, cy: 196, r: 5.5, fill: "#1C1418" }),
            vector.circle({ cx: 248, cy: 194, r: 1.8, fill: "#FFFBEB" }),
          ),
      // Nose
      vector.ellipse({ cx: 230, cy: 215, rx: 6, ry: 4.2, fill: "#1C1418" }),
    ),
  );

  // Build Lantern vector subtree (separately measurable via measureVectorBounds!).
  const lanternSubtree = vector.group(
    {
      id: "lantern-group",
      entity: "lantern",
      sourceRef: `${RIG_SOURCE}:340`,
      semantic: { origin: { file: RIG_SOURCE, line: 340, blockId: "lanternSubtree" } },
      transform: { y: Math.sin(t * 1.7 + 0.6) * 3.5 * motionScale },
    },
    // Soft feathered outer hearth halo (native CIGaussianBlur / BlurMaskFilter / SVG feGaussianBlur)
    vector.circle({
      cx: 374,
      cy: 214,
      r: haloRadius,
      fill: accent,
      opacity: 0.24 + warmth * 0.22,
      feather: haloFeather,
    }),
    // Inner luminous core
    vector.circle({
      cx: 374,
      cy: 212,
      r: 30 + warmth * 14,
      fill: "#FDE68A",
      opacity: 0.36 + warmth * 0.26,
      feather: 10,
    }),
    // Hanging shepherd hook & chain
    vector.path({
      d: "M 374 118 L 374 156",
      fill: "none",
      stroke: "#94A3B8",
      strokeWidth: 2.5,
      strokeLinecap: "round",
    }),
    // Lantern brass cap
    vector.path({
      d: "M 348 164 Q 374 148 400 164 L 394 174 L 354 174 Z",
      fill: "#334155",
      stroke: "#F59E0B",
      strokeWidth: 2,
    }),
    // Lantern glass housing
    vector.rect({
      x: 348,
      y: 174,
      width: 52,
      height: 72,
      rx: 12,
      fill: "rgba(254, 243, 199, 0.16)",
      stroke: "#FCD34D",
      strokeWidth: 2.6,
    }),
    // Morphing flame inside the glass
    vector.group(
      {
        transform: {
          scale: flameScale,
          originX: 374,
          originY: 222,
        },
      },
      vector.path({
        d: flameD,
        fill: accent,
      }),
      vector.circle({
        cx: 374,
        cy: 212,
        r: 6.5,
        fill: "#FFFBEB",
        opacity: 0.92,
      }),
    ),
    // Lantern base
    vector.rect({
      x: 344,
      y: 246,
      width: 60,
      height: 12,
      rx: 6,
      fill: "#334155",
      stroke: "#F59E0B",
      strokeWidth: 2,
    }),
  );

  // Measure actual vector geometry bounds (including stroke widths!) and project
  // into stage coordinates for zero-overlap callout placement.
  const foxLocalBounds = measureVectorBounds(foxSubtree, { width: sceneVbW, height: sceneVbH });
  const lanternLocalBounds = measureVectorBounds(lanternSubtree, { width: sceneVbW, height: sceneVbH });

  const toStageRect = (b: { x: number; y: number; width: number; height: number } | undefined, fallback: SpatialObstacle): SpatialObstacle =>
    b
      ? {
          id: fallback.id,
          x: sceneX + b.x * sceneScale,
          y: sceneY + b.y * sceneScale,
          width: b.width * sceneScale,
          height: b.height * sceneScale,
        }
      : fallback;

  const foxStageBox = toStageRect(foxLocalBounds, {
    id: "fox-obstacle",
    x: sceneX + 80 * sceneScale,
    y: sceneY + 135 * sceneScale,
    width: 205 * sceneScale,
    height: 190 * sceneScale,
  });

  const lanternStageBox = toStageRect(lanternLocalBounds, {
    id: "lantern-obstacle",
    x: sceneX + 320 * sceneScale,
    y: sceneY + 120 * sceneScale,
    width: 110 * sceneScale,
    height: 165 * sceneScale,
  });

  const titleW = Math.min(safe.width, isPortrait ? 520 : 460);
  const titleH = isPortrait ? 112 : 96;
  const titleObstacle: SpatialObstacle = {
    id: "title-lockup",
    x: safe.x,
    y: safe.y,
    width: titleW,
    height: titleH,
  };

  const pillW = isPortrait ? 276 : 238;
  const pillH = 74;

  const calloutLayout = resolveSpatialLayout(
    [
      {
        id: "state-callout",
        width: pillW,
        height: pillH,
        anchor: foxStageBox,
        prefer: isPortrait ? ["bottom", "top", "left", "right"] : ["left", "top", "bottom", "right"],
        gap: 18,
        priority: 2,
      },
      {
        id: "lantern-callout",
        width: pillW,
        height: pillH,
        anchor: lanternStageBox,
        prefer: isPortrait ? ["bottom", "top", "right", "left"] : ["right", "top", "bottom", "left"],
        gap: 18,
        priority: 1,
      },
    ],
    {
      bounds: safe,
      obstacles: [titleObstacle, foxStageBox, lanternStageBox],
      padding: 14,
    },
  );

  const statePill = calloutLayout.byId["state-callout"]!;
  const lanternPill = calloutLayout.byId["lantern-callout"]!;

  const activeStateLabel = evalState.transitioning && evalState.previousState
    ? `${evalState.previousState} → ${evalState.state}`
    : evalState.state;

  const orbitRing = vector.path({
    id: "constellation-orbit",
    entity: "constellation-orbit",
    sourceRef: `${RIG_SOURCE}:468`,
    semantic: { origin: { file: RIG_SOURCE, line: 468, blockId: "orbitRing" } },
    d: ORBIT_PATH,
    fill: "none",
    stroke: accent,
    strokeWidth: 2.4,
    strokeLinecap: "round",
    opacity: 0.72,
    trimStart: 0.04,
    trimEnd: orbitTrimEnd,
    trimOffset: orbitOffset,
  });

  const sceneVector = Vector(
    {
      id: "lantern-fox-scene",
      x: sceneX,
      y: sceneY,
      width: sceneW,
      height: sceneH,
      viewBox: { x: 0, y: 0, width: sceneVbW, height: sceneVbH },
    },
    // Soft moonlit crest behind fox & lantern
    vector.circle({
      cx: 128,
      cy: 94,
      r: 38,
      fill: "#E2E8F0",
      opacity: 0.14,
      feather: 14,
    }),
    vector.circle({
      cx: 128,
      cy: 94,
      r: 22,
      fill: "#F8FAFC",
      opacity: 0.86,
    }),
    // Subtle breeze trim ribbons
    vector.path({
      d: BREEZE_RIBBON_A,
      fill: "none",
      stroke: "#94A3B8",
      strokeWidth: 1.8,
      strokeLinecap: "round",
      opacity: 0.28 + wind * 0.25,
      trimStart: 0.08,
      trimEnd: 0.44,
      trimOffset: breezeOffset,
    }),
    vector.path({
      d: BREEZE_RIBBON_B,
      fill: "none",
      stroke: "#94A3B8",
      strokeWidth: 1.6,
      strokeLinecap: "round",
      opacity: 0.22 + wind * 0.2,
      trimStart: 0.12,
      trimEnd: 0.5,
      trimOffset: (breezeOffset + 0.35) % 1,
    }),
    // Storybook hillside ground plane
    vector.path({
      d: "M 18 338 C 120 300 248 302 356 320 C 424 330 472 324 504 316 L 504 402 L 18 402 Z",
      fill: "#182238",
      stroke: "#2C3A57",
      strokeWidth: 2,
    }),
    // Soft warm ground reflection under lantern
    vector.ellipse({
      cx: 368,
      cy: 326,
      rx: 68 + warmth * 22,
      ry: 14,
      fill: accent,
      opacity: 0.16 + warmth * 0.16,
      feather: 10,
    }),
    orbitRing,
    foxSubtree,
    lanternSubtree,
  );

  const renderCallout = (
    id: string,
    entity: string,
    rect: { x: number; y: number; width: number; height: number },
    eyebrow: string,
    headline: string,
    accentHex: string,
    line: number,
  ) =>
    Frame(
      {
        id,
        entity,
        sourceRef: `${RIG_SOURCE}:${line}`,
        semantic: { origin: { file: RIG_SOURCE, line, blockId: id } },
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        fill: "rgba(15, 23, 42, 0.84)",
        style: { border: `1.5px solid ${mix("#334155", accentHex, 0.5)}` },
        radius: 14,
        opacity: enterP,
      },
      Stack(
        {
          width: "fill",
          height: "fill",
          direction: "column",
          justify: "center",
          gap: 4,
          pad: { x: 16, y: 10 },
        },
        Text(
          {
            size: 11,
            weight: 600,
            color: accentHex,
            fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
            letterSpacing: 1.2,
          },
          eyebrow,
        ),
        Text(
          {
            size: 17,
            weight: 700,
            color: "#F8FAFC",
            fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
            maxWidth: Math.round(rect.width - 32),
          },
          headline,
        ),
      ),
    );

  return Frame(
    {
      id: "lantern-fox-stage",
      width,
      height,
      fill: "#090E1C",
    },
    Fill({
      gradient: {
        kind: "linear",
        angle: 165,
        stops: ["#090E1C 0%", "#111A30 58%", "#171F36 100%"],
      },
    }),
    // Title lockup pinned inside safe area
    Frame(
      {
        id: "title-lockup",
        entity: "title-lockup",
        sourceRef: `${RIG_SOURCE}:575`,
        semantic: { origin: { file: RIG_SOURCE, line: 575, blockId: "titleLockup" } },
        x: safe.x,
        y: safe.y,
        width: titleW,
        height: titleH,
        opacity: enterP,
      },
      Stack(
        { width: "fill", height: "fill", direction: "column", gap: 6 },
        Text(
          {
            size: 12,
            weight: 600,
            color: accent,
            fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
            letterSpacing: 1.8,
          },
          "INTERACTIVE RIG · DISPLAYLIST V1 · APPLE SPRINGS",
        ),
        Text(
          {
            size: isPortrait ? 34 : 38,
            weight: 700,
            color: "#F8FAFC",
            fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
          },
          "Lantern Fox",
        ),
        Text(
          {
            size: 14,
            weight: 500,
            color: "#94A3B8",
            fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
          },
          "Click fox to poke · morphPath + trim + feather · native portable",
        ),
      ),
    ),
    sceneVector,
    ...(data.showCallouts
      ? [
          renderCallout(
            "state-callout",
            "state-callout",
            statePill,
            "STATE MACHINE",
            `${activeStateLabel} · tail ${Math.round((v.tailPuff ?? 0) * 100)}%`,
            "#FB923C",
            612,
          ),
          renderCallout(
            "lantern-callout",
            "lantern-callout",
            lanternPill,
            "LANTERN OPTICS",
            `warmth ${Math.round(warmth * 100)}% · blur ${haloFeather}px`,
            accent,
            622,
          ),
        ]
      : []),
  );
}
