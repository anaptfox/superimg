import { onN } from "./exposure.js";
import { clamp, lerp } from "./math-basic.js";

export interface NoiseOptions {
  /** Safe integer seed, interpreted modulo 2³². Defaults to zero. */
  seed?: number;
}

export interface FbmOptions extends NoiseOptions {
  /** Number of layers, 1–32. Defaults to 4. */
  octaves?: number;
  /** Amplitude multiplier per octave, in [0, 1]. Defaults to 0.5. */
  gain?: number;
  /** Positive frequency multiplier per octave. Defaults to 2. */
  lacunarity?: number;
}

interface NoiseSampler<Options> {
  (x: number, options?: Options): number;
  (x: number, y: number | undefined, options?: Options): number;
  (x: number, y: number | undefined, z: number | undefined, options?: Options): number;
}

function sampler<Options extends NoiseOptions>(
  sample: (x: number, y: number, z: number, options: Options | undefined) => number,
): NoiseSampler<Options> {
  return (x, y?: number | Options, z?: number | Options, options?: Options) =>
    sample(x, typeof y === "number" ? y : 0, typeof z === "number" ? z : 0,
      typeof y === "object" ? y : typeof z === "object" ? z : options);
}

function hash(value: number): number {
  value = Math.imul(value ^ (value >>> 16), 0x21f0aaad);
  value = Math.imul(value ^ (value >>> 15), 0x735a2d97);
  return (value ^ (value >>> 15)) >>> 0;
}

function lattice(x: number, y: number, z: number, seed: number): number {
  return hash(seed ^ Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77) ^ Math.imul(z, 0xc2b2ae3d))
    / 0x80000000 - 1;
}

function fade(t: number): number {
  return t * t * t * (t * (6 * t - 15) + 10);
}

function sampleNoise(x: number, y: number, z: number, seed: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
    throw new RangeError("noise requires finite coordinates");
  }
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const u = fade(x - ix);
  const v = fade(y - iy);
  const w = fade(z - iz);
  const plane = (layer: number) => lerp(
    lerp(lattice(ix, iy, layer, seed), lattice(ix + 1, iy, layer, seed), u),
    lerp(lattice(ix, iy + 1, layer, seed), lattice(ix + 1, iy + 1, layer, seed), u),
    v,
  );
  return clamp(lerp(plane(iz), plane(iz + 1), w), -1, 1);
}

function checkSeed(seed: number): void {
  if (!Number.isSafeInteger(seed)) throw new RangeError("noise requires a safe integer seed");
}

const fbm = sampler<FbmOptions>((x, y, z, {
  seed = 0, octaves = 4, gain = 0.5, lacunarity = 2,
} = {}) => {
  checkSeed(seed);
  if (!Number.isInteger(octaves) || octaves < 1 || octaves > 32 ||
      !(gain >= 0 && gain <= 1) || !Number.isFinite(lacunarity) || lacunarity <= 0) {
    throw new RangeError("invalid noise.fbm octave count, gain, or lacunarity");
  }
  let sum = 0;
  let weight = 0;
  let amplitude = 1;
  for (let octave = 0; octave < octaves && amplitude > 0; octave++) {
    const frequency = lacunarity ** octave;
    const octaveSeed = seed ^ Math.imul(octave, 0x9e3779b1);
    sum += amplitude * sampleNoise(x * frequency, y * frequency, z * frequency, octaveSeed);
    weight += amplitude;
    amplitude *= gain;
  }
  return clamp(sum / weight, -1, 1);
});

/**
 * Seeded smooth value noise in [-1, 1]. Omitted axes are zero.
 * @example noise(0.25, 0.75, { seed: 7 })
 */
export const noise = Object.assign(
  sampler<NoiseOptions>((x, y, z, { seed = 0 } = {}) => {
    checkSeed(seed);
    return sampleNoise(x, y, z, seed);
  }),
  {
    /**
     * Sample normalized fractal Brownian motion in [-1, 1].
     * @example noise.fbm(0.25, 0.75, { seed: 7, octaves: 3 })
     */
    fbm,
  },
);

export interface BoilOptions extends NoiseOptions {
  /** Positive frame count per hold. */
  every: number;
  /** Maximum absolute displacement on either axis, in coordinate units. */
  size: number;
}

/**
 * Create a smooth spatial displacement field that changes on a frame cadence.
 * @example boil({ every: 2, size: 1.5, seed: 7 })(3, 20, 40) // [dx, dy] for the hold at frame 2
 */
export function boil({ every, size, seed = 0 }: BoilOptions) {
  onN(0, every);
  checkSeed(seed);
  if (!Number.isFinite(size) || size < 0) {
    throw new RangeError("boil requires a nonnegative finite size");
  }
  return (frame: number, x: number, y: number): [dx: number, dy: number] => {
    const hold = onN(frame, every) / every;
    const holdSeed = seed ^ Math.imul(hold, 0x9e3779b1);
    // One noise lattice cell spans 32 coordinate units.
    return [
      size * sampleNoise(x / 32, y / 32, 0, holdSeed ^ 0x517cc1b7),
      size * sampleNoise(x / 32, y / 32, 0, holdSeed ^ 0x68bc21eb),
    ];
  };
}
