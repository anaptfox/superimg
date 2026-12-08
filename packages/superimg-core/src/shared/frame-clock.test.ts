import { describe, expect, it } from "vitest";
import { computeTotalFrames, resolveFrameIndex } from "./frame-clock.js";

describe("decimal-tolerant frame counting", () => {
  it("avoids IEEE-754 overshoot on exact decimal durations", () => {
    expect(2.2 * 25).toBeGreaterThan(55);
    expect(computeTotalFrames(2.2, 25)).toBe(55);
    expect(computeTotalFrames(0.3, 30)).toBe(9);
    expect(computeTotalFrames(1.1, 30)).toBe(33);
    expect(computeTotalFrames(4.4, 25)).toBe(110);
  });

  it("still rounds genuine fractional frames upward", () => {
    expect(computeTotalFrames(1.02, 30)).toBe(31);
    expect(computeTotalFrames(0.01, 30)).toBe(1);
    expect(resolveFrameIndex({ progress: 1, durationSeconds: 2.2, fps: 25 })).toBe(54);
  });
});
