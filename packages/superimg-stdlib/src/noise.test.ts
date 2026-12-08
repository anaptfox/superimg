import { describe, expect, it } from "vitest";
import { boil, noise } from "./noise.js";

describe("noise", () => {
  it("samples all axes and keeps its seed local to the call", () => {
    const seed = 7;
    const value = noise(0.25, 0.75, -0.5, { seed });
    expect(noise(0.25, 0.75, -0.5, { seed: 8 })).not.toBe(value);
    expect(noise(0.25, 0.75, 0, { seed })).not.toBe(value);
    expect(noise(0.25, 0, -0.5, { seed })).not.toBe(value);
    expect(noise(0.25, 0.75, -0.5, { seed })).toBe(value);
    expect(noise(0.25, { seed })).toBe(noise(0.25, 0, 0, { seed }));
    expect(noise(0.25, 0.75, { seed })).toBe(noise(0.25, 0.75, 0, { seed }));
  });

  it("is smooth across lattice boundaries", () => {
    const at = noise(-2, 0.25, 0.75);
    expect(noise(-2 - 0.001, 0.25, 0.75)).toBeCloseTo(at, 7);
    expect(noise(-2 + 0.001, 0.25, 0.75)).toBeCloseTo(at, 7);
  });

  it("normalizes fractal layers and remains within [-1, 1]", () => {
    const seed = 5;
    expect(noise.fbm(0.25, { seed, octaves: 1 })).toBe(noise(0.25, { seed }));
    expect(noise.fbm(0.25, { seed })).not.toBe(noise(0.25, { seed }));
    for (let i = -64; i < 64; i++) {
      expect(Math.abs(noise(i / 7, -i / 3, i / 2))).toBeLessThanOrEqual(1);
      expect(Math.abs(noise.fbm(i / 7, -i / 3, i / 2, { seed, gain: 1 }))).toBeLessThanOrEqual(1);
    }
  });

  it("validates inputs", () => {
    expect(() => noise(NaN)).toThrow(RangeError);
    expect(() => noise(0, { seed: 0.5 })).toThrow(RangeError);
    expect(() => noise.fbm(0, { octaves: 0 })).toThrow(RangeError);
    expect(() => noise.fbm(0, { gain: -1 })).toThrow(RangeError);
  });
});

describe("boil", () => {
  it("holds the whole field for each group of frames and seeks deterministically", () => {
    const displace = boil({ every: 2, size: 3, seed: 4 });
    const first = displace(0, 10, 15);
    const next = displace(2, 10, 15);
    expect(next).not.toEqual(first);
    expect(displace(3, 10, 15)).toEqual(next);
    expect(displace(1, 10, 15)).toEqual(first);
    expect(first[0]).not.toBe(first[1]);
    expect(displace(0, 11, 15)).not.toEqual(first);
    expect(boil({ every: 2, size: 3, seed: 5 })(0, 10, 15)).not.toEqual(first);
    expect(first.every((offset) => Math.abs(offset) <= 3)).toBe(true);
    expect(displace(0, 10.001, 15)[0]).toBeCloseTo(first[0], 3);
  });

  it("validates cadence and size", () => {
    expect(() => boil({ every: 0, size: 1 })).toThrow(RangeError);
    expect(() => boil({ every: 2, size: -1 })).toThrow(RangeError);
  });
});
