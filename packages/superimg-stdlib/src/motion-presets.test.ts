import { describe, expect, it } from "vitest";
import { MOTION_TONES, getMotionTone, motionStyle } from "./motion-presets.js";

describe("motion presets", () => {
  it("returns tone tables", () => {
    const social = getMotionTone("social");
    expect(social.enter.y).toBe(32);
    expect(social.stagger.capMs).toBeLessThanOrEqual(500);
  });

  it("premium uses easeOutUi so entrances start briskly", () => {
    expect(MOTION_TONES.premium.enterEasing).toBe("easeOutUi");
  });

  it("exposes editorial and apple tones", () => {
    const editorial = getMotionTone("editorial");
    expect(editorial).toEqual({
      enterEasing: "easeDrawer",
      exitEasing: "easeInCubic",
      enter: { y: 18, fromOpacity: 0 },
      exitSpeed: 1.25,
      stagger: { eachMs: 55, capMs: 420 },
      overshoot: false,
    });

    const apple = getMotionTone("apple");
    expect(apple).toEqual({
      enterEasing: "fluid",
      exitEasing: "easeInCubic",
      enter: { y: 14, scale: 0.96, fromOpacity: 0 },
      exitSpeed: 1.25,
      stagger: { eachMs: 45, capMs: 360 },
      overshoot: false,
    });
  });

  it("motionStyle merges overrides", () => {
    const s = motionStyle("premium", { y: 40 });
    expect(s.y).toBe(40);
    expect(s.easing).toBe("easeOutUi");
  });
});
