import { describe, it, expect } from "vitest";
import {
  SPRINGS,
  isSpringName,
  projectMomentum,
  resolveSpring,
  rubberband,
  spring,
  springAt,
  springCurve,
  springFromDurationBounce,
  springFromResponse,
  springVelocityAt,
} from "./spring";

describe("springCurve", () => {
  it("returns 0 at progress 0", () => {
    expect(springCurve(0)).toBe(0);
  });

  it("returns 1 at progress 1", () => {
    expect(springCurve(1)).toBe(1);
  });

  it("default gentle does not overshoot past ~1.02", () => {
    let max = 0;
    for (let p = 0; p <= 1; p += 0.01) {
      max = Math.max(max, springCurve(p));
    }
    expect(max).toBeLessThanOrEqual(1.02);
  });

  it("overshoots with low damping (underdamped)", () => {
    const mid = springCurve(0.4, { stiffness: 200, damping: 5 });
    expect(mid).toBeGreaterThan(0.4);
  });

  it("settles without overshoot with high damping (overdamped)", () => {
    const values = [0.2, 0.4, 0.6, 0.8].map((p) => springCurve(p, { stiffness: 100, damping: 30 }));
    for (let i = 1; i < values.length; i++) {
      expect(values[i]!).toBeGreaterThanOrEqual(values[i - 1]!);
    }
  });

  it("overshoots 1 during underdamped motion", () => {
    let max = 0;
    for (let p = 0; p <= 1; p += 0.01) {
      max = Math.max(max, springCurve(p, { stiffness: 200, damping: 5 }));
    }
    expect(max).toBeGreaterThan(1);
  });

  it("handles critically damped case (zeta = 1)", () => {
    const stiffness = 100;
    const mass = 1;
    const damping = 2 * Math.sqrt(stiffness * mass);
    const mid = springCurve(0.5, { stiffness, damping, mass });
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
  });

  it("accepts named spring playful", () => {
    let max = 0;
    for (let p = 0; p <= 1; p += 0.01) {
      max = Math.max(max, springCurve(p, "playful"));
    }
    expect(max).toBeGreaterThan(1);
  });
});

describe("resolveSpring / names", () => {
  it("defaults to gentle", () => {
    expect(resolveSpring()).toEqual(SPRINGS.gentle);
  });

  it("isSpringName detects presets", () => {
    expect(isSpringName("gentle")).toBe(true);
    expect(isSpringName("easeOutCubic")).toBe(false);
  });

  it("springFromResponse returns finite stiffness", () => {
    const c = springFromResponse({ response: 0.35, dampingFraction: 1 });
    expect(c.stiffness).toBeGreaterThan(0);
    expect(c.damping).toBeGreaterThan(0);
  });
});

describe("spring", () => {
  it("returns from at progress 0", () => {
    expect(spring(10, 50, 0)).toBe(10);
  });

  it("returns to at progress 1", () => {
    expect(spring(10, 50, 1)).toBe(50);
  });

  it("interpolates between from and to", () => {
    const value = spring(0, 100, 0.5, { stiffness: 100, damping: 30 });
    expect(value).toBeGreaterThan(0);
    expect(value).toBeLessThan(100);
  });

  it("supports negative ranges", () => {
    const value = spring(-10, 10, 0.5, { stiffness: 100, damping: 20 });
    expect(value).toBeGreaterThan(-10);
    expect(value).toBeLessThan(10);
  });

  it("accepts named springs", () => {
    expect(spring(0, 100, 1, "snappy")).toBe(100);
  });
});

describe("physical spring sampling", () => {
  it("measures the continuous and 24 fps stepped peaks for the same spring", () => {
    const config = { k: 156.25, c: 12.5, m: 1, from: 0, to: 1, v0: 0 };
    const exact = spring.exact(config);
    const stepped = spring.stepped(config, { dt: 1 / 24, method: "semi-implicit-euler" });
    const zeta = spring.dampingRatio(config);
    const peakTime = Math.PI / Math.sqrt(config.k * (1 - zeta * zeta));
    const expected = Math.exp(-Math.PI * zeta / Math.sqrt(1 - zeta * zeta));
    expect(zeta).toBe(0.5);
    expect(spring.overshoot(zeta)).toBeCloseTo(expected, 14);
    expect(exact(peakTime) - 1).toBeCloseTo(expected, 14);
    expect(stepped(0)).toBe(0);
    expect(stepped(1)).toBeCloseTo(config.k / 24 ** 2, 14);
    const frames = Array.from({ length: 49 }, (_, frame) => stepped(frame));
    expect(Math.max(...frames) - 1).toBeCloseTo(0.10650076186780155, 14);
    expect(frames.indexOf(Math.max(...frames))).toBe(6);
    expect(stepped(6)).toBe(frames[6]);
  });

  it("matches the critical and overdamped solutions with nonzero initial velocity", () => {
    const critical = spring.exact({ k: 1, c: 2, from: 3, to: 1, v0: -1 });
    const over = spring.exact({ k: 2, c: 3, from: 3, to: 1, v0: -1 });
    expect(critical(0)).toBe(3);
    expect(critical(1)).toBeCloseTo(1 + 3 * Math.exp(-1), 14);
    expect(over(1)).toBeCloseTo(1 + 3 * Math.exp(-1) - Math.exp(-2), 14);
    expect(spring.overshoot(1)).toBe(0);
    expect(spring.overshoot(2)).toBe(0);
  });

  it("honors velocity without damping, and is continuous around critical damping", () => {
    const free = spring.exact({ k: 4, c: 0, from: 1, to: 1, v0: 4 });
    expect(free(Math.PI / 4)).toBeCloseTo(3, 14);
    const base = { k: 1, from: 0, to: 1 };
    const critical = spring.exact({ ...base, c: 2 })(1);
    for (const c of [2 - 1e-10, 2 + 1e-10]) {
      expect(spring.exact({ ...base, c })(1)).toBeCloseTo(critical, 9);
    }
  });

  it("validates physical inputs and sample times", () => {
    const config = { k: 1, c: 1, from: 1, to: 0 };
    expect(() => spring.exact({ ...config, m: 0 })).toThrow(RangeError);
    expect(() => spring.exact({ ...config, v0: Infinity })).toThrow(RangeError);
    expect(() => spring.exact(config)(-1)).toThrow(RangeError);
    expect(() => spring.stepped(config, { dt: 0, method: "semi-implicit-euler" })).toThrow(RangeError);
    expect(() => spring.stepped(config, { dt: 1, method: "semi-implicit-euler" })(1.5)).toThrow(RangeError);
    expect(() => spring.overshoot(-1)).toThrow(RangeError);
  });
});

describe("perceptual springs (duration + bounce)", () => {
  it("springFromDurationBounce computes critically damped spring at bounce 0", () => {
    const cfg = springFromDurationBounce({ duration: 0.5 });
    const zeta = cfg.damping / (2 * Math.sqrt(cfg.stiffness * cfg.mass));
    expect(zeta).toBeCloseTo(1, 12);
    expect(cfg.mass).toBe(1);
    expect(cfg.stiffness).toBeCloseTo((2 * Math.PI / 0.5) ** 2, 10);
  });

  it("maps positive bounce to underdamped and negative bounce to overdamped", () => {
    const bouncy = springFromDurationBounce({ duration: 0.4, bounce: 0.35, mass: 2 });
    const zetaBouncy = bouncy.damping / (2 * Math.sqrt(bouncy.stiffness * bouncy.mass));
    expect(zetaBouncy).toBeCloseTo(0.65, 12);
    expect(bouncy.mass).toBe(2);

    const heavy = springFromDurationBounce({ duration: 0.4, bounce: -0.5 });
    const zetaHeavy = heavy.damping / (2 * Math.sqrt(heavy.stiffness * heavy.mass));
    expect(zetaHeavy).toBeCloseTo(2, 12);
  });

  it("clamps extreme bounce and duration safely", () => {
    const maxBounce = springFromDurationBounce({ duration: 0.001, bounce: 2 });
    const minBounce = springFromDurationBounce({ duration: 0.2, bounce: -2 });
    expect(Number.isFinite(maxBounce.stiffness)).toBe(true);
    expect(Number.isFinite(maxBounce.damping)).toBe(true);
    expect(Number.isFinite(minBounce.damping)).toBe(true);
    expect(maxBounce.stiffness).toBeCloseTo((2 * Math.PI / 0.05) ** 2, 10);
  });

  it("works through resolveSpring, springCurve, and spring()", () => {
    const resolved = resolveSpring({ duration: 0.5, bounce: 0.3 });
    expect(resolved.stiffness).toBeGreaterThan(0);
    expect(spring(0, 100, 0, { duration: 0.5, bounce: 0.3 })).toBe(0);
    expect(spring(0, 100, 1, { duration: 0.5, bounce: 0.3 })).toBe(100);
    let max = 0;
    for (let p = 0; p <= 1; p += 0.01) {
      max = Math.max(max, springCurve(p, { duration: 0.5, bounce: 0.5 }));
    }
    expect(max).toBeGreaterThan(1);
  });
});

describe("springAt & springVelocityAt (wall-clock seconds)", () => {
  it("exposes at, velocityAt, and fromDurationBounce on spring object", () => {
    expect(spring.at).toBe(springAt);
    expect(spring.velocityAt).toBe(springVelocityAt);
    expect(spring.fromDurationBounce).toBe(springFromDurationBounce);
  });

  it("matches spring.exact across underdamped, critical, and overdamped regimes", () => {
    const configs = [
      { stiffness: 180, damping: 12, mass: 1 }, // underdamped
      { stiffness: 100, damping: 20, mass: 1 }, // critically damped
      { stiffness: 100, damping: 30, mass: 1 }, // overdamped
      { duration: 0.45, bounce: 0.25 },        // perceptual underdamped
      { duration: 0.45, bounce: -0.4 },        // perceptual overdamped
    ];
    for (const cfg of configs) {
      const { stiffness, damping, mass } = resolveSpring(cfg);
      for (const v0 of [0, 3.5, -2]) {
        const ref = spring.exact({ k: stiffness, c: damping, m: mass, from: 0, to: 1, v0 });
        for (const t of [0, 0.05, 0.2, 0.5, 1.2]) {
          expect(springAt(t, cfg, v0)).toBeCloseTo(ref(t), 11);
        }
      }
    }
  });

  it("returns 0 for seconds <= 0 and handles negative velocity/seconds cleanly", () => {
    expect(springAt(-0.5, "gentle", 5)).toBe(0);
    expect(springAt(0, "gentle", 5)).toBe(0);
    expect(springVelocityAt(-0.1, "gentle", 5)).toBe(0);
    expect(springVelocityAt(0, "gentle", 5)).toBe(5);
  });

  it("springVelocityAt matches numerical derivative of springAt in all regimes", () => {
    const configs = [
      { stiffness: 200, damping: 10, mass: 1 },
      { stiffness: 100, damping: 20, mass: 1 },
      { stiffness: 100, damping: 32, mass: 1 },
    ];
    const h = 1e-6;
    for (const cfg of configs) {
      for (const v0 of [0, 4]) {
        for (const t of [0.05, 0.25, 0.6]) {
          const approx = (springAt(t + h, cfg, v0) - springAt(t - h, cfg, v0)) / (2 * h);
          expect(springVelocityAt(t, cfg, v0)).toBeCloseTo(approx, 5);
        }
      }
    }
  });
});

describe("Apple fluid helpers (rubberband & projectMomentum)", () => {
  it("rubberband resists monotonically, preserves sign, and stays within dimension", () => {
    expect(rubberband(0, 300)).toBe(0);
    expect(rubberband(100, 300)).toBeCloseTo((100 * 300 * 0.55) / (300 + 55), 10);
    expect(rubberband(-100, 300)).toBeCloseTo(-rubberband(100, 300), 10);
    expect(rubberband(100000, 300)).toBeLessThan(300);
    expect(rubberband(50, 0)).toBe(0);
  });

  it("projectMomentum computes UIKit deceleration distance and validates rate", () => {
    expect(projectMomentum(0)).toBe(0);
    expect(projectMomentum(1000)).toBeCloseTo((1 * 0.998) / 0.002, 8);
    expect(projectMomentum(-1000, 0.99)).toBeCloseTo((-1 * 0.99) / 0.01, 8);
    expect(() => projectMomentum(500, 1)).toThrow(RangeError);
    expect(() => projectMomentum(500, -0.1)).toThrow(RangeError);
  });
});
