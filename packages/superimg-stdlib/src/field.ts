/**
 * Pure, deterministic 2D+time scalar fields and combinators.
 *
 * Fields evaluate `(x, y, t) => number` with zero DOM/Node dependencies and can be
 * composed, domain-warped, quantized, and sampled directly into indexed pixel buffers.
 */

import { noise as sampleNoise, type FbmOptions } from "./noise.js";

export type FieldFn = (x: number, y: number, t: number) => number;
export type FieldInput = FieldFn | FieldLayer;

export type FieldCombineMode = "add" | "multiply" | "min" | "max" | "average";

export interface GradientFieldOptions {
  readonly x0?: number;
  readonly y0?: number;
  readonly x1?: number;
  readonly y1?: number;
  readonly clamp?: boolean;
}

export interface RadialFieldOptions {
  readonly cx?: number;
  readonly cy?: number;
  readonly radius?: number;
  readonly invert?: boolean;
  readonly clamp?: boolean;
}

export interface WaveFieldOptions {
  /** Spatial frequency along X in radians per unit. Defaults to 1. */
  readonly fx?: number;
  /** Spatial frequency along Y in radians per unit. Defaults to 0. */
  readonly fy?: number;
  /** Temporal angular velocity in radians per second. Defaults to 1. */
  readonly speed?: number;
  /** Phase offset in radians. Defaults to 0. */
  readonly phase?: number;
  /** Output amplitude multiplier. Defaults to 1. */
  readonly amplitude?: number;
  /** Output DC offset added after amplitude scaling. Defaults to 0. */
  readonly offset?: number;
  /** When true, maps `sin` from `[-1, 1]` to `[0, 1]` before applying amplitude/offset. */
  readonly normalize?: boolean;
}

export interface HashFieldOptions {
  /** Safe integer seed. Defaults to 0. */
  readonly seed?: number;
  /** When true, includes `Math.floor(t)` in the cell hash. Defaults to false. */
  readonly animated?: boolean;
}

export interface NoiseFieldOptions {
  /** Spatial coordinate frequency multiplier. Defaults to 1. */
  readonly scale?: number;
  /** Temporal speed along the Z axis (`z = t * speed`). Defaults to 0. */
  readonly speed?: number;
  /** Safe integer seed. Defaults to 0. */
  readonly seed?: number;
  /** When true, remaps `[-1, 1]` to `[0, 1]`. Defaults to false. */
  readonly normalize?: boolean;
}

export interface FbmFieldOptions extends NoiseFieldOptions {
  /** Number of fractal octaves, 1–32. Defaults to 4. */
  readonly octaves?: number;
  /** Amplitude multiplier per octave, in [0, 1]. Defaults to 0.5. */
  readonly gain?: number;
  /** Positive frequency multiplier per octave. Defaults to 2. */
  readonly lacunarity?: number;
}

export interface FieldLayer {
  /** Evaluate the field at `(x, y, t)`. */
  readonly at: FieldFn;
  /** Pointwise sum with another field or function. */
  plus(other: FieldInput): FieldLayer;
  /** Pointwise product with another field or function. */
  times(other: FieldInput): FieldLayer;
  /** Multiply output values by a constant factor. */
  scale(factor: number): FieldLayer;
  /** Add a constant offset to output values. */
  offset(amount: number): FieldLayer;
  /** Clamp output values to `[min, max]` (defaults to `[0, 1]`). */
  clamp(min?: number, max?: number): FieldLayer;
  /** Domain-warp `(x, y)` by displacement fields `(dx, dy)`. */
  warp(dx: FieldInput, dy: FieldInput): FieldLayer;
  /** Quantize `[0, 1]` values into `stops` evenly-spaced discrete levels. */
  quantize(stops: number): FieldLayer;
  /**
   * Sample the field over `[0, width) x [0, height)` at time `t`, mapping `[0, 1]`
   * values into `paletteIndices` and writing into `target`.
   */
  sampleInto(
    target: Uint8Array,
    width: number,
    height: number,
    t: number,
    paletteIndices: readonly number[],
    mask?: (x: number, y: number) => boolean,
  ): Uint8Array;
}

function toFn(input: FieldInput): FieldFn {
  return typeof input === "function" ? input : input.at;
}

function assertFinite(value: number, name: string): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`field ${name} must be a finite number`);
  }
}

/**
 * Deterministic 32-bit integer hash mapped to `[0, 1)`.
 */
export function hashInt(i: number): number {
  let n = Math.imul((i | 0) ^ 17831, 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function createFieldLayer(fn: FieldFn): FieldLayer {
  return {
    at: fn,
    plus(other: FieldInput): FieldLayer {
      const g = toFn(other);
      return createFieldLayer((x, y, t) => fn(x, y, t) + g(x, y, t));
    },
    times(other: FieldInput): FieldLayer {
      const g = toFn(other);
      return createFieldLayer((x, y, t) => fn(x, y, t) * g(x, y, t));
    },
    scale(factor: number): FieldLayer {
      assertFinite(factor, "scale factor");
      return createFieldLayer((x, y, t) => fn(x, y, t) * factor);
    },
    offset(amount: number): FieldLayer {
      assertFinite(amount, "offset amount");
      return createFieldLayer((x, y, t) => fn(x, y, t) + amount);
    },
    clamp(min = 0, max = 1): FieldLayer {
      assertFinite(min, "clamp min");
      assertFinite(max, "clamp max");
      if (min > max) {
        throw new RangeError("field clamp requires min <= max");
      }
      return createFieldLayer((x, y, t) => {
        const v = fn(x, y, t);
        return v < min ? min : v > max ? max : v;
      });
    },
    warp(dx: FieldInput, dy: FieldInput): FieldLayer {
      const gx = toFn(dx);
      const gy = toFn(dy);
      return createFieldLayer((x, y, t) =>
        fn(x + gx(x, y, t), y + gy(x, y, t), t),
      );
    },
    quantize(stops: number): FieldLayer {
      if (!Number.isSafeInteger(stops) || stops < 1) {
        throw new RangeError("field quantize requires a positive safe integer stops");
      }
      if (stops === 1) {
        return createFieldLayer(() => 0);
      }
      const denom = stops - 1;
      return createFieldLayer((x, y, t) => {
        const raw = fn(x, y, t);
        const v = raw <= 0 || Number.isNaN(raw) ? 0 : raw >= 1 ? 1 : raw;
        const idx = Math.min(denom, Math.floor(v * stops));
        return idx / denom;
      });
    },
    sampleInto(
      target: Uint8Array,
      width: number,
      height: number,
      t: number,
      paletteIndices: readonly number[],
      mask?: (x: number, y: number) => boolean,
    ): Uint8Array {
      if (!Number.isSafeInteger(width) || width < 0) {
        throw new RangeError("field sampleInto requires a nonnegative integer width");
      }
      if (!Number.isSafeInteger(height) || height < 0) {
        throw new RangeError("field sampleInto requires a nonnegative integer height");
      }
      if (target.length < width * height) {
        throw new RangeError(
          `field sampleInto target buffer length (${target.length}) is smaller than ${width * height}`,
        );
      }
      const paletteLen = paletteIndices.length;
      if (paletteLen === 0) {
        throw new RangeError("field sampleInto requires at least one palette index");
      }

      const maxIdx = paletteLen - 1;
      for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++) {
          if (mask && !mask(x, y)) continue;
          const raw = fn(x, y, t);
          const v = raw <= 0 || Number.isNaN(raw) ? 0 : raw >= 1 ? 1 : raw;
          const idx = Math.min(maxIdx, Math.floor(v * paletteLen));
          target[row + x] = paletteIndices[idx]!;
        }
      }
      return target;
    },
  };
}

function constant(value: number): FieldLayer {
  assertFinite(value, "constant value");
  return createFieldLayer(() => value);
}

function combine(
  layers: readonly FieldInput[],
  mode: FieldCombineMode = "add",
): FieldLayer {
  const fns = layers.map(toFn);
  if (fns.length === 0) {
    return constant(mode === "multiply" ? 1 : 0);
  }
  switch (mode) {
    case "add":
      return createFieldLayer((x, y, t) => {
        let sum = 0;
        for (let i = 0; i < fns.length; i++) sum += fns[i]!(x, y, t);
        return sum;
      });
    case "multiply":
      return createFieldLayer((x, y, t) => {
        let prod = 1;
        for (let i = 0; i < fns.length; i++) prod *= fns[i]!(x, y, t);
        return prod;
      });
    case "average":
      return createFieldLayer((x, y, t) => {
        let sum = 0;
        for (let i = 0; i < fns.length; i++) sum += fns[i]!(x, y, t);
        return sum / fns.length;
      });
    case "min":
      return createFieldLayer((x, y, t) => {
        let m = fns[0]!(x, y, t);
        for (let i = 1; i < fns.length; i++) {
          const v = fns[i]!(x, y, t);
          if (v < m) m = v;
        }
        return m;
      });
    case "max":
      return createFieldLayer((x, y, t) => {
        let m = fns[0]!(x, y, t);
        for (let i = 1; i < fns.length; i++) {
          const v = fns[i]!(x, y, t);
          if (v > m) m = v;
        }
        return m;
      });
  }
}

function gradient(options: GradientFieldOptions = {}): FieldLayer {
  const { x0 = 0, y0 = 0, x1 = 1, y1 = 0, clamp = true } = options;
  assertFinite(x0, "gradient x0");
  assertFinite(y0, "gradient y0");
  assertFinite(x1, "gradient x1");
  assertFinite(y1, "gradient y1");
  const dx = x1 - x0;
  const dy = y1 - y0;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    return constant(0);
  }
  return createFieldLayer((x, y) => {
    const p = ((x - x0) * dx + (y - y0) * dy) / lenSq;
    if (!clamp) return p;
    return p < 0 ? 0 : p > 1 ? 1 : p;
  });
}

function radial(options: RadialFieldOptions = {}): FieldLayer {
  const { cx = 0, cy = 0, radius = 1, invert = false, clamp = true } = options;
  assertFinite(cx, "radial cx");
  assertFinite(cy, "radial cy");
  if (!Number.isFinite(radius) || radius <= 0) {
    throw new RangeError("field radial radius must be a positive finite number");
  }
  const invR = 1 / radius;
  return createFieldLayer((x, y) => {
    const d = Math.hypot(x - cx, y - cy) * invR;
    const raw = invert ? 1 - d : d;
    if (!clamp) return raw;
    return raw < 0 ? 0 : raw > 1 ? 1 : raw;
  });
}

function wave(options: WaveFieldOptions = {}): FieldLayer {
  const {
    fx = 1,
    fy = 0,
    speed = 1,
    phase = 0,
    amplitude = 1,
    offset = 0,
    normalize = false,
  } = options;
  assertFinite(fx, "wave fx");
  assertFinite(fy, "wave fy");
  assertFinite(speed, "wave speed");
  assertFinite(phase, "wave phase");
  assertFinite(amplitude, "wave amplitude");
  assertFinite(offset, "wave offset");
  if (normalize) {
    return createFieldLayer(
      (x, y, t) =>
        (0.5 + 0.5 * Math.sin(x * fx + y * fy + t * speed + phase)) *
          amplitude +
        offset,
    );
  }
  return createFieldLayer(
    (x, y, t) =>
      Math.sin(x * fx + y * fy + t * speed + phase) * amplitude + offset,
  );
}

function hashField(options: HashFieldOptions = {}): FieldLayer {
  const { seed = 0, animated = false } = options;
  if (!Number.isSafeInteger(seed)) {
    throw new RangeError("field hash seed must be a safe integer");
  }
  return createFieldLayer((x, y, t) => {
    const ix = Math.floor(x) | 0;
    const iy = Math.floor(y) | 0;
    const it = animated ? Math.floor(t) | 0 : 0;
    const h =
      (seed | 0) ^
      Math.imul(ix, 0x9e3779b1) ^
      Math.imul(iy, 0x85ebca77) ^
      Math.imul(it, 0xc2b2ae3d);
    return hashInt(h);
  });
}

function noiseField(options: NoiseFieldOptions = {}): FieldLayer {
  const { scale = 1, speed = 0, seed = 0, normalize = false } = options;
  assertFinite(scale, "noise scale");
  assertFinite(speed, "noise speed");
  if (!Number.isSafeInteger(seed)) {
    throw new RangeError("field noise seed must be a safe integer");
  }
  const opts = { seed };
  // Validate eagerly
  sampleNoise(0, 0, 0, opts);
  return createFieldLayer((x, y, t) => {
    const v = sampleNoise(x * scale, y * scale, t * speed, opts);
    return normalize ? 0.5 + 0.5 * v : v;
  });
}

function fbmField(options: FbmFieldOptions = {}): FieldLayer {
  const {
    scale = 1,
    speed = 0,
    seed = 0,
    octaves = 4,
    gain = 0.5,
    lacunarity = 2,
    normalize = false,
  } = options;
  assertFinite(scale, "fbm scale");
  assertFinite(speed, "fbm speed");
  const opts: FbmOptions = { seed, octaves, gain, lacunarity };
  // Validate eagerly
  sampleNoise.fbm(0, 0, 0, opts);
  return createFieldLayer((x, y, t) => {
    const v = sampleNoise.fbm(x * scale, y * scale, t * speed, opts);
    return normalize ? 0.5 + 0.5 * v : v;
  });
}

/**
 * Wrap a `(x, y, t) => number` function as a composable `FieldLayer`.
 */
export const field = Object.assign(createFieldLayer, {
  constant,
  combine,
  gradient,
  radial,
  wave,
  hash: hashField,
  noise: noiseField,
  fbm: fbmField,
});
