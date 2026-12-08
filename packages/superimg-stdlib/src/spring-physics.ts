import { resolveSpring, type SpringSpec } from "./spring-curve.js";

export interface SpringPhysics {
  /** Stiffness (positive). */
  k: number;
  /** Damping coefficient (nonnegative). */
  c: number;
  /** Mass (positive). Defaults to 1. */
  m?: number;
}

export interface SpringInitialConditions extends SpringPhysics {
  from: number;
  to: number;
  /** Initial velocity in value units per second. Defaults to zero. */
  v0?: number;
}

export interface SpringStepOptions {
  /** Seconds per integration step. */
  dt: number;
  method: "semi-implicit-euler";
}

function coefficients({ k, c, m = 1 }: SpringPhysics) {
  const stiffness = k / m;
  const damping = c / m;
  if (k <= 0 || c < 0 || m <= 0 || !Number.isFinite(m) ||
      !Number.isFinite(stiffness) || stiffness <= 0 || !Number.isFinite(damping)) {
    throw new RangeError("spring requires finite positive stiffness and mass, and finite nonnegative damping");
  }
  return { stiffness, damping };
}

function initialState(config: SpringInitialConditions) {
  const { from, to, v0 = 0 } = config;
  const displacement = from - to;
  if (!Number.isFinite(displacement) || !Number.isFinite(v0)) {
    throw new RangeError("spring requires a finite initial displacement and velocity");
  }
  return { ...coefficients(config), from, to, displacement, v0 };
}

/**
 * Physical damping ratio ζ = c / (2√(km)).
 * @example spring.dampingRatio({ k: 100, c: 10, m: 1 }) // 0.5
 */
export function dampingRatio(config: SpringPhysics): number {
  const { stiffness, damping } = coefficients(config);
  return (damping / 2) / Math.sqrt(stiffness);
}

/**
 * First-peak overshoot as a fraction of the travel for an exact spring released from rest.
 * @example spring.overshoot(0.5) // about 0.163
 */
export function overshoot(zeta: number): number {
  if (!Number.isFinite(zeta) || zeta < 0) {
    throw new RangeError("spring.overshoot requires a finite nonnegative damping ratio");
  }
  return zeta >= 1 ? 0 : Math.exp(-Math.PI * zeta / Math.sqrt(1 - zeta * zeta));
}

/**
 * Solve m*x'' + c*x' + k*(x - to) = 0 at elapsed seconds using the initial position and velocity.
 * @example spring.exact({ k: 100, c: 10, m: 1, from: 0, to: 1 })(0.25)
 */
export function exact(config: SpringInitialConditions): (seconds: number) => number {
  const { stiffness, damping, from, to, displacement, v0 } = initialState(config);
  const decay = damping / 2;
  const omega = Math.sqrt(stiffness);
  const velocityTerm = v0 + decay * displacement;
  let sample: (t: number) => number;
  if (decay < omega) {
    const frequency = Math.sqrt(omega - decay) * Math.sqrt(omega + decay);
    sample = (t) => Math.exp(-decay * t) * (
      displacement * Math.cos(frequency * t) + velocityTerm * (Math.sin(frequency * t) / frequency)
    );
  } else if (decay === omega) {
    sample = (t) => {
      const envelope = Math.exp(-decay * t);
      return displacement * envelope + velocityTerm * (t * envelope);
    };
  } else {
    const root = Math.sqrt(decay - omega) * Math.sqrt(decay + omega);
    const slow = -(stiffness / (decay + root));
    sample = (t) => {
      const decayGap = 2 * root;
      const envelope = Math.exp(slow * t);
      // expm1 keeps the difference of modes accurate near critical damping.
      return envelope * (displacement + (v0 - slow * displacement) * (-Math.expm1(-decayGap * t) / decayGap));
    };
  }
  return (seconds) => {
    if (!Number.isFinite(seconds) || seconds < 0) {
      throw new RangeError("spring.exact requires finite nonnegative seconds");
    }
    return seconds === 0 ? from : to + sample(seconds);
  };
}

/**
 * Sample semi-implicit Euler at a zero-based frame. Each step updates velocity before position.
 * Cost is linear in frame. Use a small enough dt for stability.
 * @example spring.stepped({ k: 100, c: 10, from: 0, to: 1 }, { dt: 1 / 24, method: "semi-implicit-euler" })(6)
 */
export function stepped(
  config: SpringInitialConditions,
  { dt, method }: SpringStepOptions,
): (frame: number) => number {
  const { stiffness, damping, from, to, v0 } = initialState(config);
  if (!Number.isFinite(dt) || dt <= 0 || method !== "semi-implicit-euler") {
    throw new RangeError("spring.stepped requires positive finite dt and semi-implicit-euler");
  }
  return (frame) => {
    if (!Number.isSafeInteger(frame) || frame < 0) {
      throw new RangeError("spring.stepped requires a nonnegative integer frame");
    }
    let position = from;
    let velocity = v0;
    for (let step = 0; step < frame; step++) {
      velocity += (stiffness * (to - position) - damping * velocity) * dt;
      position += velocity * dt;
    }
    return position;
  };
}

const CRIT_TOL = 1e-9;

/**
 * Evaluate an analytical damped harmonic oscillator (`0 → 1`) at wall-clock `seconds`,
 * without stretching settle time to a normalized phase fraction.
 */
export function springAt(
  seconds: number,
  config?: SpringSpec,
  initialVelocity = 0,
): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;

  const { stiffness, damping, mass } = resolveSpring(config);
  const safeMass = Math.max(1e-6, mass);
  const omega = Math.sqrt(Math.max(0, stiffness) / safeMass);
  if (omega === 0) return initialVelocity * seconds;

  const decay = Math.max(0, damping) / (2 * safeMass);
  const v0 = Number.isFinite(initialVelocity) ? initialVelocity : 0;

  if (decay < omega * (1 - CRIT_TOL)) {
    const omegaD = Math.sqrt((omega - decay) * (omega + decay));
    const b = (v0 - decay) / omegaD;
    return 1 + Math.exp(-decay * seconds) * (-Math.cos(omegaD * seconds) + b * Math.sin(omegaD * seconds));
  }
  if (decay <= omega * (1 + CRIT_TOL)) {
    return 1 + Math.exp(-omega * seconds) * (-1 + (v0 - omega) * seconds);
  }
  const gamma = Math.sqrt((decay - omega) * (decay + omega));
  const slow = -(omega * omega) / (decay + gamma);
  const gap = 2 * gamma;
  return 1 + Math.exp(slow * seconds) * (-1 + (v0 + slow) * (-Math.expm1(-gap * seconds) / gap));
}

/**
 * Analytical velocity (`dx/dt` in units per second) of `springAt(seconds, config, initialVelocity)`.
 */
export function springVelocityAt(
  seconds: number,
  config?: SpringSpec,
  initialVelocity = 0,
): number {
  const v0 = Number.isFinite(initialVelocity) ? initialVelocity : 0;
  if (!Number.isFinite(seconds) || seconds < 0) return 0;
  if (seconds === 0) return v0;

  const { stiffness, damping, mass } = resolveSpring(config);
  const safeMass = Math.max(1e-6, mass);
  const omega = Math.sqrt(Math.max(0, stiffness) / safeMass);
  if (omega === 0) return v0;

  const decay = Math.max(0, damping) / (2 * safeMass);

  if (decay < omega * (1 - CRIT_TOL)) {
    const omegaD = Math.sqrt((omega - decay) * (omega + decay));
    const sinCoeff = (omega * omega - decay * v0) / omegaD;
    return Math.exp(-decay * seconds) * (v0 * Math.cos(omegaD * seconds) + sinCoeff * Math.sin(omegaD * seconds));
  }
  if (decay <= omega * (1 + CRIT_TOL)) {
    return Math.exp(-omega * seconds) * (v0 + omega * (omega - v0) * seconds);
  }
  const gamma = Math.sqrt((decay - omega) * (decay + omega));
  const slow = -(omega * omega) / (decay + gamma);
  const fast = -decay - gamma;
  const gap = 2 * gamma;
  return Math.exp(slow * seconds) * (v0 + (omega * omega + fast * v0) * (-Math.expm1(-gap * seconds) / gap));
}
