import { describe, expect, it } from "vitest";
import { env, seededRandom, span } from "./window.js";

describe("window helpers (span, env, seededRandom)", () => {
  it("clamps span to [0, 1] and applies optional easing", () => {
    expect(span(0, 1, 3)).toBe(0);
    expect(span(2, 1, 3)).toBeCloseTo(0.5, 6);
    expect(span(5, 1, 3)).toBe(1);
    expect(span(2, 1, 3, "easeOutCubic")).toBeCloseTo(0.875, 6);
    expect(span(2, 1, 3, (x) => x * x)).toBeCloseTo(0.25, 6);
  });

  it("computes fade-in, hold, and fade-out envelopes", () => {
    expect(env(0, 1, 5, 0.5, 0.5)).toBe(0);
    expect(env(1.25, 1, 5, 0.5, 0.5)).toBeCloseTo(0.5, 6);
    expect(env(3, 1, 5, 0.5, 0.5)).toBe(1);
    expect(env(4.75, 1, 5, 0.5, 0.5)).toBeCloseTo(0.5, 6);
    expect(env(5, 1, 5, 0.5, 0.5)).toBe(0);
    expect(env(2, 1, 5, 0, 0)).toBe(1);
  });

  it("produces deterministic streams from seededRandom", () => {
    const a = seededRandom("demo");
    const b = seededRandom("demo");
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});
