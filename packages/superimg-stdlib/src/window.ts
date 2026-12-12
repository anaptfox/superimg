//! Pure time-window and deterministic PRNG helpers usable outside `render(ctx)`.

import Alea from "./alea.js";
import * as easings from "./easing.js";
import type { EasingFn, EasingName } from "./easing.js";

export type WindowEasing = EasingName | EasingFn;

function resolveWindowEasing(ease?: WindowEasing): EasingFn | undefined {
  if (ease === undefined) return undefined;
  if (typeof ease === "function") return ease;
  const fn = (easings as unknown as Record<string, EasingFn | undefined>)[ease];
  if (typeof fn !== "function") {
    throw new Error(`Unknown easing "${ease}". Valid names: ${easings.EASING_NAMES.join(", ")}`);
  }
  return fn;
}

/**
 * Pure clamped 0→1 window over `[start, end]` with optional easing.
 * Works with seconds, frames, or normalized progress — no `ctx.director()` required.
 */
export function span(
  t: number,
  start: number,
  end: number,
  easing?: WindowEasing,
): number {
  let raw: number;
  if (end === start) {
    raw = t >= start ? 1 : 0;
  } else {
    raw = (t - start) / (end - start);
    if (raw <= 0) raw = 0;
    else if (raw >= 1) raw = 1;
  }
  const fn = resolveWindowEasing(easing);
  return fn ? fn(raw) : raw;
}

/**
 * Pure fade-in → hold → fade-out visibility envelope over `[start, end]`.
 * Ramps 0→1 across `[start, start + fadeIn]`, holds at 1, ramps 1→0 across `[end - fadeOut, end]`.
 */
export interface EnvelopeOptions {
  enter: { seconds: number; ease?: WindowEasing };
  exit: { seconds: number; ease?: WindowEasing };
  combine?: "min" | "multiply";
}

type CueWindow = { startSec: number; endSec: number };
export function env(window: CueWindow, t: number, options: EnvelopeOptions): number;
export function env(t: number, start: number, end: number, fadeIn?: number, fadeOut?: number, easing?: WindowEasing): number;
export function env(
  timeOrWindow: number | CueWindow,
  startOrTime: number,
  endOrOptions: number | EnvelopeOptions,
  fadeIn = 0.25,
  fadeOut = fadeIn,
  easing?: WindowEasing,
): number {
  if (typeof timeOrWindow !== "number" && typeof endOrOptions !== "number") {
    const { startSec, endSec } = timeOrWindow;
    const { enter, exit, combine } = endOrOptions;
    if (![startSec, endSec, startOrTime, enter.seconds, exit.seconds].every(Number.isFinite) ||
        enter.seconds < 0 || exit.seconds < 0) throw new RangeError("Invalid envelope time");
    if (startOrTime <= startSec || startOrTime >= endSec) return 0;
    const a = span(startOrTime, startSec, startSec + enter.seconds, enter.ease);
    const b = 1 - span(startOrTime, endSec - exit.seconds, endSec, exit.ease);
    return combine === "multiply" ? a * b : Math.min(a, b);
  }
  if (typeof timeOrWindow !== "number" || typeof endOrOptions !== "number") throw new TypeError("Invalid envelope");
  const t = timeOrWindow, start = startOrTime, end = endOrOptions;
  if (t <= start || t >= end || end <= start) return 0;
  const enter = fadeIn > 0 ? span(t, start, start + fadeIn, easing) : 1;
  const exit = fadeOut > 0 ? 1 - span(t, end - fadeOut, end, easing) : 1;
  return Math.min(enter, exit);
}

/**
 * Create a deterministic seeded PRNG returning numbers in `[0, 1)`.
 */
export function seededRandom(seed: string | number = 0): () => number {
  return Alea(seed);
}
