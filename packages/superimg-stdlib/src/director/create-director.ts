//! createDirector factory — phases, motion, tween, value, clip.

import type { EasingFn, EasingName } from "../easing.js";
import { clamp01 } from "../easing.js";
import * as easing from "../easing.js";
import { lerp } from "../math-basic.js";
import { getMotionTone, type MotionTonePreset } from "../motion-presets.js";

/** Inline sub-linear travel duration so director doesn't pull full `timing.ts` into core Player. */
function durationForDistance(baseMs: number, distancePx: number, refPx = 100): number {
  return baseMs * Math.pow(Math.max(0.25, distancePx / Math.max(1, refPx)), 0.4);
}
import {
  DEFAULT_ENTER_EASING,
  DEFAULT_EXIT_EASING,
  easingDescriptor,
  isAppleSpringConfig,
  isCubicBezierTuple,
  isSpringConfigObject,
  mirrorExitEasing,
  mirroredExitEasingDescriptor,
  resolveEasing,
} from "./easing.js";
import { isStructuredPhaseConfig, normalizePhases, parseMotionTime } from "./phases.js";
import { makeResult } from "./style.js";
import { createDirectorClip, resolveClipWindow, type ClipWindow } from "./clip.js";
import type {
  BeatState,
  BeatsOpts,
  Director,
  DirectorContext,
  DirectorOf,
  DirectorOpts,
  DirectorPhases,
  EnterVerb,
  ExitPath,
  FlatPhaseConfig,
  InOpts,
  MotionEasing,
  MotionOpts,
  MotionResult,
  MotionRole,
  NormalizedPhase,
  PhaseConfig,
  PhaseSpanTarget,
  PhaseTimeWindow,
  SpanOpts,
  TweenOpts,
  ValueOpts,
  ValueResult,
  ValueTweenOpts,
  ClipOpts,
} from "./types.js";

/** Default max enter duration when `for` is omitted (standard element enter). */
const DEFAULT_ENTER_CAP_SECONDS = 0.375;
/** Auto exit window as fraction of exit phase (exits ~25% faster). */
const DEFAULT_EXIT_PHASE_SCALE = 0.75;

const DEFAULT_PHASES: PhaseConfig = { enter: "15%", hold: "70%", exit: "15%" };

export function createDirector<P extends PhaseConfig | undefined = undefined>(
  ctx: DirectorContext,
  phases?: P,
  opts?: DirectorOpts,
): DirectorOf<P> {
  const cfg = resolvePhaseConfig(phases, opts);
  const totalSeconds = ctx.timeline.durationSeconds > 0 ? ctx.timeline.durationSeconds : 1;
  const ordered = normalizePhases(cfg, totalSeconds);
  const phaseMap = new Map<string, NormalizedPhase>(ordered.map((p) => [p.name, p]));
  const sp = ctx.timeline.progress;
  const secs = ctx.timeline.seconds;
  const tonePreset: MotionTonePreset | null = opts?.tone
    ? getMotionTone(opts.tone)
    : null;
  const reducedMotion = opts?.reducedMotion ?? ctx.reducedMotion ?? false;
  const instrument = ctx.instrument;
  const sceneId = instrument?.sceneId ?? "default";
  const frame = instrument?.frame ?? ctx.timeline.frame;
  const sceneStartFrame = instrument?.sceneStartFrame ?? 0;
  const totalFrames = instrument?.totalFrames ?? ctx.timeline.totalFrames;

  if (instrument?.onDirector) {
    instrument.onDirector({
      sceneId,
      phases: ordered.map((p) => ({ name: p.name, start: p.start, end: p.end })),
      frame,
      sceneStartFrame,
      totalFrames,
    });
  }

  const firstPhase = ordered[0]!;
  const lastPhase = ordered[ordered.length - 1]!;

  const activeName: string = (() => {
    if (sp >= 1) {
      let best = ordered[0]!;
      for (const phase of ordered) if (phase.end >= best.end) best = phase;
      return best.name;
    }
    for (const p of ordered) if (sp >= p.start && sp < p.end) return p.name;
    return "idle";
  })();

  const phasesView = ordered.slice() as unknown as DirectorPhases<string>;
  for (const phase of ordered) {
    (phasesView as unknown as Record<string, NormalizedPhase>)[phase.name] = phase;
  }

  function phaseOf(name: string): NormalizedPhase {
    const p = phaseMap.get(name);
    if (!p)
      throw new Error(
        `director: unknown phase "${name}". Known: ${ordered.map((o) => o.name).join(", ")}`,
      );
    return p;
  }

  function isNumericWindow(value: unknown): value is PhaseTimeWindow {
    return Array.isArray(value)
      && value.length === 2
      && typeof value[0] === "number"
      && typeof value[1] === "number";
  }

  function looksLikeTime(value: string): boolean {
    return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:ms|s|%)$/.test(value.trim());
  }

  function windowOf(target: PhaseSpanTarget<string>): { start: number; end: number } {
    if (typeof target === "string") {
      const phase = phaseOf(target);
      return { start: phase.start, end: phase.end };
    }
    if (isNumericWindow(target)) {
      const start = target[0] / totalSeconds;
      const end = target[1] / totalSeconds;
      if (!(end > start)) {
        throw new Error(`director(): window [${target[0]}, ${target[1]}] must have start < end`);
      }
      return { start, end };
    }
    const from = phaseOf(String(target[0]));
    const to = phaseOf(String(target[1]));
    return { start: Math.min(from.start, to.start), end: Math.max(from.end, to.end) };
  }

  function progressOf(target: PhaseSpanTarget<string>, clamp = true): number {
    const window = windowOf(target);
    if (window.end === window.start) return sp >= window.start ? 1 : 0;
    const raw = (sp - window.start) / (window.end - window.start);
    return clamp ? clamp01(raw) : raw;
  }

  function isMotionEasingValue(value: unknown): value is MotionEasing {
    return (
      typeof value === "string" ||
      typeof value === "function" ||
      isCubicBezierTuple(value) ||
      isAppleSpringConfig(value) ||
      isSpringConfigObject(value)
    );
  }

  function easeProgress(raw: number, ease?: MotionEasing | SpanOpts | InOpts): number {
    if (ease === undefined) return raw;
    if (isMotionEasingValue(ease)) {
      return resolveEasing(ease, easing.linear)(raw);
    }
    const spec = ease.ease ?? ease.easing;
    return spec === undefined ? raw : resolveEasing(spec, easing.linear)(raw);
  }

  function phaseLocal(target: PhaseSpanTarget<string>): number {
    return progressOf(target);
  }

  function phaseIn(target: PhaseSpanTarget<string>, inOpts?: InOpts | MotionEasing): number {
    const opts: InOpts | undefined =
      inOpts === undefined ? undefined
      : isMotionEasingValue(inOpts)
        ? { ease: inOpts }
        : inOpts;
    const clamp = opts?.clamp !== false;
    let local = progressOf(target, clamp);
    if (opts?.at !== undefined || opts?.duration !== undefined) {
      const window = windowOf(target);
      const span = window.end - window.start;
      const atLocal = opts.at !== undefined ? parseMotionTime(opts.at, span, totalSeconds) / span : 0;
      const durLocal = opts.duration !== undefined
        ? parseMotionTime(opts.duration, span, totalSeconds) / span
        : 1 - atLocal;
      if (local <= atLocal) local = 0;
      else if (local >= atLocal + durLocal) local = 1;
      else local = durLocal <= 0 ? 1 : (local - atLocal) / durLocal;
      if (clamp) local = clamp01(local);
    }
    return easeProgress(local, opts);
  }

  function phaseAt(target: PhaseSpanTarget<string>, dataSeconds: number): number {
    return phaseLocal(target) * dataSeconds;
  }

  function legacySpan(from: string, to: string): number {
    const start = parseMotionTime(from, 1, totalSeconds);
    const end = parseMotionTime(to, 1, totalSeconds);
    if (sp <= start) return 0;
    if (sp >= end) return 1;
    return clamp01((sp - start) / (end - start));
  }

  function span(target: PhaseSpanTarget<string> | string, easeOrTo?: MotionEasing | SpanOpts | string, maybeEase?: MotionEasing | SpanOpts): number {
    if (typeof target === "string" && typeof easeOrTo === "string") {
      if (phaseMap.has(target) && phaseMap.has(easeOrTo)) {
        return easeProgress(progressOf([target, easeOrTo]), maybeEase);
      }
      if (phaseMap.has(target)) {
        return easeProgress(progressOf(target), easeOrTo as MotionEasing);
      }
      if (looksLikeTime(target) || looksLikeTime(easeOrTo)) {
        return easeProgress(legacySpan(target, easeOrTo), maybeEase);
      }
      return easeProgress(legacySpan(target, easeOrTo), maybeEase);
    }
    return easeProgress(progressOf(target as PhaseSpanTarget<string>), easeOrTo as MotionEasing | SpanOpts | undefined);
  }

  function transition(from: string, to: string, ease?: MotionEasing): number {
    const raw = span(from, to);
    if (!ease) return raw;
    return resolveEasing(ease, easing.linear)(raw);
  }

  function inSpan(from: string | PhaseSpanTarget<string>, to?: string): boolean {
    const raw = to === undefined ? progressOf(from as PhaseSpanTarget<string>) : span(from as string, to);
    return raw > 0 && raw < 1;
  }

  function targetsOf(value: PhaseSpanTarget<string> | readonly (string | PhaseTimeWindow)[]): PhaseSpanTarget<string>[] {
    if (Array.isArray(value)) {
      if (isNumericWindow(value)) return [value];
      return value as PhaseSpanTarget<string>[];
    }
    return [value as PhaseSpanTarget<string>];
  }

  function buildClipPath(
    clip: NonNullable<MotionOpts["clip"]>,
    reveal: number,
  ): string | undefined {
    const r = clamp01(reveal);
    if (r >= 1 - 1e-4) return undefined;
    const maxInset = clip.inset ?? 100;
    const pct = Number(((1 - r) * maxInset).toFixed(3));
    switch (clip.from) {
      case "top":
        return `inset(0% 0% ${pct}% 0%)`;
      case "bottom":
        return `inset(${pct}% 0% 0% 0%)`;
      case "left":
        return `inset(0% ${pct}% 0% 0%)`;
      case "right":
        return `inset(0% 0% 0% ${pct}%)`;
      case "center": {
        const half = Number((pct * 0.5).toFixed(3));
        return `inset(${half}% ${half}% ${half}% ${half}%)`;
      }
      case "circle": {
        const radius = Number((r * 100).toFixed(3));
        return `circle(${radius}% at 50% 50%)`;
      }
    }
  }

  function motion(motionOpts: MotionOpts = {}): MotionResult {
    const toneEnter = tonePreset?.enter;
    const startX = reducedMotion ? 0 : (motionOpts.x ?? 0);
    const startY = reducedMotion ? 0 : (motionOpts.y ?? toneEnter?.y ?? 24);
    const startScale = reducedMotion ? 1 : (motionOpts.scale ?? toneEnter?.scale ?? 1);
    const startScaleX = reducedMotion ? undefined : motionOpts.scaleX;
    const startScaleY = reducedMotion ? undefined : motionOpts.scaleY;
    const startRotate = reducedMotion ? 0 : (motionOpts.rotate ?? 0);
    const startRotateX = reducedMotion ? undefined : motionOpts.rotateX;
    const startRotateY = reducedMotion ? undefined : motionOpts.rotateY;
    const startSkewX = reducedMotion ? undefined : motionOpts.skewX;
    const startSkewY = reducedMotion ? undefined : motionOpts.skewY;
    const perspectiveVal = reducedMotion ? undefined : motionOpts.perspective;
    const clipSpec = reducedMotion ? undefined : motionOpts.clip;
    const startBlur = motionOpts.blur ?? toneEnter?.blur ?? 0;
    const fromOpacity = motionOpts.fromOpacity ?? toneEnter?.fromOpacity ?? 0;
    const during = motionOpts.during;
    const at = reducedMotion ? "0s" : (motionOpts.at ?? "0s");
    const window = motionOpts.window;
    const easingSpec = motionOpts.easing ?? motionOpts.ease ?? tonePreset?.enterEasing;
    const exit = motionOpts.exit;
    const exitOpts: Partial<MotionOpts> =
      typeof exit === "object" && exit !== null ? exit : {};
    const exitEasingSpec =
      motionOpts.exitEasing ??
      motionOpts.exitEase ??
      exitOpts.exitEasing ??
      exitOpts.exitEase ??
      exitOpts.easing ??
      exitOpts.ease ??
      tonePreset?.exitEasing;
    const duringPhase = during !== undefined ? windowOf(during) : undefined;
    const hasLaterPhase = duringPhase
      ? ordered.some((p) => p.start >= duringPhase.end - 1e-12)
      : false;
    // Last act holds. Scene-wide (no `during`) holds. Opt in with exit: true / "return" / "fade" / { … }.
    const exitOff = exit === false || (exit === undefined && !hasLaterPhase);
    const effectiveExitPath: ExitPath =
      exitOpts.exitPath ??
      motionOpts.exitPath ??
      (typeof exit === "string" ? exit : undefined) ??
      "continue";

    // Enter window — omit `for` → distance-aware cap (clamped [0.16, 0.50]s) or default 375ms
    let enterStart: number, enterEnd: number;
    if (window) {
      [enterStart, enterEnd] = window;
    } else {
      const phase = duringPhase ?? firstPhase;
      const phaseSpan = phase.end - phase.start;
      const atFrac = parseMotionTime(at, phaseSpan, totalSeconds);
      let forFrac: number;
      if (motionOpts.for !== undefined) {
        forFrac = parseMotionTime(motionOpts.for, phaseSpan, totalSeconds);
      } else {
        const hasExplicitDistance =
          !reducedMotion && (motionOpts.x !== undefined || motionOpts.y !== undefined);
        const distancePx = Math.hypot(startX, startY);
        const capSeconds =
          hasExplicitDistance && distancePx > 0
            ? Math.max(0.16, Math.min(0.5, durationForDistance(280, distancePx, 100) / 1000))
            : DEFAULT_ENTER_CAP_SECONDS;
        const capFrac = capSeconds / totalSeconds;
        forFrac = Math.min(phaseSpan - atFrac, capFrac, phaseSpan);
        if (forFrac <= 0) forFrac = Math.max(0, phaseSpan - atFrac);
      }
      enterStart = phase.start + atFrac;
      enterEnd = enterStart + forFrac;
    }
    const enterSpan = enterEnd - enterStart;
    const enterRaw =
      enterSpan <= 0
        ? sp >= enterStart
          ? 1
          : 0
        : clamp01((sp - enterStart) / enterSpan);
    const enterDefault = tonePreset
      ? resolveEasing(tonePreset.enterEasing, DEFAULT_ENTER_EASING)
      : DEFAULT_ENTER_EASING;
    const enterEasingFn = resolveEasing(easingSpec, enterDefault);
    const enter = enterEasingFn(enterRaw);

    // Exit window + pose — last act holds unless exit: true / ExitPath / { ... }
    let exitStart: number, exitEnd: number, exitActive: boolean;
    if (exitOff) {
      exitActive = false;
      exitStart = 0;
      exitEnd = 0;
    } else if (exitOpts.window) {
      [exitStart, exitEnd] = exitOpts.window;
      exitActive = true;
    } else if (exitOpts.for !== undefined || exitOpts.at !== undefined) {
      const phase = lastPhase;
      const phaseSpan = phase.end - phase.start;
      const atFrac =
        exitOpts.at !== undefined
          ? parseMotionTime(exitOpts.at, phaseSpan, totalSeconds)
          : 0;
      const forFrac =
        exitOpts.for !== undefined
          ? parseMotionTime(exitOpts.for, phaseSpan, totalSeconds)
          : phaseSpan * DEFAULT_EXIT_PHASE_SCALE;
      exitStart = phase.start + atFrac;
      exitEnd = exitStart + forFrac;
      exitActive = ordered.length >= 2 && lastPhase.name !== firstPhase.name;
    } else if (ordered.length >= 2 && lastPhase.name !== firstPhase.name) {
      const phaseSpan = lastPhase.end - lastPhase.start;
      const exitScale = tonePreset
        ? Math.min(1, 1 / tonePreset.exitSpeed)
        : DEFAULT_EXIT_PHASE_SCALE;
      exitStart = lastPhase.start;
      exitEnd = lastPhase.start + phaseSpan * exitScale;
      exitActive = true;
    } else {
      exitActive = false;
      exitStart = 0;
      exitEnd = 0;
    }
    const exitSpan = exitEnd - exitStart;
    const exitRaw =
      !exitActive || exitSpan <= 0 ? 0 : clamp01((sp - exitStart) / exitSpan);
    const exitDefault = tonePreset
      ? resolveEasing(tonePreset.exitEasing, DEFAULT_EXIT_EASING)
      : DEFAULT_EXIT_EASING;
    const exitEasingFn = mirrorExitEasing(exitEasingSpec ?? easingSpec, exitDefault);
    const exitEased = exitEasingFn(exitRaw);

    const resolveExitScalar = (
      explicit: number | undefined,
      startVal: number,
      restVal: number,
      invert: boolean,
    ): number => {
      if (reducedMotion) return restVal;
      if (explicit !== undefined) return explicit;
      if (effectiveExitPath === "fade") return restVal;
      if (effectiveExitPath === "return") return startVal;
      return invert ? -startVal : startVal;
    };

    const exitToX = resolveExitScalar(exitOpts.x, startX, 0, true);
    const exitToY = resolveExitScalar(exitOpts.y, startY, 0, true);
    const exitToScale = resolveExitScalar(exitOpts.scale, startScale, 1, false);
    const exitToRotate = resolveExitScalar(exitOpts.rotate, startRotate, 0, true);
    const exitToBlur =
      exitOpts.blur !== undefined
        ? exitOpts.blur
        : effectiveExitPath === "fade"
          ? 0
          : startBlur;

    const ax = lerp(lerp(startX, 0, enter), exitToX, exitEased);
    const ay = lerp(lerp(startY, 0, enter), exitToY, exitEased);
    const aScale = lerp(lerp(startScale, 1, enter), exitToScale, exitEased);
    const aRotate = lerp(lerp(startRotate, 0, enter), exitToRotate, exitEased);
    const aBlur = lerp(lerp(startBlur, 0, enter), exitToBlur, exitEased);
    const opacity = lerp(fromOpacity, 1, enter) * (1 - exitEased);

    const aScaleX =
      startScaleX !== undefined || (!reducedMotion && exitOpts.scaleX !== undefined)
        ? lerp(
            lerp(startScaleX ?? 1, 1, enter),
            resolveExitScalar(exitOpts.scaleX, startScaleX ?? 1, 1, false),
            exitEased,
          )
        : undefined;
    const aScaleY =
      startScaleY !== undefined || (!reducedMotion && exitOpts.scaleY !== undefined)
        ? lerp(
            lerp(startScaleY ?? 1, 1, enter),
            resolveExitScalar(exitOpts.scaleY, startScaleY ?? 1, 1, false),
            exitEased,
          )
        : undefined;
    const aRotateX =
      startRotateX !== undefined || (!reducedMotion && exitOpts.rotateX !== undefined)
        ? lerp(
            lerp(startRotateX ?? 0, 0, enter),
            resolveExitScalar(exitOpts.rotateX, startRotateX ?? 0, 0, true),
            exitEased,
          )
        : undefined;
    const aRotateY =
      startRotateY !== undefined || (!reducedMotion && exitOpts.rotateY !== undefined)
        ? lerp(
            lerp(startRotateY ?? 0, 0, enter),
            resolveExitScalar(exitOpts.rotateY, startRotateY ?? 0, 0, true),
            exitEased,
          )
        : undefined;
    const aSkewX =
      startSkewX !== undefined || (!reducedMotion && exitOpts.skewX !== undefined)
        ? lerp(
            lerp(startSkewX ?? 0, 0, enter),
            resolveExitScalar(exitOpts.skewX, startSkewX ?? 0, 0, true),
            exitEased,
          )
        : undefined;
    const aSkewY =
      startSkewY !== undefined || (!reducedMotion && exitOpts.skewY !== undefined)
        ? lerp(
            lerp(startSkewY ?? 0, 0, enter),
            resolveExitScalar(exitOpts.skewY, startSkewY ?? 0, 0, true),
            exitEased,
          )
        : undefined;
    const clipReveal =
      effectiveExitPath === "fade"
        ? clamp01(enter)
        : clamp01(enter) * (1 - clamp01(exitEased));
    const clipPath = clipSpec ? buildClipPath(clipSpec, clipReveal) : undefined;

    const timing: MotionResult["timing"] = {
      enterStart,
      enterEnd,
      ...(exitActive ? { exitStart, exitEnd } : {}),
      enterStartSeconds: enterStart * totalSeconds,
      enterEndSeconds: enterEnd * totalSeconds,
    };

    const describedEnter = easingDescriptor(easingSpec);
    const describedExit = exitActive
      ? mirroredExitEasingDescriptor(exitEasingSpec ?? easingSpec)
      : undefined;

    if (instrument?.onMotion) {
      const localId = motionOpts.id;
      if (!localId) {
        if (instrument.strictIds) {
          throw new Error(
            `director.motion: missing required id (Media IR). Pass id: "my.motion"`,
          );
        }
        instrument.onIssue?.({
          code: "anonymous_id",
          message: "director.motion has no stable id; motion semantics are sampled",
          sceneId,
          frame,
        });
      } else {
        instrument.onMotion({
          localId,
          sceneId,
          kind: "motion",
          ...(motionOpts.target !== undefined ? { target: motionOpts.target } : {}),
          enterStart,
          enterEnd,
          ...(exitActive ? { exitStart, exitEnd } : {}),
          from: {
            x: startX,
            y: startY,
            scale: startScale,
            rotate: startRotate,
            blur: startBlur,
            opacity: fromOpacity,
          },
          to: { x: 0, y: 0, scale: 1, rotate: 0, blur: 0, opacity: 1 },
          ...(exitActive
            ? {
                exitTo: {
                  x: exitToX,
                  y: exitToY,
                  scale: exitToScale,
                  rotate: exitToRotate,
                  blur: exitToBlur,
                  opacity: 0,
                },
              }
            : {}),
          ...(describedEnter !== undefined ? { easing: describedEnter } : {}),
          ...(describedExit !== undefined ? { exitEasing: describedExit } : {}),
          frame,
          sceneStartFrame,
          totalFrames,
        });
      }
    }

    return makeResult(ax, ay, aScale, aRotate, aBlur, opacity, enter, exitEased, {
      scaleX: aScaleX,
      scaleY: aScaleY,
      rotateX: aRotateX,
      rotateY: aRotateY,
      skewX: aSkewX,
      skewY: aSkewY,
      perspective: perspectiveVal,
      origin: motionOpts.origin,
      clipPath,
      timing,
    });
  }

  function resolveEnterVerbOpts(
    verb: EnterVerb,
    enterOpts: MotionOpts & {
      from?: "top" | "bottom" | "left" | "right";
      distance?: number;
    } = {},
  ): MotionOpts {
    const { from, distance, ...rest } = enterOpts;
    switch (verb) {
      case "fade":
        return { x: 0, y: 0, fromOpacity: 0, ...rest };
      case "rise":
        return { x: 0, y: distance ?? 20, fromOpacity: 0, ...rest };
      case "slide": {
        const dist = distance ?? 40;
        const dir = from ?? "left";
        const offset =
          dir === "left"
            ? { x: -dist, y: 0 }
            : dir === "right"
              ? { x: dist, y: 0 }
              : dir === "top"
                ? { x: 0, y: -dist }
                : { x: 0, y: dist };
        return { ...offset, fromOpacity: 0, ...rest };
      }
      case "scale":
        return { x: 0, y: 0, scale: 0.94, fromOpacity: 0, ...rest };
      case "pop":
        return { x: 0, y: 0, scale: 0.94, fromOpacity: 0, easing: "playful", ...rest };
      case "materialize":
        return { x: 0, y: 0, blur: 6, scale: 0.96, fromOpacity: 0, ...rest };
      case "reveal":
        return {
          x: 0,
          y: 0,
          fromOpacity: 0,
          clip: { from: from ?? "bottom" },
          ...rest,
        };
    }
  }

  function enterVerbMotion(
    verb: EnterVerb,
    enterOpts?: MotionOpts & {
      from?: "top" | "bottom" | "left" | "right";
      distance?: number;
    },
  ): MotionResult {
    return motion(resolveEnterVerbOpts(verb, enterOpts));
  }

  function resolveAfterWindow(
    handle: MotionResult,
    afterOpts: MotionOpts & { overlap?: string; gap?: string },
  ): readonly [number, number] {
    const handleSpan = Math.max(0, handle.timing.enterEnd - handle.timing.enterStart);
    const phase = afterOpts.during !== undefined ? windowOf(afterOpts.during) : firstPhase;
    const phaseSpan = phase.end - phase.start;
    let startFrac = handle.timing.enterEnd;
    if (afterOpts.overlap !== undefined) {
      startFrac -= parseMotionTime(afterOpts.overlap, handleSpan, totalSeconds);
    }
    if (afterOpts.gap !== undefined) {
      startFrac += parseMotionTime(afterOpts.gap, handleSpan, totalSeconds);
    }
    if (!reducedMotion && afterOpts.at !== undefined) {
      startFrac += parseMotionTime(afterOpts.at, handleSpan, totalSeconds);
    }
    startFrac = clamp01(startFrac);

    let forFrac: number;
    if (afterOpts.for !== undefined) {
      forFrac = parseMotionTime(afterOpts.for, phaseSpan, totalSeconds);
    } else {
      const sx = reducedMotion ? 0 : (afterOpts.x ?? 0);
      const sy = reducedMotion ? 0 : (afterOpts.y ?? tonePreset?.enter?.y ?? 24);
      const hasExplicitDistance =
        !reducedMotion && (afterOpts.x !== undefined || afterOpts.y !== undefined);
      const dist = Math.hypot(sx, sy);
      const capSec =
        hasExplicitDistance && dist > 0
          ? Math.max(0.16, Math.min(0.5, durationForDistance(280, dist, 100) / 1000))
          : DEFAULT_ENTER_CAP_SECONDS;
      forFrac = Math.min(capSec / totalSeconds, Math.max(0, 1 - startFrac));
    }
    const endFrac = clamp01(startFrac + Math.max(0, forFrac));
    return [startFrac, endFrac];
  }

  function after(
    handle: MotionResult,
    afterOpts: MotionOpts & { overlap?: string; gap?: string } = {},
  ): MotionResult {
    const { overlap: _o, gap: _g, ...rest } = afterOpts;
    const win = afterOpts.window ?? resolveAfterWindow(handle, afterOpts);
    return motion({ ...rest, window: win });
  }

  function withHandle(handle: MotionResult, withOpts: MotionOpts = {}): MotionResult {
    if (withOpts.window) {
      return motion(withOpts);
    }
    const baseStart = handle.timing.enterStart;
    const handleSpan = Math.max(0, handle.timing.enterEnd - baseStart);
    const atFrac =
      !reducedMotion && withOpts.at !== undefined
        ? parseMotionTime(withOpts.at, handleSpan, totalSeconds)
        : 0;
    const startFrac = clamp01(baseStart + atFrac);
    const endFrac =
      withOpts.for !== undefined
        ? clamp01(startFrac + parseMotionTime(withOpts.for, handleSpan, totalSeconds))
        : Math.max(startFrac, handle.timing.enterEnd);
    return motion({ ...withOpts, window: [startFrac, endFrac] });
  }

  function landWith(
    handle: MotionResult,
    landOpts: MotionOpts & { window?: readonly [number, number] } = {},
  ): MotionResult {
    const [w0, w1] = landOpts.window ?? [0.7, 0.95];
    const enterStart = handle.timing.enterStart;
    const enterSpan = Math.max(0, handle.timing.enterEnd - enterStart);
    const subStart = clamp01(enterStart + w0 * enterSpan);
    const subEnd = clamp01(enterStart + Math.max(w0, w1) * enterSpan);
    const { window: _w, ...rest } = landOpts;
    return motion({ ...rest, window: [subStart, subEnd] });
  }

  function cast(
    role: MotionRole,
    castOpts: MotionOpts & {
      enter?: EnterVerb;
      follow?: MotionResult;
      with?: MotionResult;
      overlap?: string;
    } = {},
  ): MotionResult {
    if (role === "static") {
      return makeResult(0, 0, 1, 0, 0, 1, 1, 0, {
        timing: {
          enterStart: 0,
          enterEnd: 0,
          enterStartSeconds: 0,
          enterEndSeconds: 0,
        },
      });
    }

    const { enter: enterVerb, follow, with: withTarget, overlap, ...rest } = castOpts;

    let roleOpts: MotionOpts;
    if (role === "lead") {
      const base: MotionOpts = { y: 20, fromOpacity: 0 };
      roleOpts = enterVerb
        ? { ...base, ...resolveEnterVerbOpts(enterVerb, rest) }
        : { ...base, ...rest };
    } else if (role === "support") {
      const base: MotionOpts = {
        y: 10,
        fromOpacity: 0,
        ...(follow || withTarget ? {} : { at: "80ms" }),
      };
      if (enterVerb) {
        const verbOpts = resolveEnterVerbOpts(enterVerb, {
          ...(enterVerb === "rise" && rest.y === undefined ? { distance: 10 } : {}),
          ...rest,
        });
        roleOpts = { ...base, ...verbOpts };
      } else {
        roleOpts = { ...base, ...rest };
      }
    } else {
      roleOpts = {
        ...rest,
        x: 0,
        y: 0,
        scale: 1,
        rotate: 0,
        fromOpacity: rest.fromOpacity ?? 0,
      };
      delete roleOpts.scaleX;
      delete roleOpts.scaleY;
      delete roleOpts.rotateX;
      delete roleOpts.rotateY;
      delete roleOpts.skewX;
      delete roleOpts.skewY;
      delete roleOpts.perspective;
      delete roleOpts.clip;
    }

    if (withTarget) {
      return withHandle(withTarget, roleOpts);
    }
    if (follow) {
      if (reducedMotion) {
        return withHandle(follow, roleOpts);
      }
      return after(follow, { ...roleOpts, overlap: overlap ?? "50%" });
    }
    return motion(roleOpts);
  }

  function tween(fromOrOpts: number | ValueTweenOpts, to?: number, tweenOpts: TweenOpts = {}): number {
    if (typeof fromOrOpts === "object") {
      return tween(fromOrOpts.from ?? 0, fromOrOpts.to ?? 1, fromOrOpts);
    }
    const from = fromOrOpts;
    const end = to ?? 1;
    const {
      during,
      at = "0s",
      for: forOpt = "100%",
      pattern,
    } = tweenOpts;
    const easingSpec = tweenOpts.easing ?? tweenOpts.ease;
    const phase = during !== undefined ? windowOf(during) : firstPhase;
    const spanLen = phase.end - phase.start;
    const atFrac = parseMotionTime(at, spanLen, totalSeconds);
    const forFrac = parseMotionTime(forOpt, spanLen, totalSeconds);
    const localStart = phase.start + atFrac;
    const localEnd = localStart + forFrac;
    const localSpan = localEnd - localStart;
    const raw =
      localSpan <= 0
        ? sp >= localStart
          ? 1
          : 0
        : clamp01((sp - localStart) / localSpan);

    let eased: number;
    if (pattern === "sine") eased = Math.sin(raw * Math.PI);
    else if (pattern === "pulse")
      eased = 0.5 + 0.5 * Math.sin(raw * Math.PI * 6 - Math.PI / 2);
    else if (pattern === "bounce") eased = easing.easeOutBounce(raw);
    else if (pattern === "linear") eased = raw;
    else eased = resolveEasing(easingSpec, DEFAULT_ENTER_EASING)(raw);

    if (instrument?.onMotion) {
      const localId = tweenOpts.id;
      if (!localId) {
        if (instrument.strictIds) {
          throw new Error(
            `director.tween: missing required id (Media IR). Pass id: "my.tween"`,
          );
        }
        instrument.onIssue?.({
          code: "anonymous_id",
          message: "director.tween has no stable id; motion semantics are sampled",
          sceneId,
          frame,
        });
      } else {
        const tweenEaseDesc = easingDescriptor(easingSpec);
        instrument.onMotion({
          localId,
          sceneId,
          kind: "tween",
          ...(tweenOpts.target !== undefined ? { target: tweenOpts.target } : {}),
          ...(tweenOpts.property !== undefined ? { property: tweenOpts.property } : {}),
          enterStart: localStart,
          enterEnd: localEnd,
          from: { value: from },
          to: { value: end },
          ...(pattern && pattern !== "linear"
            ? { easing: { kind: "named" as const, name: `pattern:${pattern}` } }
            : tweenEaseDesc !== undefined
              ? { easing: tweenEaseDesc }
              : {}),
          ...(pattern !== undefined ? { pattern } : {}),
          frame,
          sceneStartFrame,
          totalFrames,
        });
      }
    }

    return lerp(from, end, eased);
  }

  function beats<N extends string>(opts: BeatsOpts<N>): BeatState<N> {
    const names = opts.of;
    if (names.length === 0) {
      throw new Error("director.beats: `of` must list at least one beat");
    }
    const window = opts.during !== undefined ? windowOf(opts.during) : { start: 0, end: 1 };
    const span = window.end - window.start;
    const local = span <= 0 ? 1 : clamp01((sp - window.start) / span);
    const n = names.length;
    const beatSpan = 1 / n;
    const rawIndex = Math.min(n - 1, Math.floor(local / beatSpan + 1e-9));
    const inBeat = beatSpan <= 0 ? 1 : clamp01((local - rawIndex * beatSpan) / beatSpan);
    const beatSceneSpan = span / n;
    const crossScene =
      opts.cross !== undefined
        ? parseMotionTime(opts.cross, beatSceneSpan, totalSeconds)
        : 0.08 * beatSceneSpan;
    const crossOfBeat = beatSceneSpan > 0 ? Math.max(0, Math.min(0.5, crossScene / beatSceneSpan)) : 0;
    if (rawIndex < n - 1 && crossOfBeat > 0 && inBeat >= 1 - crossOfBeat) {
      const mix = clamp01((inBeat - (1 - crossOfBeat)) / crossOfBeat);
      return {
        crossing: true,
        from: names[rawIndex]!,
        to: names[rawIndex + 1]!,
        mix,
        index: rawIndex,
      };
    }
    return {
      crossing: false,
      name: names[rawIndex]!,
      local: inBeat,
      index: rawIndex,
    };
  }

  function value<T extends number | string>(vOrOpts: T | ValueTweenOpts, valueOpts: ValueOpts = {}): ValueResult<T> | number {
    if (vOrOpts !== null && typeof vOrOpts === "object" && ("from" in vOrOpts || "to" in vOrOpts)) {
      return tween(vOrOpts);
    }
    const v = vOrOpts as T;
    let opacity = 1;
    if (valueOpts.during) {
      const windows = targetsOf(valueOpts.during).map(windowOf);
      if (!windows.some((window) => sp >= window.start && sp < window.end)) opacity = 0;
    }
    if (valueOpts.fadeOn) {
      for (const window of targetsOf(valueOpts.fadeOn).map(windowOf)) {
        if (sp >= window.start) {
          const spanLen = window.end - window.start;
          opacity *= 1 - (spanLen <= 0 ? 1 : clamp01((sp - window.start) / spanLen));
        }
      }
    }
    return { current: v, opacity };
  }

  const parentWindow: ClipWindow = { start: 0, end: 1 };

  const result: Director = {
    progress: sp,
    seconds: secs,
    active: activeName,
    phases: phasesView as Director["phases"],
    in: phaseIn,
    phaseIn,
    phaseLocal,
    at: phaseAt,
    beats,
    span,
    transition,
    inSpan,
    motion,
    cast,
    enter: enterVerbMotion,
    after,
    with: withHandle,
    landWith,
    tween,
    value: value as Director["value"],
    clip: (clipOpts: ClipOpts) =>
      createDirectorClip(
        reducedMotion && ctx.reducedMotion === undefined
          ? { ...ctx, reducedMotion: true }
          : ctx,
        resolveClipWindow(clipOpts, parentWindow, totalSeconds, phaseMap),
        phaseMap,
        createDirector,
      ),
  };
  return result as unknown as DirectorOf<P>;
}

function resolvePhaseConfig(phases: PhaseConfig | undefined, opts?: DirectorOpts): PhaseConfig {
  const fromOpts = opts?.acts || opts?.cues
    ? {
        ...(opts.acts ? { acts: opts.acts } : {}),
        ...(opts.cues ? { cues: opts.cues } : {}),
      }
    : undefined;
  if (phases === undefined) return fromOpts ?? DEFAULT_PHASES;
  if (!fromOpts) return phases;
  if (isStructuredPhaseConfig(phases)) {
    return {
      ...(phases.acts || opts?.acts ? { acts: { ...phases.acts, ...opts?.acts } } : {}),
      ...(phases.cues || opts?.cues ? { cues: { ...phases.cues, ...opts?.cues } } : {}),
    };
  }
  return {
    acts: { ...(phases as FlatPhaseConfig), ...opts?.acts },
    ...(opts?.cues ? { cues: opts.cues } : {}),
  };
}
