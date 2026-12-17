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
  /** Optional evaluation injected by `recordPath(..., { stateMachine })` or `createInteractiveSurface()`. */
  readonly stateMachine?: StateMachineEvaluation<string, LanternFoxStateValues>;
  /** Optional interactive hit-target id currently hovered in a desktop host (e.g. Quark). */
  readonly hoveredId?: string | null;
  /** Whether the host pointer is currently inside the widget bounds. */
  readonly pointerInside?: boolean;
  /** Force compact desktop widget framing even on larger canvases. */
  readonly compact?: boolean;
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

const COMPACT_TAIL_SLEEK =
  "M 166 250 C 122 252 92 224 94 190 C 96 164 116 150 134 162 C 146 172 144 198 166 216 Z";
const COMPACT_TAIL_PUFFED =
  "M 166 252 C 102 254 58 212 64 158 C 70 116 112 98 144 126 C 162 144 154 190 168 214 Z";
const COMPACT_FLAME_CALM =
  "M 314 156 C 306 168 304 180 314 188 C 324 180 322 168 314 156 Z";
const COMPACT_FLAME_FLARE =
  "M 314 146 C 300 164 298 182 314 191 C 330 182 328 164 314 146 Z";

const COMPACT_STARS = [
  { x: 46, y: 64, r: 1.4, phase: 0.2 },
  { x: 118, y: 46, r: 1.1, phase: 1.5 },
  { x: 164, y: 78, r: 1.6, phase: 2.8 },
  { x: 214, y: 52, r: 1.2, phase: 0.9 },
  { x: 268, y: 64, r: 1.5, phase: 3.4 },
  { x: 358, y: 58, r: 1.3, phase: 4.1 },
  { x: 386, y: 92, r: 1.1, phase: 2.1 },
  { x: 86, y: 112, r: 1.0, phase: 5.0 },
  { x: 242, y: 96, r: 1.2, phase: 1.1 },
] as const;

const COMPACT_EMBERS = [
  { baseX: 294, baseY: 186, driftX: 12, speed: 0.36, phase: 0.0, r: 2.1 },
  { baseX: 332, baseY: 178, driftX: -10, speed: 0.29, phase: 0.35, r: 1.8 },
  { baseX: 308, baseY: 204, driftX: 8, speed: 0.42, phase: 0.68, r: 1.5 },
  { baseX: 344, baseY: 196, driftX: -14, speed: 0.33, phase: 0.18, r: 1.6 },
  { baseX: 280, baseY: 198, driftX: 9, speed: 0.26, phase: 0.52, r: 1.4 },
] as const;

export const LANTERN_FOX_COMPACT_MOODS = [
  { id: "idle", label: "Idle", trigger: "idle", warmth: 0.72 },
  { id: "curious", label: "Curious", trigger: "curious", warmth: 0.86 },
  { id: "puffed", label: "Poke", trigger: "poke", warmth: 0.98 },
  { id: "cozy", label: "Cozy", trigger: "cozy", warmth: 0.64 },
] as const;

function renderCompactLanternFox(
  ctx: RenderContext<LanternFoxRenderData>,
  data: LanternFoxRenderData,
  evalState: StateMachineEvaluation<string, LanternFoxStateValues>,
): MediaElement {
  const { width, height, timeline, reducedMotion } = ctx;
  const vbW = 420;
  const vbH = 336;
  const t = timeline.seconds;
  const v = evalState.values;
  const activeState = evalState.state;

  const warmth = clamp(data.warmth, 0, 1);
  const wind = clamp(data.wind, 0, 1);
  const hoveredId = data.hoveredId ?? null;
  const pointerInside = Boolean(data.pointerInside);
  const motionScale = reducedMotion ? 0.15 : 1;

  const breathe = Math.sin(t * 2.0) * 0.5 + 0.5;
  const flicker = Math.sin(t * (4.4 + wind * 4.0)) * 0.5 + 0.5;
  const lanternSway = Math.sin(t * 1.45 + 0.5) * 2.6 * motionScale;

  const tailPuff = clamp(v.tailPuff ?? 0.12, 0, 1);
  const earLift = (v.earPerk ?? 0.2) * 9;
  const headTilt = (v.headTilt ?? 0) * motionScale;
  const crouchY = (v.crouch ?? 0) * 11;
  const blink = clamp(v.blink ?? 0, 0, 1);
  const flameScale = (v.flameScale ?? 0.94) * (0.88 + warmth * 0.28 + flicker * 0.08 * motionScale);

  const tailD = morphPath(COMPACT_TAIL_SLEEK, COMPACT_TAIL_PUFFED, tailPuff);
  const flameD = morphPath(
    COMPACT_FLAME_CALM,
    COMPACT_FLAME_FLARE,
    clamp(0.2 + wind * 0.45 + flicker * 0.35 * motionScale, 0, 1),
  );

  const accent = mix(data.accent || "#f59e0b", "#fb923c", clamp((warmth - 0.5) * 1.2, 0, 1));
  const haloR = 76 + warmth * 36 + breathe * 4 * motionScale;
  const foxHovered = hoveredId === "fox-hit";
  const sx = width / vbW;
  const sy = height / vbH;

  const scene = Vector(
    {
      id: "lantern-fox-scene",
      x: 0,
      y: 0,
      width,
      height,
      viewBox: { x: 0, y: 0, width: vbW, height: vbH },
    },
    vector.defs(
      vector.linearGradient(
        { id: "lf-sky", x1: "0%", y1: "0%", x2: "0%", y2: "100%" },
        vector.stop({ offset: "0%", stopColor: "#0a1022" }),
        vector.stop({ offset: "48%", stopColor: "#141f3d" }),
        vector.stop({ offset: "80%", stopColor: "#222949" }),
        vector.stop({ offset: "100%", stopColor: "#12172b" }),
      ),
      vector.radialGradient(
        { id: "lf-ambient", cx: "50%", cy: "50%", r: "50%" },
        vector.stop({ offset: "0%", stopColor: "#f59e0b", stopOpacity: 0.26 + warmth * 0.16 }),
        vector.stop({ offset: "42%", stopColor: "#f59e0b", stopOpacity: 0.1 + warmth * 0.08 }),
        vector.stop({ offset: "100%", stopColor: "#f59e0b", stopOpacity: 0 }),
      ),
      vector.radialGradient(
        { id: "lf-halo", cx: "50%", cy: "50%", r: "50%" },
        vector.stop({ offset: "0%", stopColor: "#fef3c7", stopOpacity: 0.56 + warmth * 0.22 }),
        vector.stop({ offset: "38%", stopColor: "#fbbf24", stopOpacity: 0.28 + warmth * 0.16 }),
        vector.stop({ offset: "72%", stopColor: "#f59e0b", stopOpacity: 0.08 + warmth * 0.06 }),
        vector.stop({ offset: "100%", stopColor: "#f59e0b", stopOpacity: 0 }),
      ),
      vector.radialGradient(
        { id: "lf-moon", cx: "50%", cy: "50%", r: "50%" },
        vector.stop({ offset: "0%", stopColor: "#e2e8f0", stopOpacity: 0.18 }),
        vector.stop({ offset: "60%", stopColor: "#cbd5e1", stopOpacity: 0.06 }),
        vector.stop({ offset: "100%", stopColor: "#cbd5e1", stopOpacity: 0 }),
      ),
      vector.radialGradient(
        { id: "lf-ground", cx: "50%", cy: "50%", r: "50%" },
        vector.stop({ offset: "0%", stopColor: "#f59e0b", stopOpacity: 0.24 + warmth * 0.18 }),
        vector.stop({ offset: "65%", stopColor: "#f59e0b", stopOpacity: 0.07 + warmth * 0.06 }),
        vector.stop({ offset: "100%", stopColor: "#f59e0b", stopOpacity: 0 }),
      ),
      vector.radialGradient(
        { id: "lf-shadow", cx: "50%", cy: "50%", r: "50%" },
        vector.stop({ offset: "0%", stopColor: "#050811", stopOpacity: 0.58 }),
        vector.stop({ offset: "70%", stopColor: "#050811", stopOpacity: 0.22 }),
        vector.stop({ offset: "100%", stopColor: "#050811", stopOpacity: 0 }),
      ),
      vector.linearGradient(
        { id: "lf-hill-far", x1: "0%", y1: "0%", x2: "0%", y2: "100%" },
        vector.stop({ offset: "0%", stopColor: "#1d2747" }),
        vector.stop({ offset: "100%", stopColor: "#11172d" }),
      ),
      vector.linearGradient(
        { id: "lf-hill-near", x1: "0%", y1: "0%", x2: "100%", y2: "100%" },
        vector.stop({ offset: "0%", stopColor: "#17203a" }),
        vector.stop({ offset: "62%", stopColor: "#212842" }),
        vector.stop({ offset: "100%", stopColor: "#12182d" }),
      ),
      vector.linearGradient(
        { id: "lf-coat", x1: "0%", y1: "0%", x2: "100%", y2: "100%" },
        vector.stop({ offset: "0%", stopColor: "#cc561e" }),
        vector.stop({ offset: "54%", stopColor: "#e67830" }),
        vector.stop({ offset: "100%", stopColor: "#f59d4b" }),
      ),
      vector.linearGradient(
        { id: "lf-tail", x1: "0%", y1: "100%", x2: "100%", y2: "0%" },
        vector.stop({ offset: "0%", stopColor: "#b44818" }),
        vector.stop({ offset: "65%", stopColor: "#dc6a26" }),
        vector.stop({ offset: "100%", stopColor: "#f09040" }),
      ),
      vector.linearGradient(
        { id: "lf-glass", x1: "0%", y1: "0%", x2: "0%", y2: "100%" },
        vector.stop({ offset: "0%", stopColor: "#fef3c7", stopOpacity: 0.45 }),
        vector.stop({ offset: "55%", stopColor: "#fbbf24", stopOpacity: 0.25 }),
        vector.stop({ offset: "100%", stopColor: "#f59e0b", stopOpacity: 0.14 }),
      ),
    ),
    vector.rect({ x: 0, y: 0, width: vbW, height: vbH, fill: "url(#lf-sky)" }),
    vector.circle({ cx: 314, cy: 176, r: 175 + warmth * 26, fill: "url(#lf-ambient)" }),
    ...COMPACT_STARS.map((s) => {
      const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 1.9 * motionScale + s.phase));
      return vector.circle({ cx: s.x, cy: s.y, r: s.r, fill: "#e2e8f0", opacity: tw * 0.72 });
    }),
    vector.circle({ cx: 66, cy: 84, r: 46, fill: "url(#lf-moon)" }),
    vector.path({ d: "M 74 68 A 18 18 0 1 0 74 100 A 14 14 0 1 1 74 68 Z", fill: "#f8fafc", opacity: 0.88 }),
    vector.path({ d: "M -4 236 Q 94 202 198 224 T 424 214 L 424 340 L -4 340 Z", fill: "url(#lf-hill-far)" }),
    vector.path({
      d: "M 360 280 L 360 112 C 360 92 332 88 320 100 C 314 106 314 114 314 124",
      fill: "none",
      stroke: "#475569",
      strokeWidth: 3.4,
      strokeLinecap: "round",
    }),
    vector.path({
      d: "M 358.8 278 L 358.8 113 C 358.8 94 333 90 321 101",
      fill: "none",
      stroke: "#94a3b8",
      strokeWidth: 1,
      opacity: 0.45,
      strokeLinecap: "round",
    }),
    vector.path({
      d: "M -4 256 C 86 232 214 234 316 248 C 364 254 396 250 424 244 L 424 340 L -4 340 Z",
      fill: "url(#lf-hill-near)",
    }),
    vector.path({
      d: "M -4 256 C 86 232 214 234 316 248 C 364 254 396 250 424 244",
      fill: "none",
      stroke: "#64748b",
      strokeWidth: 1.2,
      opacity: 0.32,
    }),
    vector.ellipse({ cx: 288, cy: 254, rx: 122 + warmth * 26, ry: 28, fill: "url(#lf-ground)" }),
    vector.group(
      { transform: { rotate: reducedMotion ? 12 : (t * (26 + wind * 24)) % 360, originX: 314, originY: 174 } },
      vector.path({
        d: "M 356 144 A 52 52 0 0 1 344 217",
        fill: "none",
        stroke: "#fde68a",
        strokeWidth: 1.4,
        strokeLinecap: "round",
        opacity: 0.36 + warmth * 0.24,
      }),
      vector.circle({ cx: 356, cy: 144, r: 2.2, fill: "#fffbeb", opacity: 0.85 }),
      vector.path({
        d: "M 272 204 A 52 52 0 0 1 284 131",
        fill: "none",
        stroke: "#fbbf24",
        strokeWidth: 1.1,
        strokeLinecap: "round",
        opacity: 0.2 + warmth * 0.16,
      }),
    ),
    vector.ellipse({ cx: 188, cy: 256, rx: 64, ry: 13, fill: "url(#lf-shadow)" }),
    vector.group(
      { id: "fox-group", entity: "fox", transform: { y: crouchY - breathe * 2.2 * motionScale } },
      vector.path({ d: tailD, fill: "url(#lf-tail)", stroke: "#1d1218", strokeWidth: 2.2, strokeLinejoin: "round" }),
      vector.ellipse({
        cx: lerp(108, 84, tailPuff),
        cy: lerp(180, 144, tailPuff),
        rx: lerp(14, 23, tailPuff),
        ry: lerp(10, 16, tailPuff),
        fill: "#fff7ed",
        opacity: 0.96,
      }),
      vector.path({
        d: "M 150 254 C 142 220 156 184 188 174 C 218 164 242 186 244 222 C 246 242 238 254 226 256 Z",
        fill: "url(#lf-coat)",
        stroke: "#1d1218",
        strokeWidth: 2.2,
      }),
      vector.path({
        d: "M 220 180 C 236 190 242 214 238 242",
        fill: "none",
        stroke: "#fde68a",
        strokeWidth: 2.2,
        strokeLinecap: "round",
        opacity: 0.35 + warmth * 0.35,
      }),
      vector.path({
        d: "M 186 190 C 206 186 226 202 226 230 C 216 242 196 242 184 228 C 178 214 178 198 186 190 Z",
        fill: "#fff7ed",
      }),
      vector.ellipse({ cx: 194, cy: 254, rx: 12, ry: 6.5, fill: "#23171e" }),
      vector.ellipse({ cx: 222, cy: 254, rx: 12, ry: 6.5, fill: "#23171e" }),
      vector.group(
        { id: "fox-head", transform: { rotate: headTilt, originX: 202, originY: 168 } },
        vector.path({
          d: `M 168 148 L ${156 - earLift * 0.35} ${102 - earLift} L 194 130 Z`,
          fill: "#d66024",
          stroke: "#1d1218",
          strokeWidth: 2.2,
          strokeLinejoin: "round",
        }),
        vector.path({
          d: `M ${161 - earLift * 0.2} ${121 - earLift * 0.6} L ${156 - earLift * 0.35} ${102 - earLift} L ${172 - earLift * 0.1} ${114 - earLift * 0.45} Z`,
          fill: "#261820",
        }),
        vector.path({ d: `M 171 142 L ${164 - earLift * 0.22} ${115 - earLift * 0.65} L 187 132 Z`, fill: "#fed7aa" }),
        vector.path({
          d: `M 210 130 L ${238 + earLift * 0.35} ${98 - earLift} L 236 148 Z`,
          fill: "#e57630",
          stroke: "#1d1218",
          strokeWidth: 2.2,
          strokeLinejoin: "round",
        }),
        vector.path({
          d: `M ${226 + earLift * 0.15} ${112 - earLift * 0.55} L ${238 + earLift * 0.35} ${98 - earLift} L ${237 + earLift * 0.2} ${118 - earLift * 0.55} Z`,
          fill: "#261820",
        }),
        vector.path({ d: `M 216 132 L ${231 + earLift * 0.22} ${112 - earLift * 0.65} L 230 142 Z`, fill: "#fed7aa" }),
        vector.path({
          d: "M 160 154 C 162 126 186 116 210 120 C 234 124 250 144 248 164 C 246 180 228 192 204 192 C 176 192 158 176 160 154 Z",
          fill: "url(#lf-coat)",
          stroke: "#1d1218",
          strokeWidth: 2.2,
        }),
        vector.path({
          d: "M 164 162 C 178 158 192 168 206 175 C 224 170 238 160 247 162 C 244 180 226 192 204 192 C 178 192 164 178 164 162 Z",
          fill: "#fff7ed",
        }),
        vector.path({
          d: "M 236 132 C 246 144 248 158 242 172",
          fill: "none",
          stroke: "#fde68a",
          strokeWidth: 2,
          strokeLinecap: "round",
          opacity: 0.4 + warmth * 0.35,
        }),
        vector.ellipse({ cx: 180, cy: 168, rx: 7, ry: 4, fill: "#fb7185", opacity: blink > 0.5 ? 0.34 : foxHovered ? 0.26 : 0.14 }),
        vector.ellipse({ cx: 230, cy: 168, rx: 7, ry: 4, fill: "#fb7185", opacity: blink > 0.5 ? 0.34 : foxHovered ? 0.26 : 0.14 }),
        blink > 0.55
          ? vector.group(
              {},
              vector.path({ d: "M 182 156 Q 190 149 198 156", fill: "none", stroke: "#1c1418", strokeWidth: 2.8, strokeLinecap: "round" }),
              vector.path({ d: "M 215 156 Q 223 149 231 156", fill: "none", stroke: "#1c1418", strokeWidth: 2.8, strokeLinecap: "round" }),
            )
          : vector.group(
              {},
              vector.circle({ cx: 190, cy: 155, r: activeState === "puffed" ? 5.8 : 5.0, fill: "#1c1418" }),
              vector.circle({ cx: 192, cy: 153, r: 1.8, fill: "#fffbeb" }),
              vector.circle({ cx: 188.5, cy: 157, r: 0.9, fill: "#fbbf24", opacity: 0.65 }),
              vector.circle({ cx: 222, cy: 155, r: activeState === "puffed" ? 5.8 : 5.0, fill: "#1c1418" }),
              vector.circle({ cx: 224, cy: 153, r: 1.8, fill: "#fffbeb" }),
              vector.circle({ cx: 220.5, cy: 157, r: 0.9, fill: "#fbbf24", opacity: 0.65 }),
            ),
        vector.ellipse({ cx: 207, cy: 171, rx: 5.4, ry: 3.7, fill: "#1c1418" }),
        vector.ellipse({ cx: 208.5, cy: 169.8, rx: 1.8, ry: 1, fill: "#ffffff", opacity: 0.45 }),
        vector.path({ d: "M 201 177 Q 207 181 213 177", fill: "none", stroke: "#432820", strokeWidth: 1.6, strokeLinecap: "round", opacity: 0.72 }),
      ),
    ),
    vector.group(
      { id: "lantern-group", entity: "lantern", transform: { rotate: lanternSway, originX: 314, originY: 122 } },
      vector.circle({ cx: 314, cy: 174, r: haloR, fill: "url(#lf-halo)" }),
      vector.circle({ cx: 314, cy: 128, r: 5.5, fill: "none", stroke: "#cbd5e1", strokeWidth: 2 }),
      vector.path({
        d: "M 292 142 Q 314 128 336 142 L 331 150 L 297 150 Z",
        fill: "#273449",
        stroke: "#f59e0b",
        strokeWidth: 1.8,
        strokeLinejoin: "round",
      }),
      vector.rect({ x: 294, y: 150, width: 40, height: 54, rx: 9, fill: "url(#lf-glass)", stroke: "#fcd34d", strokeWidth: 2 }),
      vector.path({ d: "M 301 157 L 301 196", fill: "none", stroke: "#fffbeb", strokeWidth: 1.6, strokeLinecap: "round", opacity: 0.38 }),
      vector.group(
        { transform: { scale: flameScale, originX: 314, originY: 184 } },
        vector.path({ d: flameD, fill: accent }),
        vector.circle({ cx: 314, cy: 178, r: 5, fill: "#fffbeb", opacity: 0.95 }),
      ),
      vector.rect({ x: 290, y: 204, width: 48, height: 9, rx: 4.5, fill: "#273449", stroke: "#f59e0b", strokeWidth: 1.8 }),
    ),
    ...COMPACT_EMBERS.map((e) => {
      const cycle = reducedMotion ? e.phase : (t * e.speed + e.phase) % 1;
      const y = e.baseY - cycle * 88;
      const x = e.baseX + Math.sin(cycle * Math.PI * 2 + e.phase * 4) * e.driftX;
      const alpha = Math.sin(cycle * Math.PI) * (0.45 + warmth * 0.45);
      return vector.circle({ cx: x, cy: y, r: e.r, fill: "#fde68a", opacity: alpha });
    }),
    vector.rect({
      x: 1,
      y: 1,
      width: vbW - 2,
      height: vbH - 2,
      rx: 20,
      fill: "none",
      stroke: pointerInside ? "rgba(253, 230, 138, 0.28)" : "rgba(255, 255, 255, 0.14)",
      strokeWidth: 1.2,
    }),
  );

  const dockW = Math.max(200, width - 36);
  const dockH = 36;
  const pillGap = 6;
  const pillW = Math.floor((dockW - 16 - 3 * pillGap) / 4);

  return Frame(
    { id: "lantern-fox-stage", width, height },
    scene,
    Frame({
      id: "fox-hit",
      entity: "fox",
      optional: true,
      x: Math.round(96 * sx),
      y: Math.round(102 * sy),
      width: Math.round(162 * sx),
      height: Math.round(154 * sy),
    }),
    Frame(
      { id: "header-bar", x: 18, y: 16, width: 200, height: 22 },
      Vector(
        { x: 0, y: 5, width: 10, height: 10, viewBox: { x: 0, y: 0, width: 10, height: 10 } },
        vector.circle({ cx: 5, cy: 5, r: 3.5, fill: accent }),
      ),
      Frame(
        { x: 16, y: 1, width: 160, height: 18 },
        Text({ size: 12.5, weight: 600, color: "#f8fafc", letterSpacing: 0.2 }, "Lantern Fox"),
      ),
    ),
    Frame(
      { id: "mood-dock", x: 18, y: height - dockH - 16, width: dockW, height: dockH, radius: 18, fill: "rgba(10, 15, 30, 0.66)" },
      Vector(
        { x: 0, y: 0, width: dockW, height: dockH, viewBox: { x: 0, y: 0, width: dockW, height: dockH } },
        vector.rect({
          x: 0.6,
          y: 0.6,
          width: dockW - 1.2,
          height: dockH - 1.2,
          rx: 17.4,
          fill: "none",
          stroke: "rgba(255, 255, 255, 0.11)",
          strokeWidth: 1,
        }),
      ),
      ...LANTERN_FOX_COMPACT_MOODS.map((m, idx) => {
        const px = 8 + idx * (pillW + pillGap);
        const isActive = activeState === m.id;
        const isHov = hoveredId === `btn-${m.id}`;
        return Frame(
          {
            id: `btn-${m.id}`,
            x: px,
            y: 5,
            width: pillW,
            height: 26,
            radius: 13,
            fill: isActive ? "rgba(245, 158, 11, 0.24)" : isHov ? "rgba(255, 255, 255, 0.10)" : "rgba(255, 255, 255, 0.0)",
          },
          ...(isActive
            ? [
                Vector(
                  { x: 0, y: 0, width: pillW, height: 26, viewBox: { x: 0, y: 0, width: pillW, height: 26 } },
                  vector.rect({
                    x: 0.6,
                    y: 0.6,
                    width: pillW - 1.2,
                    height: 24.8,
                    rx: 12.4,
                    fill: "none",
                    stroke: "rgba(251, 191, 36, 0.55)",
                    strokeWidth: 1,
                  }),
                ),
              ]
            : []),
          Stack(
            { width: "fill", height: "fill", align: "center", justify: "center" },
            Text({ size: 11.5, weight: isActive ? 700 : 500, color: isActive ? "#fde68a" : isHov ? "#f8fafc" : "#94a3b8" }, m.label),
          ),
        );
      }),
    ),
  );
}

/**
 * Pure frame renderer shared by `lantern-fox.media.ts` (`video()`),
 * `lantern-fox.interactive.ts` (`defineInteractive()`), `recordPath()`, and `quark.ts`.
 */
export function renderLanternFox(ctx: RenderContext<LanternFoxRenderData>): MediaElement {
  const { width, height, timeline, reducedMotion } = ctx;
  const defaults = LANTERN_FOX_INPUTS.defaults();
  const data: LanternFoxRenderData = { ...defaults, ...(ctx.data ?? {}) };
  const t = timeline.seconds;

  const evalState = resolveStateEvaluation(data, t);
  if (data.compact === true || (width <= 540 && height <= 460)) {
    return renderCompactLanternFox(ctx, data, evalState);
  }
  const dur = Math.max(0.1, timeline.durationSeconds);
  const enterSec = Math.min(0.7, dur * 0.22);
  const settleSec = Math.min(1.0, dur * 0.28);
  const showcaseSec = Math.max(0.01, dur - enterSec - settleSec);
  const d = ctx.director({
    enter: `${enterSec.toFixed(3)}s`,
    showcase: `${showcaseSec.toFixed(3)}s`,
    settle: `${settleSec.toFixed(3)}s`,
  });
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
