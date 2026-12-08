/**
 * Ambient & polish animation vocabulary helpers.
 *
 * Pure, zero-dependency, deterministic functions of time or progress returning
 * structured motion values compatible with `mergeMotion()`, CSS transforms,
 * and FLIP shared-element layouts.
 */

import * as easingModule from "./easing.js";
import {
  clamp01,
  easeInOutCubic,
  easeInOutSine,
  easeOutCubic,
  EASING_NAMES,
  linear,
  type EasingFn,
  type EasingName,
} from "./easing.js";
import { clamp, lerp, repeat } from "./math-basic.js";

const EASING_MAP: Record<EasingName, EasingFn> = {
  linear: easingModule.linear,
  easeInQuad: easingModule.easeInQuad,
  easeOutQuad: easingModule.easeOutQuad,
  easeInOutQuad: easingModule.easeInOutQuad,
  easeInSine: easingModule.easeInSine,
  easeOutSine: easingModule.easeOutSine,
  easeInOutSine: easingModule.easeInOutSine,
  easeInCubic: easingModule.easeInCubic,
  easeOutCubic: easingModule.easeOutCubic,
  easeInOutCubic: easingModule.easeInOutCubic,
  easeInQuart: easingModule.easeInQuart,
  easeOutQuart: easingModule.easeOutQuart,
  easeInOutQuart: easingModule.easeInOutQuart,
  easeInQuint: easingModule.easeInQuint,
  easeOutQuint: easingModule.easeOutQuint,
  easeInOutQuint: easingModule.easeInOutQuint,
  easeInExpo: easingModule.easeInExpo,
  easeOutExpo: easingModule.easeOutExpo,
  easeInOutExpo: easingModule.easeInOutExpo,
  easeInCirc: easingModule.easeInCirc,
  easeOutCirc: easingModule.easeOutCirc,
  easeInOutCirc: easingModule.easeInOutCirc,
  easeInBack: easingModule.easeInBack,
  easeOutBack: easingModule.easeOutBack,
  easeInOutBack: easingModule.easeInOutBack,
  easeInElastic: easingModule.easeInElastic,
  easeOutElastic: easingModule.easeOutElastic,
  easeInOutElastic: easingModule.easeInOutElastic,
  easeInBounce: easingModule.easeInBounce,
  easeOutBounce: easingModule.easeOutBounce,
  easeInOutBounce: easingModule.easeInOutBounce,
};

function resolveEasing(easingOpt: EasingName | EasingFn | undefined): EasingFn {
  if (easingOpt === undefined) return linear;
  if (typeof easingOpt === "function") return easingOpt;
  const fn = EASING_MAP[easingOpt];
  if (!fn) {
    throw new Error(
      `Unknown easing "${easingOpt}". Valid names: ${EASING_NAMES.join(", ")}`,
    );
  }
  return fn;
}

function parsePeriodSeconds(period: number | string, caller: string): number {
  let seconds: number;
  if (typeof period === "number") {
    seconds = period;
  } else {
    const trimmed = period.trim();
    if (trimmed.endsWith("ms")) {
      seconds = parseFloat(trimmed) / 1000;
    } else if (trimmed.endsWith("s")) {
      seconds = parseFloat(trimmed);
    } else {
      throw new Error(`${caller}: period "${period}" must end with "s" or "ms"`);
    }
  }
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new Error(`${caller}: period must be a positive finite duration`);
  }
  return seconds;
}

function cleanZero(n: number): number {
  return Object.is(n, -0) || Math.abs(n) < 1e-12 ? 0 : n;
}

// =============================================================================
// 1. Ambient Continuous Motion (Float, Pulse, Orbit, Shimmer)
// =============================================================================

export interface FloatOptions {
  /** Peak displacement in px. Default: 4 */
  amplitude?: number;
  /** Duration of one full cycle (e.g. "3s", "1500ms", or seconds). Default: "3s" */
  period?: number | string;
  /** Phase offset in radians. Default: 0 */
  phase?: number;
  /** Oscillation axis. Default: "y" */
  axis?: "y" | "x";
}

export interface FloatResult {
  x?: number;
  y?: number;
}

/**
 * Ambient sinusoidal drift ("float" / hover bob).
 *
 * Compatible with `mergeMotion()`: returns `{ y }` or `{ x }`.
 */
export function float(timeSeconds: number, opts?: FloatOptions): FloatResult {
  const amplitude = opts?.amplitude ?? 4;
  const periodSec = parsePeriodSeconds(opts?.period ?? "3s", "float");
  const phase = opts?.phase ?? 0;
  const axis = opts?.axis ?? "y";

  const angle = (2 * Math.PI * timeSeconds) / periodSec + phase;
  const offset = cleanZero(amplitude * Math.sin(angle));

  return axis === "x" ? { x: offset } : { y: offset };
}

export interface PulseOptions {
  /** Scale delta added to 1 at peak (range `1 .. 1 + scale`). Default: 0.03 */
  scale?: number;
  /** Minimum opacity at trough (range `opacity .. 1`). Default: 0.85 */
  opacity?: number;
  /** Duration of one full cycle. Default: "2s" */
  period?: number | string;
  /** Phase offset in radians. Default: 0 */
  phase?: number;
}

export interface PulseResult {
  scale: number;
  opacity: number;
}

/**
 * Ambient rhythmic breathing / heartbeat ("pulse").
 *
 * Starts at resting scale (`1`) at `t = 0, phase = 0` and smoothly oscillates
 * scale in `[1, 1 + scale]` and opacity in `[opacity, 1]`.
 * Compatible with `mergeMotion()`.
 */
export function pulse(timeSeconds: number, opts?: PulseOptions): PulseResult {
  const scaleDelta = opts?.scale ?? 0.03;
  const minOpacity = clamp01(opts?.opacity ?? 0.85);
  const periodSec = parsePeriodSeconds(opts?.period ?? "2s", "pulse");
  const phase = opts?.phase ?? 0;

  const angle = (2 * Math.PI * timeSeconds) / periodSec + phase;
  // Cosine wave normalized to 0..1 so t=0, phase=0 starts cleanly at rest (wave = 0)
  const wave = (1 - Math.cos(angle)) / 2;

  return {
    scale: 1 + scaleDelta * wave,
    opacity: lerp(minOpacity, 1, wave),
  };
}

export interface OrbitOptions {
  /** Horizontal radius in px. Default: 40 */
  rx?: number;
  /** Vertical radius in px. Defaults to `rx` (circular orbit). */
  ry?: number;
  /** Duration of one full revolution. Default: "4s" */
  period?: number | string;
  /** Starting angle offset in radians. Default: 0 */
  phase?: number;
  /** Direction of revolution in screen space (`+x` right, `+y` down). Default: true */
  clockwise?: boolean;
}

export interface OrbitResult {
  x: number;
  y: number;
  angleDeg: number;
}

/**
 * Continuous circular or elliptical orbital trajectory ("orbit").
 *
 * Returns `{ x, y, angleDeg }` where `angleDeg` is the continuous orbital angle
 * in degrees (`0` at `+x`, increasing clockwise when `clockwise: true`).
 */
export function orbit(timeSeconds: number, opts?: OrbitOptions): OrbitResult {
  const rx = opts?.rx ?? 40;
  const ry = opts?.ry ?? rx;
  const periodSec = parsePeriodSeconds(opts?.period ?? "4s", "orbit");
  const phase = opts?.phase ?? 0;
  const clockwise = opts?.clockwise ?? true;

  const dir = clockwise ? 1 : -1;
  const angle = dir * ((2 * Math.PI * timeSeconds) / periodSec) + phase;

  return {
    x: cleanZero(rx * Math.cos(angle)),
    y: cleanZero(ry * Math.sin(angle)),
    angleDeg: cleanZero((angle * 180) / Math.PI),
  };
}

export interface ShimmerOptions {
  /** Duration of one sweep across the element. Default: "2s" */
  period?: number | string;
  /** Gradient sweep angle in degrees. Default: 110 */
  angleDeg?: number;
  /** Highlight band width in percentage points. Default: 30 */
  widthPct?: number;
}

export interface ShimmerResult {
  /** Normalized sawtooth sweep progress in `[0, 1)`. */
  progress: number;
  /** Center position of the highlight band in percentage points. */
  offsetPct: number;
  /** CSS `linear-gradient(...)` value for overlay/background highlight sweeps. */
  gradient: string;
}

/**
 * Specular highlight sweep across a card, pill, or skeleton ("shimmer").
 */
export function shimmer(timeSeconds: number, opts?: ShimmerOptions): ShimmerResult {
  const periodSec = parsePeriodSeconds(opts?.period ?? "2s", "shimmer");
  const angleDeg = opts?.angleDeg ?? 110;
  const widthPct = Math.max(1, opts?.widthPct ?? 30);

  const progress = clamp01(repeat(timeSeconds, periodSec) / periodSec);
  const offsetPct = lerp(-widthPct, 100 + widthPct, progress);
  const half = widthPct / 2;
  const start = (offsetPct - half).toFixed(2);
  const mid = offsetPct.toFixed(2);
  const end = (offsetPct + half).toFixed(2);

  const gradient = `linear-gradient(${angleDeg}deg, transparent ${start}%, rgba(255, 255, 255, 0.35) ${mid}%, transparent ${end}%)`;

  return {
    progress,
    offsetPct: cleanZero(offsetPct),
    gradient,
  };
}

// =============================================================================
// 2. Expressive & Physical Motion (Shake, Anticipation, Squash & Stretch, Arc)
// =============================================================================

export interface ShakeOptions {
  /** Initial peak displacement in px. Default: 10 */
  amplitude?: number;
  /** Number of full oscillation cycles over `[0, 1]`. Default: 4 */
  cycles?: number;
  /** Shake axis. Default: "x" */
  axis?: "x" | "y";
}

export interface ShakeResult {
  x?: number;
  y?: number;
}

/**
 * Damped sinusoidal rejection / error jitter ("shake").
 *
 * Guaranteed to evaluate to exactly `0` at `progress <= 0` and `progress >= 1`.
 * Compatible with `mergeMotion()`.
 */
export function shake(progress: number, opts?: ShakeOptions): ShakeResult {
  const p = clamp01(progress);
  const amplitude = opts?.amplitude ?? 10;
  const cycles = opts?.cycles ?? 4;
  const axis = opts?.axis ?? "x";

  if (p <= 0 || p >= 1) {
    return axis === "y" ? { y: 0 } : { x: 0 };
  }

  const envelope = 1 - p;
  const offset = cleanZero(amplitude * Math.sin(p * cycles * 2 * Math.PI) * envelope);
  return axis === "y" ? { y: offset } : { x: offset };
}

export interface AnticipationOptions {
  /** Fraction of progress spent winding up before launch (`0..0.9`). Default: 0.18 */
  windup?: number;
  /** Negative counter-move amplitude at peak windup. Default: 0.15 */
  dip?: number;
}

/**
 * Disney-principle anticipation curve ("anticipation").
 *
 * Maps `progress` (`0 -> 1`) through a small counter-move dip of `-dip` during
 * the first `windup` fraction, then accelerates cleanly and settles smoothly at `1`.
 */
export function anticipation(progress: number, opts?: AnticipationOptions): number {
  const p = clamp01(progress);
  const windup = clamp(opts?.windup ?? 0.18, 0, 0.9);
  const dip = Math.max(0, opts?.dip ?? 0.15);

  if (p <= 0) return 0;
  if (p >= 1) return 1;
  if (windup === 0) return easeOutCubic(p);

  if (p <= windup) {
    const u = p / windup;
    return cleanZero(-dip * easeInOutSine(u));
  }

  const v = (p - windup) / (1 - windup);
  return lerp(-dip, 1, easeInOutCubic(v));
}

export interface SquashStretchOptions {
  /** Maximum stretch/squash ratio delta (clamped). Default: 0.18 */
  maxAmount?: number;
  /** Velocity magnitude at which `maxAmount` is reached. Default: 1000 */
  referenceVelocity?: number;
  /** Primary axis of travel that stretches under speed. Default: "y" */
  axis?: "y" | "x";
}

export interface SquashStretchResult {
  scaleX: number;
  scaleY: number;
}

/**
 * Area-preserving squash & stretch driven by velocity ("squashStretch").
 *
 * Maintains `scaleX * scaleY === 1` while stretching along the motion `axis`
 * up to `1 + maxAmount`.
 */
export function squashStretch(
  velocity: number,
  opts?: SquashStretchOptions,
): SquashStretchResult {
  const maxAmount = clamp(opts?.maxAmount ?? 0.18, 0, 0.95);
  const referenceVelocity = Math.max(1e-6, opts?.referenceVelocity ?? 1000);
  const axis = opts?.axis ?? "y";

  const speedRatio = clamp01(Math.abs(velocity) / referenceVelocity);
  const stretch = 1 + speedRatio * maxAmount;
  const squash = 1 / stretch;

  return axis === "x"
    ? { scaleX: stretch, scaleY: squash }
    : { scaleX: squash, scaleY: stretch };
}

export interface Point2D {
  x: number;
  y: number;
}

export interface ArcOptions {
  /**
   * Perpendicular deflection at the curve midpoint in px.
   * Positive values arc counter-clockwise from the travel vector (upward for left-to-right motion).
   * Default: 25% of the chord distance.
   */
  bend?: number;
  /** Optional easing applied to `progress` along the curve. */
  easing?: EasingName | EasingFn;
}

export interface ArcResult {
  x: number;
  y: number;
  /** Tangent angle in degrees (`0 = right, 90 = down`). */
  angleDeg: number;
}

/**
 * Quadratic Bezier curved trajectory with tangent heading ("arc").
 */
export function arc(
  from: Point2D,
  to: Point2D,
  progress: number,
  opts?: ArcOptions,
): ArcResult {
  const p = clamp01(progress);
  const t = resolveEasing(opts?.easing)(p);

  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);

  if (len <= 1e-9) {
    return { x: from.x, y: from.y, angleDeg: 0 };
  }

  const bend = opts?.bend ?? len * 0.25;
  // Unit normal rotated -90deg in screen space (+x right, +y down)
  const nx = dy / len;
  const ny = -dx / len;

  // Control point offset by 2*bend so B(0.5) is deflected by exactly `bend` px
  const cx = (from.x + to.x) / 2 + nx * (2 * bend);
  const cy = (from.y + to.y) / 2 + ny * (2 * bend);

  const inv = 1 - t;
  const x = inv * inv * from.x + 2 * inv * t * cx + t * t * to.x;
  const y = inv * inv * from.y + 2 * inv * t * cy + t * t * to.y;

  // Tangent derivative B'(t) = 2(1-t)(C - P0) + 2t(P1 - C)
  const tx = 2 * inv * (cx - from.x) + 2 * t * (to.x - cx);
  const ty = 2 * inv * (cy - from.y) + 2 * t * (to.y - cy);
  const angleDeg =
    Math.hypot(tx, ty) > 1e-9 ? (Math.atan2(ty, tx) * 180) / Math.PI : 0;

  return {
    x: cleanZero(x),
    y: cleanZero(y),
    angleDeg: cleanZero(angleDeg),
  };
}

// =============================================================================
// 3. Typography & Data Continuity (Number Ticker, Text Morph, FLIP Rect)
// =============================================================================

export interface NumberTickerOptions {
  /** Number of decimal places to display. Default: 0 */
  decimals?: number;
  /** Optional easing applied to `progress`. Default: "linear" */
  easing?: EasingName | EasingFn;
  /** Custom number formatter applied to the rounded display value. */
  format?: (n: number) => string;
  /** Optional BCP-47 locale for `Intl.NumberFormat` when `format` is omitted. */
  locale?: string;
}

export interface TickerDigit {
  /** Current formatted character at this slot. */
  char: string;
  /** Previous digit/character before the current roll step. */
  prev: string;
  /** Next digit/character at the end of the current roll step. */
  next: string;
  /** Roll progress in `[0, 1)` for this character slot (`0` when stationary or non-digit). */
  roll: number;
  /** Whether this slot represents an ASCII digit (`0-9`). */
  isDigit: boolean;
}

export interface NumberTickerResult {
  value: number;
  formatted: string;
  digits: ReadonlyArray<TickerDigit>;
}

function formatTickerNumber(
  num: number,
  decimals: number,
  opts?: NumberTickerOptions,
): string {
  const safeNum = cleanZero(num);
  if (opts?.format) {
    return opts.format(safeNum);
  }
  if (opts?.locale) {
    return new Intl.NumberFormat(opts.locale, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(safeNum);
  }
  return safeNum.toFixed(decimals);
}

/**
 * Deterministic count-up and rolling-digit odometer ticker ("numberTicker").
 */
export function numberTicker(
  from: number,
  to: number,
  progress: number,
  opts?: NumberTickerOptions,
): NumberTickerResult {
  const p = clamp01(progress);
  const t = resolveEasing(opts?.easing)(p);
  const decimals = Math.max(0, Math.floor(opts?.decimals ?? 0));

  const factor = Math.pow(10, decimals);
  const rawValue = lerp(from, to, t);
  const value = cleanZero(Math.round(rawValue * factor) / factor);
  const formatted = formatTickerNumber(value, decimals, opts);

  const step = 1 / factor;
  const scaled = rawValue / step;
  const floorScaled = Math.floor(scaled);
  const ceilScaled = Math.ceil(scaled);
  const descending = to < from;

  let prevStr = formatted;
  let nextStr = formatted;
  let stepRoll = 0;

  if (p > 0 && p < 1 && Math.abs(to - from) > 1e-12) {
    if (descending) {
      const frac = ceilScaled - scaled;
      if (frac > 1e-9 && frac < 1 - 1e-9) {
        prevStr = formatTickerNumber(ceilScaled * step, decimals, opts);
        nextStr = formatTickerNumber(floorScaled * step, decimals, opts);
        stepRoll = frac;
      }
    } else {
      const frac = scaled - floorScaled;
      if (frac > 1e-9 && frac < 1 - 1e-9) {
        prevStr = formatTickerNumber(floorScaled * step, decimals, opts);
        nextStr = formatTickerNumber((floorScaled + 1) * step, decimals, opts);
        stepRoll = frac;
      }
    }
  }

  const chars = Array.from(formatted);
  const prevChars = Array.from(prevStr);
  const nextChars = Array.from(nextStr);

  const digits: TickerDigit[] = chars.map((ch, idx) => {
    const isDigit = ch >= "0" && ch <= "9";
    if (!isDigit) {
      return { char: ch, prev: ch, next: ch, roll: 0, isDigit: false };
    }
    const rightIdx = chars.length - 1 - idx;
    const pChar = prevChars[prevChars.length - 1 - rightIdx] ?? "0";
    const nChar = nextChars[nextChars.length - 1 - rightIdx] ?? "0";
    const rolls = stepRoll > 0 && pChar !== nChar;
    return {
      char: ch,
      prev: pChar,
      next: nChar,
      roll: rolls ? stepRoll : 0,
      isDigit: true,
    };
  });

  return { value, formatted, digits };
}

export interface TextMorphOptions {
  /** Peak crossfade blur in px for exiting/entering characters. Default: 4 */
  maxBlur?: number;
}

export interface TextMorphGlyph {
  char: string;
  opacity: number;
  blur: number;
  xOffset: number;
  role: "kept" | "exiting" | "entering";
}

/**
 * Deterministic character-level diff morph with subtle crossfade blur ("textMorph").
 */
export function textMorph(
  fromText: string,
  toText: string,
  progress: number,
  opts?: TextMorphOptions,
): ReadonlyArray<TextMorphGlyph> {
  const p = clamp01(progress);
  const maxBlur = Math.max(0, opts?.maxBlur ?? 4);
  const fromChars = Array.from(fromText);
  const toChars = Array.from(toText);

  const m = fromChars.length;
  const n = toChars.length;

  // LCS DP table for deterministic character alignment
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0),
  );
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (fromChars[i] === toChars[j]) {
        dp[i]![j] = 1 + dp[i + 1]![j + 1]!;
      } else {
        dp[i]![j] = Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
      }
    }
  }

  const easedSlide = easeInOutCubic(p);
  const exitOpacity = cleanZero(1 - easeInOutCubic(p));
  const exitBlur = cleanZero(maxBlur * easeOutCubic(p));
  const enterOpacity = cleanZero(easeInOutCubic(p));
  const enterBlur = cleanZero(maxBlur * (1 - easeOutCubic(p)));

  const glyphs: TextMorphGlyph[] = [];
  let i = 0;
  let j = 0;

  while (i < m || j < n) {
    if (i < m && j < n && fromChars[i] === toChars[j]) {
      const indexDelta = i - j;
      glyphs.push({
        char: toChars[j]!,
        opacity: 1,
        blur: 0,
        xOffset: cleanZero(indexDelta * 8 * (1 - easedSlide)),
        role: "kept",
      });
      i++;
      j++;
    } else if (i < m && (j === n || dp[i + 1]![j]! >= dp[i]![j + 1]!)) {
      glyphs.push({
        char: fromChars[i]!,
        opacity: exitOpacity,
        blur: exitBlur,
        xOffset: 0,
        role: "exiting",
      });
      i++;
    } else if (j < n) {
      glyphs.push({
        char: toChars[j]!,
        opacity: enterOpacity,
        blur: enterBlur,
        xOffset: 0,
        role: "entering",
      });
      j++;
    }
  }

  return glyphs;
}

export interface Rect2D {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface InterpolatedRect extends Rect2D {
  /** FLIP scale relative to `to.width` (`1` at `progress = 1`). */
  scaleX: number;
  /** FLIP scale relative to `to.height` (`1` at `progress = 1`). */
  scaleY: number;
  /** FLIP X translation relative to `to.x` (`0` at `progress = 1`). */
  translateX: number;
  /** FLIP Y translation relative to `to.y` (`0` at `progress = 1`). */
  translateY: number;
}

/**
 * Deterministic FLIP / shared-element rect continuity helper ("interpolateRect").
 *
 * Returns both the interpolated bounding box `{ x, y, width, height }` and the
 * FLIP transform deltas `{ scaleX, scaleY, translateX, translateY }` relative to
 * the target `to` box (for `transform-origin: top left`).
 */
export function interpolateRect(
  from: Rect2D,
  to: Rect2D,
  progress: number,
  easing?: EasingName | EasingFn,
): InterpolatedRect {
  const p = clamp01(progress);
  const t = resolveEasing(easing)(p);

  const x = cleanZero(lerp(from.x, to.x, t));
  const y = cleanZero(lerp(from.y, to.y, t));
  const width = cleanZero(lerp(from.width, to.width, t));
  const height = cleanZero(lerp(from.height, to.height, t));

  const scaleX = to.width > 1e-9 ? width / to.width : 1;
  const scaleY = to.height > 1e-9 ? height / to.height : 1;
  const translateX = cleanZero(x - to.x);
  const translateY = cleanZero(y - to.y);

  return {
    x,
    y,
    width,
    height,
    scaleX,
    scaleY,
    translateX,
    translateY,
  };
}
