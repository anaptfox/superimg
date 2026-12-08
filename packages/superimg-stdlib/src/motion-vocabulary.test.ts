import { describe, it, expect } from "vitest";
import {
  float,
  pulse,
  orbit,
  shake,
  anticipation,
  squashStretch,
  arc,
  shimmer,
  numberTicker,
  textMorph,
  interpolateRect,
} from "./motion-vocabulary.js";

describe("float", () => {
  it("defaults to y-axis gentle sine drift of 4px over 3s", () => {
    expect(float(0)).toEqual({ y: 0 });
    expect(float(0.75).y).toBeCloseTo(4, 6);
    expect(float(1.5).y).toBeCloseTo(0, 6);
    expect(float(2.25).y).toBeCloseTo(-4, 6);
    expect(float(3).y).toBeCloseTo(0, 6);
  });

  it("supports x axis, phase, and ms period", () => {
    const res = float(0.25, { amplitude: 10, period: "1000ms", axis: "x" });
    expect(res.x).toBeCloseTo(10, 6);
    expect(res.y).toBeUndefined();

    const shifted = float(0, { amplitude: 8, phase: Math.PI / 2 });
    expect(shifted.y).toBeCloseTo(8, 6);
  });

  it("rejects invalid periods", () => {
    expect(() => float(0, { period: "3sec" })).toThrow(/must end with/);
    expect(() => float(0, { period: 0 })).toThrow(/positive finite/);
  });
});

describe("pulse", () => {
  it("starts at rest scale 1 and oscillates across default ranges", () => {
    const atStart = pulse(0);
    expect(atStart.scale).toBeCloseTo(1, 6);
    expect(atStart.opacity).toBeCloseTo(0.85, 6);

    const atPeak = pulse(1); // half of 2s default period
    expect(atPeak.scale).toBeCloseTo(1.03, 6);
    expect(atPeak.opacity).toBeCloseTo(1, 6);

    const atEnd = pulse(2);
    expect(atEnd.scale).toBeCloseTo(1, 6);
    expect(atEnd.opacity).toBeCloseTo(0.85, 6);
  });

  it("respects custom scale, opacity, period, and phase", () => {
    const res = pulse(0, { scale: 0.1, opacity: 0.5, period: "4s", phase: Math.PI });
    expect(res.scale).toBeCloseTo(1.1, 6);
    expect(res.opacity).toBeCloseTo(1, 6);
  });
});

describe("orbit", () => {
  it("revolves circularly clockwise by default", () => {
    const p0 = orbit(0, { rx: 50, period: "4s" });
    expect(p0.x).toBeCloseTo(50, 6);
    expect(p0.y).toBeCloseTo(0, 6);
    expect(p0.angleDeg).toBeCloseTo(0, 6);

    const p1 = orbit(1, { rx: 50, period: "4s" });
    expect(p1.x).toBeCloseTo(0, 6);
    expect(p1.y).toBeCloseTo(50, 6);
    expect(p1.angleDeg).toBeCloseTo(90, 6);
  });

  it("supports elliptical radii and counter-clockwise motion", () => {
    const p = orbit(1, { rx: 80, ry: 30, period: "4s", clockwise: false });
    expect(p.x).toBeCloseTo(0, 6);
    expect(p.y).toBeCloseTo(-30, 6);
    expect(p.angleDeg).toBeCloseTo(-90, 6);
  });
});

describe("shake", () => {
  it("is exactly 0 at progress <= 0 and >= 1", () => {
    expect(shake(-0.5)).toEqual({ x: 0 });
    expect(shake(0)).toEqual({ x: 0 });
    expect(shake(1)).toEqual({ x: 0 });
    expect(shake(1.5)).toEqual({ x: 0 });
  });

  it("damps oscillation amplitude over progress and supports y axis", () => {
    const early = shake(0.0625, { amplitude: 20, cycles: 4 });
    const late = shake(0.8125, { amplitude: 20, cycles: 4 });
    expect(Math.abs(early.x!)).toBeGreaterThan(Math.abs(late.x!));

    const yRes = shake(0.1, { axis: "y" });
    expect(yRes.x).toBeUndefined();
    expect(typeof yRes.y).toBe("number");
  });
});

describe("anticipation", () => {
  it("dips negative during windup and ends smoothly at 1", () => {
    expect(anticipation(0)).toBe(0);
    expect(anticipation(0.18)).toBeCloseTo(-0.15, 6);
    expect(anticipation(0.09)).toBeLessThan(0);
    expect(anticipation(1)).toBe(1);
  });

  it("respects custom windup and dip", () => {
    expect(anticipation(0.25, { windup: 0.25, dip: 0.3 })).toBeCloseTo(-0.3, 6);
    expect(anticipation(1, { windup: 0.25, dip: 0.3 })).toBe(1);
  });
});

describe("squashStretch", () => {
  it("preserves area (scaleX * scaleY === 1) and clamps at maxAmount", () => {
    const rest = squashStretch(0);
    expect(rest).toEqual({ scaleX: 1, scaleY: 1 });

    const fast = squashStretch(5000, { maxAmount: 0.18, referenceVelocity: 1000 });
    expect(fast.scaleY).toBeCloseTo(1.18, 6);
    expect(fast.scaleX * fast.scaleY).toBeCloseTo(1, 12);

    const horiz = squashStretch(-500, { axis: "x", referenceVelocity: 1000, maxAmount: 0.2 });
    expect(horiz.scaleX).toBeCloseTo(1.1, 6);
    expect(horiz.scaleX * horiz.scaleY).toBeCloseTo(1, 12);
  });
});

describe("arc", () => {
  it("starts at from, peaks perpendicularly by bend, and ends at to", () => {
    const from = { x: 0, y: 100 };
    const to = { x: 200, y: 100 };

    const start = arc(from, to, 0, { bend: 60 });
    expect(start.x).toBeCloseTo(0, 6);
    expect(start.y).toBeCloseTo(100, 6);

    const mid = arc(from, to, 0.5, { bend: 60 });
    expect(mid.x).toBeCloseTo(100, 6);
    expect(mid.y).toBeCloseTo(40, 6); // 100 - 60 upward bend
    expect(mid.angleDeg).toBeCloseTo(0, 6); // horizontal tangent at peak

    const end = arc(from, to, 1, { bend: 60 });
    expect(end.x).toBeCloseTo(200, 6);
    expect(end.y).toBeCloseTo(100, 6);
  });

  it("supports easing and degenerate zero-length endpoints", () => {
    const eased = arc({ x: 0, y: 0 }, { x: 100, y: 0 }, 0.5, {
      bend: 0,
      easing: "easeOutCubic",
    });
    expect(eased.x).toBeCloseTo(87.5, 4);

    expect(arc({ x: 10, y: 20 }, { x: 10, y: 20 }, 0.5)).toEqual({
      x: 10,
      y: 20,
      angleDeg: 0,
    });
  });
});

describe("shimmer", () => {
  it("sweeps gradient offset across the element over period", () => {
    const s0 = shimmer(0, { period: "2s", angleDeg: 120, widthPct: 40 });
    expect(s0.progress).toBe(0);
    expect(s0.offsetPct).toBe(-40);
    expect(s0.gradient).toContain("linear-gradient(120deg");

    const sMid = shimmer(1, { period: "2s", widthPct: 40 });
    expect(sMid.progress).toBeCloseTo(0.5, 6);
    expect(sMid.offsetPct).toBeCloseTo(50, 6);
  });
});

describe("numberTicker", () => {
  it("interpolates count-up with formatting and odometer digit roll metadata", () => {
    const start = numberTicker(0, 100, 0);
    expect(start.value).toBe(0);
    expect(start.formatted).toBe("0");

    const mid = numberTicker(0, 10, 0.55);
    expect(mid.value).toBe(6);
    expect(mid.formatted).toBe("6");
    expect(mid.digits).toHaveLength(1);
    expect(mid.digits[0]).toEqual({
      char: "6",
      prev: "5",
      next: "6",
      roll: 0.5,
      isDigit: true,
    });

    const end = numberTicker(0, 100, 1, { locale: "en-US", decimals: 2 });
    expect(end.value).toBe(100);
    expect(end.formatted).toBe("100.00");
    expect(end.digits.filter((d) => !d.isDigit)).toHaveLength(1);
    expect(end.digits.every((d) => d.roll === 0)).toBe(true);
  });

  it("supports custom format callback and descending count", () => {
    const res = numberTicker(100, 0, 0.5, {
      format: (n) => `$${n}`,
      easing: "linear",
    });
    expect(res.value).toBe(50);
    expect(res.formatted).toBe("$50");
    expect(res.digits[0]).toEqual({
      char: "$",
      prev: "$",
      next: "$",
      roll: 0,
      isDigit: false,
    });
  });
});

describe("textMorph", () => {
  it("identifies kept, exiting, and entering characters deterministically", () => {
    const atStart = textMorph("2025", "2026", 0);
    expect(atStart.map((g) => `${g.char}:${g.role}`)).toEqual([
      "2:kept",
      "0:kept",
      "2:kept",
      "5:exiting",
      "6:entering",
    ]);
    expect(atStart[3]?.opacity).toBe(1);
    expect(atStart[4]?.opacity).toBe(0);

    const atMid = textMorph("2025", "2026", 0.5, { maxBlur: 6 });
    expect(atMid[0]?.opacity).toBe(1);
    expect(atMid[0]?.blur).toBe(0);
    expect(atMid[3]?.opacity).toBeCloseTo(0.5, 5);
    expect(atMid[3]?.blur).toBeGreaterThan(0);
    expect(atMid[4]?.opacity).toBeCloseTo(0.5, 5);
    expect(atMid[4]?.blur).toBeGreaterThan(0);

    const atEnd = textMorph("2025", "2026", 1);
    expect(atEnd[3]?.opacity).toBe(0);
    expect(atEnd[4]?.opacity).toBe(1);
    expect(atEnd[4]?.blur).toBe(0);
  });

  it("handles identical strings cleanly", () => {
    const glyphs = textMorph("Hello", "Hello", 0.5);
    expect(glyphs.every((g) => g.role === "kept" && g.opacity === 1 && g.blur === 0 && g.xOffset === 0)).toBe(true);
  });
});

describe("interpolateRect", () => {
  it("computes rect geometry and FLIP transform deltas from -> to", () => {
    const from = { x: 20, y: 40, width: 100, height: 50 };
    const to = { x: 120, y: 240, width: 200, height: 100 };

    const start = interpolateRect(from, to, 0);
    expect(start).toEqual({
      x: 20,
      y: 40,
      width: 100,
      height: 50,
      scaleX: 0.5,
      scaleY: 0.5,
      translateX: -100,
      translateY: -200,
    });

    const end = interpolateRect(from, to, 1);
    expect(end).toEqual({
      x: 120,
      y: 240,
      width: 200,
      height: 100,
      scaleX: 1,
      scaleY: 1,
      translateX: 0,
      translateY: 0,
    });

    const eased = interpolateRect(from, to, 0.5, "easeOutCubic");
    expect(eased.x).toBeGreaterThan(70);
  });
});
