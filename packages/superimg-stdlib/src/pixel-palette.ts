import { paletteBytes } from "./pixel-drawing.js";

export interface PaletteKeyframe<K extends string = string> {
  /** Same units as the first argument of track(). Must increase strictly. */
  at: number;
  value: K;
  /** Interpolation into this keyframe. Defaults to linear RGBA8. */
  ease?: "linear" | "smooth" | "step";
}

export interface PixelPalette<K extends string = string, C extends string = string> {
  readonly names: Readonly<Record<C, number>>;
  color(name: C): number;
  at(name: K): Uint8Array;
  mix(from: K, to: K, progress: number): Uint8Array;
  track(time: number, keys: readonly PaletteKeyframe<K>[]): Uint8Array;
}

/** Bind a set of palettes to the same index grid. Inputs and returned samples are owned copies. */
export function palette<K extends string, C extends string = string>(
  themes: Readonly<Record<K, Uint8Array | readonly string[]>>,
  names?: Readonly<Record<C, number>>,
): PixelPalette<K, C> {
  const entries = new Map<string, Uint8Array>();
  let size = 0;
  for (const key of Object.keys(themes) as K[]) {
    const colors = themes[key];
    const rgba = colors instanceof Uint8Array ? new Uint8Array(colors) : paletteBytes(colors);
    if (!rgba.length || rgba.length > 1024 || rgba.length % 4 || (size && size !== rgba.length)) {
      throw new RangeError("All palettes need the same 1–256 RGBA8 entries");
    }
    size = rgba.length;
    entries.set(key, rgba);
  }
  if (!size) throw new RangeError("Expected at least one palette");
  const slots = new Map<string, number>();
  for (const key of Object.keys(names ?? {}) as C[]) {
    const index = names![key];
    if (!key.trim() || !Number.isInteger(index) || index < 0 || index >= size / 4) throw new RangeError("Invalid color index for " + key);
    slots.set(key, index);
  }
  function get(name: K) {
    const data = entries.get(name);
    if (!data) throw new RangeError("Unknown palette " + name);
    return data;
  }
  function mix(from: K, to: K, progress: number) {
    if (!Number.isFinite(progress)) throw new RangeError("Expected finite palette progress");
    const a = get(from), b = get(to), t = Math.min(1, Math.max(0, progress));
    return a.map((v, i) => Math.round(v + (b[i]! - v) * t));
  }
  return {
    names: Object.freeze({ ...names }) as Readonly<Record<C, number>>,
    color(name) {
      const value = slots.get(name);
      if (value === undefined) throw new RangeError("Unknown color " + name);
      return value;
    },
    at: name => get(name).slice(),
    mix,
    track(time, keys) {
      if (!Number.isFinite(time) || !keys.length) throw new RangeError("Expected a finite time and nonempty palette track");
      let prior = -Infinity, index = -1;
      for (const [i, key] of keys.entries()) {
        if (!Number.isFinite(key.at) || key.at <= prior) throw new RangeError("Expected increasing palette times");
        get(key.value);
        if (key.at <= time) index = i;
        prior = key.at;
      }
      if (index < 0) return get(keys[0]!.value).slice();
      const a = keys[index]!, b = keys[index + 1];
      if (!b || b.ease === "step") return get(a.value).slice();
      const p = (time - a.at) / (b.at - a.at);
      return mix(a.value, b.value, b.ease === "smooth" ? p * p * (3 - 2 * p) : p);
    },
  };
}
