import { describe, expect, it } from "vitest";
import type { Timeline } from "@superimg/types";
import { createDirector } from "./create-director.js";
import {
  buildStyle,
  buildTransform,
  composeMotion,
  mergeMotion,
} from "./style.js";
import {
  easingDescriptor,
  mirrorExitEasing,
  mirroredExitEasingDescriptor,
  resolveEasing,
} from "./easing.js";
import { easeInCubic, easeOutCubic } from "../easing.js";

function makeTimeline(progress: number, durationSeconds = 10, fps = 30): Timeline {
  const totalFrames = Math.round(durationSeconds * fps);
  const frame = Math.round(progress * Math.max(totalFrames - 1, 0));
  return {
    frame,
    fps,
    progress,
    seconds: progress * durationSeconds,
    durationSeconds,
    totalFrames,
  };
}

function atSeconds(
  seconds: number,
  durationSeconds = 10,
  phases?: Record<string, string>,
  opts?: { reducedMotion?: boolean },
  ctxReducedMotion?: boolean,
) {
  return createDirector(
    {
      timeline: makeTimeline(seconds / durationSeconds, durationSeconds),
      fps: 30,
      ...(ctxReducedMotion !== undefined ? { reducedMotion: ctxReducedMotion } : {}),
    },
    phases,
    opts,
  );
}

describe("director v2 — easing tuples & Apple springs", () => {
  it("solves [x1, y1, x2, y2] cubic-bezier tuples accurately", () => {
    const linear = resolveEasing([0, 0, 1, 1], easeOutCubic);
    expect(linear(0)).toBe(0);
    expect(linear(0.5)).toBeCloseTo(0.5, 5);
    expect(linear(1)).toBe(1);

    const easeOut = resolveEasing([0.16, 1, 0.3, 1], easeOutCubic);
    expect(easeOut(0.2)).toBeGreaterThan(0.5);
    expect(easeOut(1)).toBe(1);

    const overshoot = resolveEasing([0.34, 1.56, 0.64, 1], easeOutCubic);
    expect(overshoot(0.6)).toBeGreaterThan(1);
    expect(overshoot(1)).toBe(1);
  });

  it("solves { duration, bounce } Apple spring configs", () => {
    const critical = resolveEasing({ duration: 0.5, bounce: 0 }, easeOutCubic);
    expect(critical(0)).toBe(0);
    expect(critical(0.5)).toBeGreaterThan(0.5);
    expect(critical(1)).toBe(1);

    const bouncy = resolveEasing({ duration: 0.4, bounce: 0.5 }, easeOutCubic);
    const maxSample = Math.max(bouncy(0.2), bouncy(0.3), bouncy(0.4), bouncy(0.5));
    expect(maxSample).toBeGreaterThan(1);
    expect(bouncy(1)).toBe(1);

    const overdamped = resolveEasing({ duration: 0.5, bounce: -0.4 }, easeOutCubic);
    expect(overdamped(0.5)).toBeGreaterThan(0);
    expect(overdamped(0.5)).toBeLessThanOrEqual(1);
  });

  it("supports cubic-bezier tuples and Apple springs in director.span() and director.in()", () => {
    const d = atSeconds(0.5, 10, { intro: "2s", hold: "8s" });
    const bezierSpan = d.span("intro", [0.16, 1, 0.3, 1]);
    expect(bezierSpan).toBeGreaterThan(0.5);
    const springIn = d.in("intro", { duration: 0.5, bounce: 0.2 });
    expect(springIn).toBeGreaterThan(0.4);
  });

  it("describes and mirrors cubic-bezier tuples and Apple springs", () => {
    expect(easingDescriptor([0.16, 1, 0.3, 1])).toEqual({
      kind: "named",
      name: "cubic-bezier(0.16,1,0.3,1)",
    });
    expect(mirroredExitEasingDescriptor([0.16, 1, 0.3, 1])).toEqual({
      kind: "named",
      name: "cubic-bezier(0.7,0,0.84,0)",
    });
    expect(mirroredExitEasingDescriptor([0.34, 1.56, 0.64, 1])).toEqual({
      kind: "named",
      name: "easeInCubic",
    });

    const springDesc = easingDescriptor({ duration: 0.5, bounce: 0.3 });
    expect(springDesc?.kind).toBe("spring");
    expect(mirroredExitEasingDescriptor({ duration: 0.5, bounce: 0.3 })).toEqual({
      kind: "named",
      name: "easeInCubic",
    });
    expect(mirrorExitEasing({ duration: 0.5, bounce: 0.3 }, easeInCubic)(0.5)).toBeCloseTo(
      easeInCubic(0.5),
      5,
    );
  });
});

describe("director v2 — rich transforms, clip-path, style & composeMotion", () => {
  it("keeps buildTransform and buildStyle byte-for-byte identical when new fields are unused", () => {
    expect(buildTransform(10, -20, 1.2, 45)).toBe(
      "translateX(10px) translateY(-20px) scale(1.2) rotate(45deg)",
    );
    expect(buildTransform(0, 0, 1, 0)).toBe("");
    expect(buildStyle(0.5, "translateY(10px)", "blur(2px)")).toBe(
      "opacity:0.5;transform:translateY(10px);filter:blur(2px)",
    );
  });

  it("emits perspective, 3D rotate, scaleX/Y, skewX/Y, origin, and clip-path", () => {
    const d = atSeconds(0, 10);
    const m = d.motion({
      perspective: 800,
      scaleX: 0.8,
      scaleY: 1.2,
      rotateX: 15,
      rotateY: -10,
      skewX: 6,
      skewY: -4,
      origin: "bottom left",
      clip: { from: "bottom" },
    });
    expect(m.perspective).toBe(800);
    expect(m.scaleX).toBeCloseTo(0.8, 5);
    expect(m.scaleY).toBeCloseTo(1.2, 5);
    expect(m.rotateX).toBeCloseTo(15, 5);
    expect(m.rotateY).toBeCloseTo(-10, 5);
    expect(m.skewX).toBeCloseTo(6, 5);
    expect(m.skewY).toBeCloseTo(-4, 5);
    expect(m.origin).toBe("bottom left");
    expect(m.clipPath).toBe("inset(100% 0% 0% 0%)");
    expect(m.transform).toBe(
      "perspective(800px) translateY(24px) scaleX(0.8) scaleY(1.2) rotateX(15deg) rotateY(-10deg) skewX(6deg) skewY(-4deg)",
    );
    expect(m.style).toContain("transform-origin:bottom left");
    expect(m.style).toContain("clip-path:inset(100% 0% 0% 0%)");
  });

  it("animates clip-path for all directions and clears it at steady state", () => {
    expect(atSeconds(0).motion({ clip: { from: "top" } }).clipPath).toBe("inset(0% 0% 100% 0%)");
    expect(atSeconds(0).motion({ clip: { from: "left" } }).clipPath).toBe("inset(0% 100% 0% 0%)");
    expect(atSeconds(0).motion({ clip: { from: "right" } }).clipPath).toBe("inset(0% 0% 0% 100%)");
    expect(atSeconds(0).motion({ clip: { from: "center" } }).clipPath).toBe("inset(50% 50% 50% 50%)");
    expect(atSeconds(0).motion({ clip: { from: "circle" } }).clipPath).toBe("circle(0% at 50% 50%)");

    const mid = atSeconds(0.1).motion({ clip: { from: "circle" }, for: "1s", easing: "linear" });
    expect(mid.clipPath).toBe("circle(10% at 50% 50%)");

    const steady = atSeconds(2).motion({ clip: { from: "bottom" } });
    expect(steady.clipPath).toBeUndefined();
    expect(steady.style).not.toContain("clip-path");
  });

  it("composeMotion additively composes without clobbering entrance travel", () => {
    const enter = atSeconds(0.1, 10).motion({ y: 40, for: "1s", easing: "linear" });
    // At 0.1s of 1s linear enter -> enter = 0.1 -> y = 36, opacity = 0.1
    const idleFloat = { y: -5, rotate: 2, scale: 1.05, opacity: 0.8 };
    const composed = composeMotion(enter, idleFloat);
    expect(composed.y).toBeCloseTo(enter.y - 5, 4);
    expect(composed.rotate).toBeCloseTo(2, 4);
    expect(composed.scale).toBeCloseTo(1.05, 4);
    expect(composed.opacity).toBeCloseTo(enter.opacity * 0.8, 4);
    expect(composed.timing).toEqual(enter.timing);
    expect(composed.visible).toBe(true);

    // mergeMotion remains last-wins
    const merged = mergeMotion(enter, { y: -5 });
    expect(merged.y).toBe(-5);
  });
});

describe("director v2 — exitPath & timing metadata", () => {
  it("supports exitPath: 'return' | 'continue' | 'fade'", () => {
    const endReturn = atSeconds(10).motion({ y: 30, exit: "return" });
    expect(endReturn.y).toBeCloseTo(30, 4);
    expect(endReturn.opacity).toBeCloseTo(0, 4);

    const endContinue = atSeconds(10).motion({ y: 30, exitPath: "continue", exit: true });
    expect(endContinue.y).toBeCloseTo(-30, 4);

    const endFade = atSeconds(10).motion({ y: 30, exit: "fade" });
    expect(endFade.y).toBeCloseTo(0, 4);
    expect(endFade.opacity).toBeCloseTo(0, 4);
  });

  it("exposes timing metadata on MotionResult", () => {
    const m = atSeconds(0.5, 10, { enter: "2s", hold: "6s", exit: "2s" }).motion({
      at: "0.2s",
      for: "0.8s",
      exit: true,
    });
    expect(m.timing.enterStartSeconds).toBeCloseTo(0.2, 5);
    expect(m.timing.enterEndSeconds).toBeCloseTo(1.0, 5);
    expect(m.timing.enterStart).toBeCloseTo(0.02, 5);
    expect(m.timing.enterEnd).toBeCloseTo(0.1, 5);
    expect(m.timing.exitStart).toBeCloseTo(0.8, 5);
    expect(m.timing.exitEnd).toBeCloseTo(0.95, 5);
  });
});

describe("director v2 — distance-aware enter duration & reducedMotion", () => {
  it("scales default enter duration sub-linearly with explicit distance", () => {
    const t = 0.2;
    const shortMove = atSeconds(t).motion({ y: 24, easing: "linear" }); // ~0.161s cap -> settled by 0.2s
    const longMove = atSeconds(t).motion({ y: 400, easing: "linear" }); // ~0.488s cap -> still entering at 0.2s
    expect(shortMove.enter).toBe(1);
    expect(longMove.enter).toBeLessThan(0.5);

    const hugeMove = atSeconds(0.5).motion({ x: 2000 }); // clamped to 0.50s max
    expect(hugeMove.timing.enterEndSeconds).toBeCloseTo(0.5, 5);
  });

  it("drops spatial travel and stagger delays under reducedMotion while preserving opacity fade", () => {
    const early = atSeconds(0.05, 10, undefined, { reducedMotion: true });
    const m = early.motion({
      x: 50,
      y: 30,
      scale: 0.8,
      rotate: 20,
      rotateX: 15,
      skewX: 10,
      clip: { from: "bottom" },
      at: "1s",
    });
    expect(m.x).toBe(0);
    expect(m.y).toBe(0);
    expect(m.scale).toBe(1);
    expect(m.rotate).toBe(0);
    expect(m.rotateX).toBeUndefined();
    expect(m.skewX).toBeUndefined();
    expect(m.clipPath).toBeUndefined();
    expect(m.transform).toBe("");
    // at: "1s" was dropped so at 0.05s opacity is already fading in
    expect(m.opacity).toBeGreaterThan(0);
    expect(m.opacity).toBeLessThan(1);

    // Also respects ctx.reducedMotion and forwards into clip().director()
    const viaCtx = atSeconds(0.05, 10, undefined, undefined, true);
    const clipMotion = viaCtx.clip({ from: "0s", duration: "2s" }).director().motion({ y: 40 });
    expect(clipMotion.y).toBe(0);
    expect(clipMotion.opacity).toBeGreaterThan(0);
  });
});

describe("director v2 — enter() vocabulary verbs", () => {
  it("implements fade, rise, slide, scale, pop, materialize, reveal", () => {
    const start = atSeconds(0);
    expect(start.enter("fade")).toMatchObject({ x: 0, y: 0, scale: 1, opacity: 0 });
    expect(start.enter("rise")).toMatchObject({ x: 0, y: 20, opacity: 0 });
    expect(start.enter("rise", { distance: 36 })).toMatchObject({ y: 36 });
    expect(start.enter("slide", { from: "left", distance: 50 })).toMatchObject({ x: -50, y: 0, opacity: 0 });
    expect(start.enter("slide", { from: "right", distance: 50 })).toMatchObject({ x: 50, y: 0 });
    expect(start.enter("slide", { from: "top", distance: 50 })).toMatchObject({ x: 0, y: -50 });
    expect(start.enter("slide", { from: "bottom", distance: 50 })).toMatchObject({ x: 0, y: 50 });

    const scaleVerb = start.enter("scale");
    expect(scaleVerb.scale).toBeCloseTo(0.94, 4);
    expect(scaleVerb.opacity).toBe(0);

    const popVerb = start.enter("pop");
    expect(popVerb.scale).toBeCloseTo(0.94, 4);
    expect(popVerb.opacity).toBe(0);

    const matVerb = start.enter("materialize");
    expect(matVerb.blur).toBeCloseTo(6, 4);
    expect(matVerb.scale).toBeCloseTo(0.96, 4);
    expect(matVerb.opacity).toBe(0);

    const revVerb = start.enter("reveal", { from: "left" });
    expect(revVerb.y).toBe(0);
    expect(revVerb.clipPath).toBe("inset(0% 100% 0% 0%)");
  });
});

describe("director v2 — cast() choreography & causal chaining", () => {
  it("casts lead, support, decoration, static roles", () => {
    const d0 = atSeconds(0);
    const lead0 = d0.cast("lead");
    const support0 = d0.cast("support");
    const deco0 = d0.cast("decoration");
    const stat0 = d0.cast("static");

    expect(lead0.y).toBeCloseTo(20, 4);
    expect(support0.y).toBeCloseTo(10, 4);
    expect(support0.timing.enterStartSeconds).toBeCloseTo(0.08, 4);
    expect(deco0).toMatchObject({ x: 0, y: 0, scale: 1, opacity: 0 });
    expect(stat0).toMatchObject({
      x: 0,
      y: 0,
      scale: 1,
      opacity: 1,
      phase: "steady",
      visible: true,
    });
  });

  it("chains after(), with(), and landWith() causally", () => {
    const atZero = atSeconds(0);
    const hero = atZero.cast("lead", { for: "0.4s" });
    const next = atZero.after(hero, { for: "0.3s" });
    const overlapped = atZero.after(hero, { overlap: "0.1s", for: "0.3s" });
    const gapped = atZero.after(hero, { gap: "0.1s", for: "0.3s" });
    const paired = atZero.with(hero);
    const accent = atZero.landWith(hero);

    expect(next.timing.enterStartSeconds).toBeCloseTo(0.4, 5);
    expect(next.timing.enterEndSeconds).toBeCloseTo(0.7, 5);
    expect(overlapped.timing.enterStartSeconds).toBeCloseTo(0.3, 5);
    expect(gapped.timing.enterStartSeconds).toBeCloseTo(0.5, 5);
    expect(paired.timing.enterStartSeconds).toBeCloseTo(0, 5);
    expect(paired.timing.enterEndSeconds).toBeCloseTo(0.4, 5);
    expect(accent.timing.enterStartSeconds).toBeCloseTo(0.28, 5);
    expect(accent.timing.enterEndSeconds).toBeCloseTo(0.38, 5);

    // Sample during landWith window (0.33s is midpoint of [0.28s, 0.38s])
    const mid = atSeconds(0.33);
    const midHero = mid.cast("lead", { for: "0.4s" });
    const midAccent = mid.landWith(midHero);
    expect(midAccent.enter).toBeGreaterThan(0.1);
    expect(midAccent.enter).toBeLessThan(1);

    // support following lead overlaps by default
    const followSupport = atZero.cast("support", { follow: hero });
    expect(followSupport.timing.enterStartSeconds).toBeGreaterThan(hero.timing.enterStartSeconds);
    expect(followSupport.timing.enterStartSeconds).toBeLessThan(hero.timing.enterEndSeconds);
  });
});
