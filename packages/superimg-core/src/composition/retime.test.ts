import { describe, expect, it } from "vitest";
import { retime } from "./retime.js";

describe("retime", () => {
  it("holds then catches up to an explicit rejoin", () => {
    const map = retime(100, { at: 12, hold: 12, rejoin: 60 });
    expect(map.picture(12)).toBe(12);
    expect(map.picture(20)).toBe(12);
    expect(map.picture(60)).toBe(60);
    expect(map.picture(80)).toBe(80);
  });
  it("rejects protected ranges and impossible catch-up", () => {
    expect(() => retime(100, { at: 12, hold: 12, rejoin: 60, locked: [[20, 30]] })).toThrow(/locked/);
    expect(() => retime(100, { at: 12, hold: 12, rejoin: 30 })).toThrow(/rate/);
  });
});
