import { describe, expect, it } from "vitest";
import { stagger, staggerLead, staggerPlan } from "./stagger.js";

describe("stagger — count mode", () => {
  it("returns empty for count <= 0", () => {
    expect(stagger(0, 0.5)).toEqual([]);
  });

  it("returns single progress for count 1", () => {
    // Default easeOutCubic(0.5) > 0.5
    expect(stagger(1, 0.5)[0]!).toBeGreaterThan(0.5);
    expect(stagger(1, 1)).toEqual([1]);
    expect(stagger(1, 0.5, { easing: "linear" })).toEqual([0.5]);
  });

  it("distributes with duration option", () => {
    const atHalf = stagger(3, 0.5, { duration: 0.4 });
    expect(atHalf).toHaveLength(3);
    expect(atHalf[0]!).toBeGreaterThan(atHalf[1]!);
    expect(atHalf[1]!).toBeGreaterThan(atHalf[2]!);
  });

  it("orders from end first", () => {
    const p = stagger(3, 0.6, { duration: 0.5, from: "end" });
    expect(p[2]!).toBeGreaterThan(p[0]!);
  });
});

describe("stagger — items mode", () => {
  it("returns enriched items with active and done", () => {
    const items = stagger(["A", "B", "C"], 0, { duration: 0.5 });
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({ item: "A", index: 0, progress: 0, active: false, done: false });
  });

  it("marks done when progress completes", () => {
    const items = stagger(["A", "B"], 1, { duration: 0.8 });
    expect(items.every((i) => i.done)).toBe(true);
    expect(items.every((i) => !i.active)).toBe(true);
  });

  it("supports from center", () => {
    const items = stagger(["A", "B", "C"], 0.5, { duration: 0.4, from: "center" });
    expect(items[1]!.progress).toBeGreaterThanOrEqual(items[0]!.progress);
  });
});

describe("staggerLead", () => {
  it("returns index of item with highest progress above threshold", () => {
    const idx = staggerLead(["A", "B", "C"], 0.5, { duration: 0.5, threshold: 0.2 });
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(idx).toBeLessThan(3);
  });

  it("returns 0 when nothing has started", () => {
    expect(staggerLead(["A", "B", "C"], 0, { duration: 0.5 })).toBe(0);
  });
});

describe("stagger plan / ms (omakase)", () => {
  it("caps total cascade at 500ms for many items", () => {
    const plan = staggerPlan(20, { windowSeconds: 2, eachMs: 50, capMs: 500 });
    expect(plan.totalMs).toBeLessThanOrEqual(500);
    expect(plan.eachMs).toBeLessThan(50);
  });

  it("stagger.ms never exceeds cap", () => {
    const items = Array.from({ length: 20 }, (_, i) => `i${i}`);
    const result = stagger.ms(items, 0.5, {
      windowSeconds: 1.5,
      eachMs: 80,
      capMs: 500,
    });
    expect(result[0]!.totalStaggerMs).toBeLessThanOrEqual(500);
    expect(result[result.length - 1]!.startMs).toBeLessThanOrEqual(500);
  });

  it("default easing is easeOutCubic (midpoint > linear)", () => {
    // With easeOutCubic at raw 0.5, eased > 0.5
    const [p] = stagger(1, 0.5);
    expect(p).toBeGreaterThan(0.5);
  });
});

describe("stagger — organic wave, delayEase, numeric from, maxStaggered", () => {
  it("supports numeric focal index for `from` radiating outward", () => {
    const items = stagger(["a", "b", "c", "d", "e"], 0.2, {
      duration: 0.4,
      from: 1,
      easing: "linear",
    });
    // Index 1 starts first (delay 0), indices 0 and 2 tie (distance 1), index 4 starts last (distance 3)
    expect(items[1]!.progress).toBeGreaterThan(items[0]!.progress);
    expect(items[0]!.progress).toBeCloseTo(items[2]!.progress, 10);
    expect(items[2]!.progress).toBeGreaterThan(items[3]!.progress);
    expect(items[3]!.progress).toBeGreaterThanOrEqual(items[4]!.progress);
  });

  it("delayEase eases start delays organically (easeOutQuad widens early gaps)", () => {
    const items = stagger.ms(["a", "b", "c", "d", "e"], 0.5, {
      windowSeconds: 2,
      eachMs: 100,
      capMs: 500,
      delayEase: "easeOutQuad",
    });
    const gap0 = items[1]!.startMs! - items[0]!.startMs!;
    const gap1 = items[2]!.startMs! - items[1]!.startMs!;
    const gap2 = items[3]!.startMs! - items[2]!.startMs!;
    const gap3 = items[4]!.startMs! - items[3]!.startMs!;
    expect(gap0).toBeGreaterThan(gap1);
    expect(gap1).toBeGreaterThan(gap2);
    expect(gap2).toBeGreaterThan(gap3);
    expect(items[0]!.startMs).toBe(0);
    expect(items[4]!.startMs).toBeCloseTo(400, 8);
  });

  it("maxStaggered shares rank (maxStaggered - 1) delay for tail items", () => {
    const items = stagger.ms(
      Array.from({ length: 10 }, (_, i) => `item-${i}`),
      0.5,
      { windowSeconds: 2, eachMs: 60, capMs: 500, maxStaggered: 4 },
    );
    expect(items[0]!.startMs).toBe(0);
    expect(items[1]!.startMs).toBeCloseTo(60, 8);
    expect(items[2]!.startMs).toBeCloseTo(120, 8);
    expect(items[3]!.startMs).toBeCloseTo(180, 8);
    for (let i = 4; i < items.length; i++) {
      expect(items[i]!.startMs).toBeCloseTo(items[3]!.startMs!, 8);
    }
    expect(items[0]!.totalStaggerMs).toBeCloseTo(180, 8);
  });

  it("stagger.wave defaults to organic wave (easeOutQuad, 55ms, cap 450ms, maxStaggered 6)", () => {
    const items = Array.from({ length: 10 }, (_, i) => `w-${i}`);
    const waved = stagger.wave(items, 0.5, { windowSeconds: 2 });
    // 6 staggered ranks -> 5 steps * 55ms = 275ms total cascade
    expect(waved[0]!.startMs).toBe(0);
    expect(waved[0]!.totalStaggerMs).toBeCloseTo(275, 8);
    // Non-uniform early vs late gap
    const firstGap = waved[1]!.startMs! - waved[0]!.startMs!;
    const fifthGap = waved[5]!.startMs! - waved[4]!.startMs!;
    expect(firstGap).toBeGreaterThan(fifthGap);
    // Tail items 6..9 share rank 5's startMs
    for (let i = 6; i < waved.length; i++) {
      expect(waved[i]!.startMs).toBeCloseTo(waved[5]!.startMs!, 8);
    }

    // Count mode works too
    const counts = stagger.wave(4, 0.5, { windowSeconds: 1.5 });
    expect(counts).toHaveLength(4);
    expect(counts[0]!).toBeGreaterThan(counts[1]!);
  });

  it("supports new easeOutUi curve as delayEase", () => {
    const items = stagger.ms(["a", "b", "c", "d"], 0.5, {
      windowSeconds: 1,
      eachMs: 50,
      delayEase: "easeOutUi",
    });
    expect(items[0]!.startMs).toBe(0);
    expect(items[3]!.startMs).toBeCloseTo(150, 8);
  });
});
