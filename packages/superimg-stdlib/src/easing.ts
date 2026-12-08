/**
 * Easing functions for SuperImg animations
 *
 * All functions take a normalized time value `t` in the range [0, 1]
 * and return an eased value, typically also in [0, 1].
 *
 * @example
 * ```ts
 * import { easeOutCubic } from '@foxworth/superimg/stdlib';
 *
 * const progress = easeOutCubic(0.5); // 0.875
 * ```
 */

/**
 * Clamp a value to the range [0, 1]
 */
export function clamp01(t: number): number {
  return Math.max(0, Math.min(1, t));
}

/** Easing function: takes t in [0,1], returns eased value */
export type EasingFn = (t: number) => number;

/** Named easing keys supported by public animation helpers */
export const EASING_NAMES = [
  "linear",
  "easeInQuad",
  "easeOutQuad",
  "easeInOutQuad",
  "easeInSine",
  "easeOutSine",
  "easeInOutSine",
  "easeInCubic",
  "easeOutCubic",
  "easeInOutCubic",
  "easeInQuart",
  "easeOutQuart",
  "easeInOutQuart",
  "easeInQuint",
  "easeOutQuint",
  "easeInOutQuint",
  "easeInExpo",
  "easeOutExpo",
  "easeInOutExpo",
  "easeInCirc",
  "easeOutCirc",
  "easeInOutCirc",
  "easeInBack",
  "easeOutBack",
  "easeInOutBack",
  "easeInElastic",
  "easeOutElastic",
  "easeInOutElastic",
  "easeInBounce",
  "easeOutBounce",
  "easeInOutBounce",
  "easeOutUi",
  "easeInOutUi",
  "easeDrawer",
  "easeMaterial",
] as const;

export type EasingName = (typeof EASING_NAMES)[number];

/**
 * Linear easing (no easing, identity function).
 * @ai-hint Use for constant-speed movement or when easing is applied elsewhere.
 * @param t - Normalized time in [0, 1] (clamped internally)
 * @returns The clamped input value
 */
export function linear(t: number): number {
  return clamp01(t);
}

// ============================================================================
// Quad Family — simple quadratic (t²), gentle acceleration
// ============================================================================

export function easeInQuad(t: number): number {
  const x = clamp01(t);
  return x * x;
}

export function easeOutQuad(t: number): number {
  const x = 1 - clamp01(t);
  return 1 - x * x;
}

export function easeInOutQuad(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

// ============================================================================
// Sine Family — gentle, CSS default feel
// ============================================================================

export function easeInSine(t: number): number {
  const x = clamp01(t);
  return 1 - Math.cos((x * Math.PI) / 2);
}

export function easeOutSine(t: number): number {
  const x = clamp01(t);
  return Math.sin((x * Math.PI) / 2);
}

export function easeInOutSine(t: number): number {
  const x = clamp01(t);
  return -(Math.cos(Math.PI * x) - 1) / 2;
}

// ============================================================================
// Cubic Family
// ============================================================================

/**
 * Cubic ease-in: slow start, accelerating toward the end.
 * @ai-hint Most common "speed up" curve. Output grows as t³.
 * @param t - Normalized time in [0, 1] (clamped internally)
 * @returns Eased value in [0, 1]
 */
export function easeInCubic(t: number): number {
  const x = clamp01(t);
  return x * x * x;
}

/**
 * Cubic ease-out: fast start, decelerating toward the end.
 * @ai-hint Best default for entrance animations (fade-in, slide-in).
 * @param t - Normalized time in [0, 1] (clamped internally)
 * @returns Eased value in [0, 1]
 */
export function easeOutCubic(t: number): number {
  const x = 1 - clamp01(t);
  return 1 - x * x * x;
}

/**
 * Cubic ease-in-out: slow start and end, fast in the middle.
 * @ai-hint Good for looping animations or elements that enter and exit.
 * @param t - Normalized time in [0, 1] (clamped internally)
 * @returns Eased value in [0, 1]
 */
export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

// ============================================================================
// Quart Family
// ============================================================================

export function easeInQuart(t: number): number {
  const x = clamp01(t);
  return x * x * x * x;
}

export function easeOutQuart(t: number): number {
  const x = 1 - clamp01(t);
  return 1 - x * x * x * x;
}

export function easeInOutQuart(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 8 * x * x * x * x : 1 - Math.pow(-2 * x + 2, 4) / 2;
}

// ============================================================================
// Quint Family — t⁵
// ============================================================================

export function easeInQuint(t: number): number {
  const x = clamp01(t);
  return x * x * x * x * x;
}

export function easeOutQuint(t: number): number {
  const x = 1 - clamp01(t);
  return 1 - x * x * x * x * x;
}

export function easeInOutQuint(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 16 * x * x * x * x * x : 1 - Math.pow(-2 * x + 2, 5) / 2;
}

// ============================================================================
// Exponential Family
// ============================================================================

export function easeInExpo(t: number): number {
  const x = clamp01(t);
  return x === 0 ? 0 : Math.pow(2, 10 * (x - 1));
}

export function easeOutExpo(t: number): number {
  const x = clamp01(t);
  return x === 1 ? 1 : 1 - Math.pow(2, -10 * x);
}

export function easeInOutExpo(t: number): number {
  const x = clamp01(t);
  if (x === 0) return 0;
  if (x === 1) return 1;
  return x < 0.5
    ? Math.pow(2, 20 * x - 10) / 2
    : (2 - Math.pow(2, -20 * x + 10)) / 2;
}

// ============================================================================
// Circ Family — circular curve
// ============================================================================

export function easeInCirc(t: number): number {
  const x = clamp01(t);
  return 1 - Math.sqrt(1 - x * x);
}

export function easeOutCirc(t: number): number {
  const x = clamp01(t) - 1;
  return Math.sqrt(1 - x * x);
}

export function easeInOutCirc(t: number): number {
  const x = clamp01(t);
  return x < 0.5
    ? (1 - Math.sqrt(1 - Math.pow(2 * x, 2))) / 2
    : (Math.sqrt(1 - Math.pow(-2 * x + 2, 2)) + 1) / 2;
}

// ============================================================================
// Back (Overshoot) Family
// ============================================================================

const BACK_C1 = 1.70158;
const BACK_C3 = BACK_C1 + 1;

export function easeInBack(t: number): number {
  const x = clamp01(t);
  const c3 = BACK_C3;
  return c3 * x * x * x - BACK_C1 * x * x;
}

export function easeOutBack(t: number): number {
  const x = clamp01(t);
  const c3 = BACK_C3;
  return 1 + c3 * Math.pow(x - 1, 3) + BACK_C1 * Math.pow(x - 1, 2);
}

export function easeInOutBack(t: number): number {
  const x = clamp01(t);
  const c1 = BACK_C1;
  const c2 = c1 * 1.525;
  return x < 0.5
    ? (Math.pow(2 * x, 2) * ((c2 + 1) * 2 * x - c2)) / 2
    : (Math.pow(2 * x - 2, 2) * ((c2 + 1) * (x * 2 - 2) + c2) + 2) / 2;
}

// ============================================================================
// Elastic Family
// ============================================================================

const ELASTIC_C4 = (2 * Math.PI) / 3;

export function easeInElastic(t: number): number {
  const x = clamp01(t);
  if (x === 0) return 0;
  if (x === 1) return 1;
  return -Math.pow(2, 10 * x - 10) * Math.sin((x * 10 - 10.75) * ELASTIC_C4);
}

export function easeOutElastic(t: number): number {
  const x = clamp01(t);
  if (x === 0) return 0;
  if (x === 1) return 1;
  return Math.pow(2, -10 * x) * Math.sin((x * 10 - 0.75) * ELASTIC_C4) + 1;
}

export function easeInOutElastic(t: number): number {
  const x = clamp01(t);
  if (x === 0) return 0;
  if (x === 1) return 1;
  return x < 0.5
    ? -(Math.pow(2, 20 * x - 10) * Math.sin(((20 * x - 11.125) * (2 * Math.PI)) / 4.5)) / 2
    : (Math.pow(2, -20 * x + 10) * Math.sin(((20 * x - 11.125) * (2 * Math.PI)) / 4.5)) / 2 + 1;
}

// ============================================================================
// Bounce Family
// ============================================================================

function bounceOut(t: number): number {
  const n1 = 7.5625;
  const d1 = 2.75;

  if (t < 1 / d1) {
    return n1 * t * t;
  } else if (t < 2 / d1) {
    return n1 * (t -= 1.5 / d1) * t + 0.75;
  } else if (t < 2.5 / d1) {
    return n1 * (t -= 2.25 / d1) * t + 0.9375;
  } else {
    return n1 * (t -= 2.625 / d1) * t + 0.984375;
  }
}

export function easeInBounce(t: number): number {
  const x = clamp01(t);
  return 1 - bounceOut(1 - x);
}

export function easeOutBounce(t: number): number {
  return bounceOut(clamp01(t));
}

export function easeInOutBounce(t: number): number {
  const x = clamp01(t);
  return x < 0.5
    ? (1 - bounceOut(1 - 2 * x)) / 2
    : (1 + bounceOut(2 * x - 1)) / 2;
}

// ============================================================================
// Cubic Bezier & Curated Asymmetric UI Curves
// ============================================================================

/**
 * Create a cubic-bezier easing function from CSS-style control points `(x1, y1, x2, y2)`.
 * Uses safeguarded Newton-Raphson root-finding with bisection fallback.
 * Input `t` is clamped to [0, 1] and exact at 0 and 1; `y1`/`y2` may exceed [0, 1] for overshoot.
 */
export function cubicBezier(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): EasingFn {
  const cx1 = clamp01(Number.isFinite(x1) ? x1 : 0);
  const cy1 = Number.isFinite(y1) ? y1 : 0;
  const cx2 = clamp01(Number.isFinite(x2) ? x2 : 1);
  const cy2 = Number.isFinite(y2) ? y2 : 1;

  const ax = 1 - 3 * cx2 + 3 * cx1;
  const bx = 3 * cx2 - 6 * cx1;
  const cx = 3 * cx1;

  const ay = 1 - 3 * cy2 + 3 * cy1;
  const by = 3 * cy2 - 6 * cy1;
  const cy = 3 * cy1;

  const sampleX = (u: number): number => ((ax * u + bx) * u + cx) * u;
  const sampleY = (u: number): number => ((ay * u + by) * u + cy) * u;
  const sampleDx = (u: number): number => (3 * ax * u + 2 * bx) * u + cx;

  const isLinear = cx1 === cy1 && cx2 === cy2;

  return (t: number): number => {
    const x = clamp01(t);
    if (!(x > 0)) return 0;
    if (x >= 1) return 1;
    if (isLinear) return x;

    let lo = 0;
    let hi = 1;
    let u = x;

    for (let i = 0; i < 24; i++) {
      const err = sampleX(u) - x;
      if (Math.abs(err) < 1e-7) break;
      if (err < 0) lo = u;
      else hi = u;

      const dx = sampleDx(u);
      const next = Math.abs(dx) >= 1e-6 ? u - err / dx : NaN;
      if (next > lo && next < hi) {
        u = next;
      } else {
        u = 0.5 * (lo + hi);
      }
      if (hi - lo < 1e-7) break;
    }

    return sampleY(u);
  };
}

/** Emil Kowalski UI ease-out: crisp immediate response with a long, refined settle. */
export const easeOutUi: EasingFn = cubicBezier(0.23, 1, 0.32, 1);

/** Emil Kowalski UI ease-in-out: confident asymmetric state transition. */
export const easeInOutUi: EasingFn = cubicBezier(0.77, 0, 0.175, 1);

/** Apple Vaul/sheet drawer curve: rapid initial lift, cushioned deceleration. */
export const easeDrawer: EasingFn = cubicBezier(0.32, 0.72, 0, 1);

/** Material emphasized decelerate curve: fast entry, smooth long tail. */
export const easeMaterial: EasingFn = cubicBezier(0.2, 0, 0, 1);
