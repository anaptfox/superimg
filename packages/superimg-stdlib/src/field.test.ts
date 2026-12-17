import { describe, expect, it } from "vitest";
import { field, hashInt } from "./field.js";
import { noise } from "./noise.js";

describe("field combinators", () => {
  it("composes plus, times, scale, offset, clamp, and warp", () => {
    const base = field((x, y, t) => x + y + t);
    const added = base.plus(field.constant(10)).plus((x) => x * 2);
    expect(added.at(3, 4, 1)).toBe(3 + 4 + 1 + 10 + 6);

    const scaled = base.times(field.constant(2)).scale(0.5).offset(-1);
    expect(scaled.at(2, 3, 4)).toBe(2 + 3 + 4 - 1);

    const clamped = base.clamp(0, 5);
    expect(clamped.at(-10, 0, 0)).toBe(0);
    expect(clamped.at(2, 1, 0)).toBe(3);
    expect(clamped.at(10, 10, 0)).toBe(5);

    const defaultClamped = field((x) => x).clamp();
    expect(defaultClamped.at(-0.5, 0, 0)).toBe(0);
    expect(defaultClamped.at(0.5, 0, 0)).toBe(0.5);
    expect(defaultClamped.at(1.5, 0, 0)).toBe(1);

    const warped = field((x, y) => x * 10 + y).warp(
      field.constant(2),
      (_x, _y, t) => t,
    );
    expect(warped.at(1, 3, 5)).toBe((1 + 2) * 10 + (3 + 5));
  });

  it("quantizes values into evenly spaced stops", () => {
    const ramp = field((x) => x);

    const q1 = ramp.quantize(1);
    expect(q1.at(0, 0, 0)).toBe(0);
    expect(q1.at(0.9, 0, 0)).toBe(0);

    const q2 = ramp.quantize(2);
    expect(q2.at(-1, 0, 0)).toBe(0);
    expect(q2.at(0.49, 0, 0)).toBe(0);
    expect(q2.at(0.5, 0, 0)).toBe(1);
    expect(q2.at(2, 0, 0)).toBe(1);

    const q4 = ramp.quantize(4);
    expect(q4.at(0, 0, 0)).toBe(0);
    expect(q4.at(0.24, 0, 0)).toBe(0);
    expect(q4.at(0.25, 0, 0)).toBeCloseTo(1 / 3, 12);
    expect(q4.at(0.5, 0, 0)).toBeCloseTo(2 / 3, 12);
    expect(q4.at(0.75, 0, 0)).toBe(1);
    expect(q4.at(1, 0, 0)).toBe(1);
  });

  it("samples into a Uint8Array with palette mapping and optional mask", () => {
    const grad = field.gradient({ x0: 0, y0: 0, x1: 3, y1: 0 });
    const target = new Uint8Array(4 * 2).fill(99);
    const palette = [10, 20, 30, 40];

    const returned = grad.sampleInto(
      target,
      4,
      2,
      0,
      palette,
      (x, y) => y === 0 || x >= 2,
    );

    expect(returned).toBe(target);
    // Row 0: x = 0, 1, 2, 3 -> values 0, 1/3, 2/3, 1 -> palette 10, 20, 30, 40
    expect(Array.from(target.slice(0, 4))).toEqual([10, 20, 30, 40]);
    // Row 1: x = 0, 1 masked out (kept at 99); x = 2, 3 written (30, 40)
    expect(Array.from(target.slice(4, 8))).toEqual([99, 99, 30, 40]);
  });

  it("handles NaN and out-of-range field values safely in sampleInto", () => {
    const weird = field((x) => (x === 0 ? -5 : x === 1 ? Number.NaN : 5));
    const buf = new Uint8Array(3);
    weird.sampleInto(buf, 3, 1, 0, [7, 8, 9]);
    expect(Array.from(buf)).toEqual([7, 7, 9]);
  });
});

describe("field helpers", () => {
  it("supports constant and combine modes", () => {
    const a = field.constant(2);
    const b = field.constant(6);
    const c = field((x) => x);

    expect(field.combine([a, b, c], "add").at(4, 0, 0)).toBe(12);
    expect(field.combine([a, b, c], "multiply").at(4, 0, 0)).toBe(48);
    expect(field.combine([a, b, c], "average").at(4, 0, 0)).toBe(4);
    expect(field.combine([a, b, c], "min").at(4, 0, 0)).toBe(2);
    expect(field.combine([a, b, c], "max").at(4, 0, 0)).toBe(6);

    expect(field.combine([], "add").at(0, 0, 0)).toBe(0);
    expect(field.combine([], "multiply").at(0, 0, 0)).toBe(1);
    expect(field.combine([], "average").at(0, 0, 0)).toBe(0);
  });

  it("evaluates gradient and radial fields", () => {
    const g = field.gradient({ x0: 0, y0: 0, x1: 10, y1: 10 });
    expect(g.at(0, 0, 0)).toBe(0);
    expect(g.at(5, 5, 0)).toBeCloseTo(0.5, 12);
    expect(g.at(10, 10, 0)).toBe(1);
    expect(g.at(20, 20, 0)).toBe(1);

    const gUnclamped = field.gradient({ x0: 0, y0: 0, x1: 10, y1: 0, clamp: false });
    expect(gUnclamped.at(20, 0, 0)).toBe(2);
    expect(gUnclamped.at(-5, 0, 0)).toBe(-0.5);

    const r = field.radial({ cx: 5, cy: 5, radius: 10 });
    expect(r.at(5, 5, 0)).toBe(0);
    expect(r.at(15, 5, 0)).toBe(1);
    expect(r.at(25, 5, 0)).toBe(1);

    const rInv = field.radial({ cx: 5, cy: 5, radius: 10, invert: true });
    expect(rInv.at(5, 5, 0)).toBe(1);
    expect(rInv.at(10, 5, 0)).toBeCloseTo(0.5, 12);
    expect(rInv.at(15, 5, 0)).toBe(0);
  });

  it("evaluates wave fields", () => {
    const w = field.wave({
      fx: Math.PI / 2,
      fy: 0,
      speed: 0,
      phase: 0,
      amplitude: 2,
      offset: 1,
    });
    expect(w.at(0, 0, 0)).toBeCloseTo(1, 12);
    expect(w.at(1, 0, 0)).toBeCloseTo(3, 12);

    const wn = field.wave({ fx: Math.PI / 2, speed: 0, normalize: true });
    expect(wn.at(0, 0, 0)).toBeCloseTo(0.5, 12);
    expect(wn.at(1, 0, 0)).toBeCloseTo(1, 12);
    expect(wn.at(3, 0, 0)).toBeCloseTo(0, 12);
  });

  it("evaluates deterministic hash, noise, and fbm fields", () => {
    expect(hashInt(42)).toBe(hashInt(42));
    expect(hashInt(42)).not.toBe(hashInt(43));
    for (let i = -50; i < 50; i++) {
      const v = hashInt(i);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }

    const hStatic = field.hash({ seed: 7 });
    expect(hStatic.at(3.2, 4.9, 0)).toBe(hStatic.at(3.8, 4.1, 10));
    expect(hStatic.at(3, 4, 0)).not.toBe(hStatic.at(4, 4, 0));
    expect(hStatic.at(3, 4, 0)).not.toBe(field.hash({ seed: 8 }).at(3, 4, 0));

    const hAnim = field.hash({ seed: 7, animated: true });
    expect(hAnim.at(3, 4, 0)).not.toBe(hAnim.at(3, 4, 1));

    const n = field.noise({ scale: 0.5, speed: 0.25, seed: 11 });
    expect(n.at(2, 4, 8)).toBe(noise(1, 2, 2, { seed: 11 }));

    const nNorm = field.noise({ scale: 0.5, seed: 11, normalize: true });
    expect(nNorm.at(2, 4, 0)).toBe(0.5 + 0.5 * noise(1, 2, 0, { seed: 11 }));

    const f = field.fbm({
      scale: 0.25,
      speed: 0.5,
      seed: 13,
      octaves: 3,
      gain: 0.5,
      lacunarity: 2,
    });
    expect(f.at(4, 8, 2)).toBe(
      noise.fbm(1, 2, 1, { seed: 13, octaves: 3, gain: 0.5, lacunarity: 2 }),
    );
  });

  it("validates invalid arguments", () => {
    const unit = field.constant(0.5);
    expect(() => unit.scale(Number.NaN)).toThrow(RangeError);
    expect(() => unit.offset(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => unit.clamp(2, 1)).toThrow(RangeError);
    expect(() => unit.quantize(0)).toThrow(RangeError);
    expect(() => unit.quantize(1.5)).toThrow(RangeError);
    expect(() => unit.sampleInto(new Uint8Array(2), 2, 2, 0, [1])).toThrow(RangeError);
    expect(() => unit.sampleInto(new Uint8Array(4), 2, 2, 0, [])).toThrow(RangeError);
    expect(() => field.radial({ radius: 0 })).toThrow(RangeError);
    expect(() => field.hash({ seed: 1.5 })).toThrow(RangeError);
    expect(() => field.noise({ seed: 1.5 })).toThrow(RangeError);
    expect(() => field.fbm({ octaves: 0 })).toThrow(RangeError);
  });
});
