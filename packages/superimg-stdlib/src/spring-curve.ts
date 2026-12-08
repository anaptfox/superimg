/**
 * Pure analytical spring curve + named craft presets.
 *
 * Kept separate from `spring-physics.ts` (`exact` / `stepped` integrators) so
 * director easing does not eagerly pull physics integrators into the core Player.
 */

export interface SpringPhysicsConfig {
  /** Spring constant — higher = faster oscillation. */
  stiffness?: number;
  /** Friction — lower = more bouncy. */
  damping?: number;
  /** Mass — higher = slower, more momentum. Default: 1 */
  mass?: number;
}

export interface SpringPerceptualConfig {
  /** Perceptual spring duration in seconds. */
  duration: number;
  /** Bounciness in [-1, 1]. 0 = critically damped, >0 = bouncy, <0 = overdamped. Default: 0 */
  bounce?: number;
  /** Mass — higher = slower, more momentum. Default: 1 */
  mass?: number;
}

export type SpringConfig = SpringPhysicsConfig | SpringPerceptualConfig;

export type ResolvedSpringConfig = Required<SpringPhysicsConfig>;

/** Named spring feels — omakase craft presets. */
export type SpringName = "gentle" | "snappy" | "fluid" | "playful" | "wobbly";

export type SpringSpec = SpringName | SpringConfig;

/** Critically damped / near-critical named springs (ζ ≈ 1 unless noted). */
export const SPRINGS: Record<SpringName, ResolvedSpringConfig> = {
  /** Default: premium settle, no visible bounce (ζ ≈ 1). */
  gentle: { stiffness: 170, damping: 26, mass: 1 },
  /** Snappy UI settle, critically damped. */
  snappy: { stiffness: 380, damping: 39, mass: 1 },
  /** Balanced fluid settle — between gentle and snappy. */
  fluid: { stiffness: 210, damping: 29, mass: 1 },
  /** Soft overshoot — entrances only. */
  playful: { stiffness: 170, damping: 12, mass: 1 },
  /** Expressive wobble — rare. */
  wobbly: { stiffness: 180, damping: 8, mass: 1 },
};

const SPRING_NAMES = new Set<string>(Object.keys(SPRINGS));

export function isSpringName(value: string): value is SpringName {
  return SPRING_NAMES.has(value);
}

/**
 * Resolve a spring name or partial config to a full config.
 * Omitted config → `gentle` (critically damped).
 */
export function resolveSpring(
  spec?: SpringSpec,
  fallback: SpringName = "gentle",
): ResolvedSpringConfig {
  if (spec == null) return { ...SPRINGS[fallback] };
  if (typeof spec === "string") {
    if (!isSpringName(spec)) {
      throw new Error(
        `Unknown spring "${spec}". Known: ${Object.keys(SPRINGS).join(", ")}`,
      );
    }
    return { ...SPRINGS[spec] };
  }
  if ("duration" in spec && typeof spec.duration === "number") {
    return springFromDurationBounce(spec);
  }
  const physics = spec as SpringPhysicsConfig;
  const base = SPRINGS[fallback];
  return {
    stiffness: physics.stiffness ?? base.stiffness,
    damping: physics.damping ?? base.damping,
    mass: physics.mass ?? base.mass,
  };
}

/**
 * Convert Apple/Motion perceptual `(duration, bounce)` params into physical `{ stiffness, damping, mass }`.
 *
 * - `bounce` in `[-1, 1]` (default `0`):
 *   - `0` → critically damped (`ζ = 1`)
 *   - `> 0` → `ζ = 1 - min(0.99, bounce)` (underdamped / bouncy)
 *   - `< 0` → `ζ = 1 / max(0.01, 1 + bounce)` (overdamped)
 * - `ω = 2π / max(0.05, duration)`
 */
export function springFromDurationBounce(opts: {
  duration: number;
  bounce?: number;
  mass?: number;
}): Required<{ stiffness: number; damping: number; mass: number }> {
  const mass = opts.mass ?? 1;
  const rawBounce = opts.bounce ?? 0;
  const bounce = Math.max(-1, Math.min(1, Number.isFinite(rawBounce) ? rawBounce : 0));
  const zeta =
    bounce > 0
      ? 1 - Math.min(0.99, bounce)
      : bounce < 0
        ? 1 / Math.max(0.01, 1 + bounce)
        : 1;
  const omega = (2 * Math.PI) / Math.max(0.05, opts.duration);
  const stiffness = mass * omega * omega;
  const damping = 2 * zeta * Math.sqrt(stiffness * mass);
  return { stiffness, damping, mass };
}

/**
 * Map designer-friendly response + damping fraction to an analytic SpringConfig.
 * response ≈ settle feel in seconds; dampingFraction 1 = critical, <1 bouncy.
 */
export function springFromResponse(opts?: {
  response?: number;
  dampingFraction?: number;
  mass?: number;
}): ResolvedSpringConfig {
  const response = opts?.response ?? 0.4;
  const dampingFraction = opts?.dampingFraction ?? 1;
  const mass = opts?.mass ?? 1;
  // Heuristic: stiffness grows as response shrinks (snappier = stiffer).
  const stiffness = Math.max(40, mass * (2 * Math.PI / Math.max(0.08, response)) ** 2 * 0.15);
  const damping = 2 * Math.sqrt(stiffness * mass) * dampingFraction;
  return { stiffness, damping, mass };
}

/** Map 0..1 progress to a spring-driven 0..1 curve (may overshoot if underdamped). */
export function springCurve(progress: number, config?: SpringSpec): number {
  if (progress <= 0) return 0;
  if (progress >= 1) return 1;

  const { stiffness, damping, mass } = resolveSpring(config);

  const omega = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));

  const epsilon = 0.001;
  // Guard overdamped / critical zero-ish zeta
  const decay = Math.max(1e-6, zeta * omega);
  const settleTime = -Math.log(epsilon) / decay;
  const t = progress * settleTime;

  if (zeta < 1) {
    const omegaD = omega * Math.sqrt(1 - zeta * zeta);
    return 1 - Math.exp(-zeta * omega * t) * Math.cos(omegaD * t);
  }
  if (zeta === 1) {
    return 1 - (1 + omega * t) * Math.exp(-omega * t);
  }
  const s1 = -omega * (zeta + Math.sqrt(zeta * zeta - 1));
  const s2 = -omega * (zeta - Math.sqrt(zeta * zeta - 1));
  const c2 = s1 / (s1 - s2);
  const c1 = 1 - c2;
  return 1 - c1 * Math.exp(s1 * t) - c2 * Math.exp(s2 * t);
}
