/**
 * Spring physics interpolation for SuperImg animations.
 *
 * Single entry point: `spring(from, to, progress, config?)` returns an
 * interpolated value driven by an analytical damped harmonic oscillator.
 *
 * Named presets encode craft defaults (critically damped by default).
 *
 * @example
 * ```ts
 * const x = std.spring(0, 500, p, "gentle");
 * d.motion({ scale: 0.92, easing: "playful" });
 * ```
 */

import { lerp } from "./math-basic.js";
import { dampingRatio, exact, overshoot, springAt, springVelocityAt, stepped } from "./spring-physics.js";
import {
  SPRINGS,
  isSpringName,
  resolveSpring,
  springCurve,
  springFromDurationBounce,
  springFromResponse,
  type ResolvedSpringConfig,
  type SpringConfig,
  type SpringName,
  type SpringPerceptualConfig,
  type SpringPhysicsConfig,
  type SpringSpec,
} from "./spring-curve.js";

export type { SpringPhysics, SpringInitialConditions, SpringStepOptions } from "./spring-physics.js";
export {
  SPRINGS,
  isSpringName,
  resolveSpring,
  springAt,
  springCurve,
  springFromDurationBounce,
  springFromResponse,
  springVelocityAt,
  type ResolvedSpringConfig,
  type SpringConfig,
  type SpringName,
  type SpringPerceptualConfig,
  type SpringPhysicsConfig,
  type SpringSpec,
};

function interpolateSpring(
  from: number,
  to: number,
  progress: number,
  config?: SpringSpec,
): number {
  return lerp(from, to, springCurve(progress, config));
}

/**
 * Apple fluid-interface rubberbanding resistance past a scroll/drag boundary.
 * Asymptotically approaches `±dimension` while remaining smooth around 0.
 */
export function rubberband(
  overshoot: number,
  dimension: number,
  constant = 0.55,
): number {
  if (!Number.isFinite(overshoot) || !Number.isFinite(dimension) || dimension <= 0) {
    return 0;
  }
  const c = Number.isFinite(constant) ? Math.max(0, constant) : 0.55;
  return (overshoot * dimension * c) / (dimension + c * Math.abs(overshoot));
}

/**
 * Project final resting offset from an initial velocity (units/sec) under exponential deceleration.
 * Matches UIScrollView deceleration rate (`0.998` normal, `0.99` fast).
 */
export function projectMomentum(
  initialVelocity: number,
  decelerationRate = 0.998,
): number {
  if (!Number.isFinite(initialVelocity)) return 0;
  if (!Number.isFinite(decelerationRate) || decelerationRate < 0 || decelerationRate >= 1) {
    throw new RangeError("projectMomentum requires decelerationRate in [0, 1)");
  }
  return ((initialVelocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/**
 * Interpolate between two values using spring physics.
 *
 * @example
 * ```ts
 * const scale = std.spring(0.8, 1, p, "gentle");
 * const x = std.spring(0, 100, p, { stiffness: 200, damping: 20 });
 * ```
 */
export const spring = Object.assign(interpolateSpring, {
  exact,
  stepped,
  dampingRatio,
  overshoot,
  at: springAt,
  velocityAt: springVelocityAt,
  fromDurationBounce: springFromDurationBounce,
});
