import { describe, expect, it } from "vitest";
import type { Timeline } from "@superimg/types";
import { createDirector, mergeMotion } from "./director.js";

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

/** Helper: director at timeline progress sp (10s scene). */
function s(sp: number, phases?: Record<string, string>) {
  return createDirector({ timeline: makeTimeline(sp), fps: 30 }, phases);
}

describe("director — phase normalization", () => {
  it("rejects phases that sum past 100%", () => {
    expect(() => s(0, { a: "60%", b: "60%" })).toThrow(/exceeds 100%/);
  });

  it("rejects zero or negative durations", () => {
    expect(() => s(0, { a: "-1s" })).toThrow(/invalid phase/);
    expect(() => s(0, { a: "0s" })).toThrow(/invalid phase/);
  });

  it("rejects empty layouts", () => {
    expect(() => s(0, {})).toThrow(/at least one phase/);
  });

  it("rejects strings without a valid unit", () => {
    expect(() => s(0, { a: "foo" })).toThrow(/must end with/);
  });

  it("accepts custom phase names", () => {
    const t = s(0.5, { intro: "20%", reveal: "50%", outro: "30%" });
    expect(t.active).toBe("reveal");
    expect(t.in("reveal")).toBeCloseTo(0.6, 5);
  });

  it("`within(phase, { duration })` maps a sub-window to 0-1", () => {
    const t = s(0.05, { intro: "2s", hold: "6s", exit: "2s" });
    const p = t.in("intro", { duration: "50%" });
    expect(p).toBeCloseTo(0.5, 5);
  });

  it("`within(phase, { at, duration })` delays the sub-window", () => {
    const t = s(0.1, { intro: "2s", hold: "6s", exit: "2s" });
    expect(t.in("intro", { at: "50%", duration: "50%" })).toBe(0);
    const t2 = s(0.15, { intro: "2s", hold: "6s", exit: "2s" });
    expect(t2.in("intro", { at: "50%", duration: "50%" })).toBeCloseTo(0.5, 5);
  });

  it("`span(from, to)` maps scene-absolute seconds to 0-1", () => {
    const t = s(0.05, { all: "100%" });
    expect(t.span("0s", "1s")).toBeCloseTo(0.5, 5);
    expect(s(0, { all: "100%" }).span("0s", "1s")).toBe(0);
    expect(s(0.1, { all: "100%" }).span("0s", "1s")).toBe(1);
  });

  it("`transition(from, to, easing)` eases span progress", () => {
    const t = s(0.05, { all: "100%" });
    const raw = t.span("0s", "1s");
    const eased = t.transition("0s", "1s", "easeOutCubic");
    expect(eased).toBeGreaterThan(raw);
    expect(t.transition("0s", "1s")).toBeCloseTo(raw, 5);
  });

  it("`inSpan(from, to)` is true only inside the window", () => {
    expect(s(0, { all: "100%" }).inSpan("0s", "1s")).toBe(false);
    expect(s(0.05, { all: "100%" }).inSpan("0s", "1s")).toBe(true);
    expect(s(0.1, { all: "100%" }).inSpan("0s", "1s")).toBe(false);
  });

  it("accepts seconds strings", () => {
    const t = s(0.5, { enter: "2s", hold: "6s", exit: "2s" });
    expect(t.active).toBe("hold");
  });

  it("accepts milliseconds strings", () => {
    const t = s(0.5, { enter: "2000ms", hold: "6000ms", exit: "2000ms" });
    expect(t.active).toBe("hold");
  });

  it("keeps overlapping second windows for acts and cues", () => {
    const duration = 12.6;
    const at = (seconds: number) => createDirector(
      { timeline: makeTimeline(seconds / duration, duration) },
      { acts: { title: [0, 3], happy: [0.8, duration] }, cues: { hop: [1, 1.45] } },
    );
    const early = at(1.2);
    const phases = early.phases as unknown as { length: number } & Record<string, { name: string; kind?: string; startSec: number; endSec: number }>;
    expect(early.active).toBe("title");
    expect(phases.title?.kind).toBe("act");
    expect(phases.hop?.kind).toBe("cue");
    expect(phases.hop?.startSec).toBeCloseTo(1, 5);
    expect(phases.happy?.startSec).toBeCloseTo(0.8, 5);
    expect(Array.from({ length: phases.length }, (_, index) => phases[index]?.name)).toEqual(["title", "happy", "hop"]);
    expect(at(1).span("hop", "outCubic")).toBe(0);
    expect(at(1.45).span("hop", "outCubic")).toBe(1);
    const raw = (1.225 - 1) / 0.45;
    expect(at(1.225).span([1, 1.45])).toBeCloseTo(raw, 5);
    expect(at(1.225).span([1, 1.45], "outCubic")).toBeGreaterThan(raw);
    expect(at(6.3).tween({ from: 0, to: 10, ease: "linear", during: [0, duration] })).toBeCloseTo(5, 4);
  });
});

describe("director — probes", () => {
  it("exposes progress and seconds", () => {
    const t = s(0.3);
    expect(t.progress).toBe(0.3);
    expect(t.seconds).toBeCloseTo(3, 5);
  });

  it("computes active phase", () => {
    const t = s(0.1);
    expect(t.active).toBe("enter");
    expect(s(0.5).active).toBe("hold");
    expect(s(0.9).active).toBe("exit");
  });

  it("returns 'idle' in the silent remainder", () => {
    const t = s(0.6, { enter: "10%", hold: "40%" });
    expect(t.active).toBe("idle");
  });

  it("snaps to last phase at sp=1", () => {
    expect(s(1).active).toBe("exit");
  });

  it("within() maps 0..1 inside a phase", () => {
    const t = s(0.075, { enter: "15%", hold: "70%", exit: "15%" });
    expect(t.in("enter")).toBeCloseTo(0.5, 5);
    expect(t.in("hold")).toBe(0);
    expect(t.in("exit")).toBe(0);
  });

  it("within() throws on unknown phase", () => {
    const t = s(0.5);
    expect(() => t.in("bogus" as never)).toThrow(/unknown phase/i);
  });
});

describe("director — motion enter/exit", () => {
  it("opacity 0 at sp=0 (fully entering)", () => {
    const t = s(0);
    const m = t.motion();
    expect(m.opacity).toBeCloseTo(0, 5);
    expect(m.enter).toBeCloseTo(0, 5);
    expect(m.exit).toBe(0);
    expect(m.visible).toBe(false);
    expect(m.phase).toBe("before");
  });

  it("opacity 1 at steady state (mid hold)", () => {
    const t = s(0.5);
    const m = t.motion();
    expect(m.opacity).toBeCloseTo(1, 3);
    expect(m.enter).toBe(1);
    expect(m.exit).toBe(0);
    expect(m.phase).toBe("steady");
  });

  it("last act holds by default (opacity 1 at sp=1)", () => {
    const t = s(1);
    const m = t.motion();
    expect(m.opacity).toBeCloseTo(1, 3);
    expect(m.exit).toBe(0);
    expect(m.phase).toBe("steady");
  });

  it("exit: true restores a fade through the last phase", () => {
    const t = s(1);
    const m = t.motion({ exit: true });
    expect(m.opacity).toBeCloseTo(0, 3);
    expect(m.exit).toBe(1);
    expect(m.phase).toBe("after");
  });

  it("exit=false holds through the exit phase", () => {
    const t = s(1);
    const m = t.motion({ exit: false });
    expect(m.opacity).toBeCloseTo(1, 3);
    expect(m.exit).toBe(0);
    expect(m.phase).toBe("steady");
  });

  it("during the last phase holds", () => {
    const t = s(1);
    const m = t.motion({ during: "exit" });
    expect(m.opacity).toBeCloseTo(1, 3);
    expect(m.exit).toBe(0);
  });

  it("during a non-terminal phase still auto-exits", () => {
    const t = s(1);
    const m = t.motion({ during: "enter" });
    expect(m.exit).toBe(1);
    expect(m.opacity).toBeCloseTo(0, 3);
  });

  it("honours the `during` phase", () => {
    const before = s(0.1).motion({ during: "hold" });
    const inside = s(0.5).motion({ during: "hold" });
    expect(before.enter).toBeCloseTo(0, 5);
    expect(inside.enter).toBeGreaterThan(0.3);
  });

  it("`at` as fraction staggers the enter window", () => {
    const phases = { enter: "20%", hold: "60%", exit: "20%" };
    const early = s(0.1, phases).motion({ y: 20, at: "0%" });
    const late = s(0.1, phases).motion({ y: 20, at: "80%" });
    expect(early.enter).toBeGreaterThan(late.enter);
  });

  it("`at` as seconds string staggers the enter window", () => {
    const phases = { enter: "2s", hold: "6s", exit: "2s" };
    const early = s(0.1, phases).motion({ y: 20, at: "0s" });
    const late = s(0.1, phases).motion({ y: 20, at: "1.6s" });
    expect(early.enter).toBeGreaterThan(late.enter);
  });

  it("`for` as seconds string controls animation duration", () => {
    const phases = { enter: "2s", hold: "6s", exit: "2s" };
    // At sp=0.05 (0.5s into 10s): for="2s" fills the whole enter phase → halfway
    const slow = s(0.05, phases).motion({ for: "2s" });
    // for="0.1s" completes in 0.1s → already fully entered at sp=0.05
    const fast = s(0.05, phases).motion({ for: "0.1s" });
    expect(fast.enter).toBeGreaterThan(slow.enter);
  });

  it("`window` overrides phase-based timing for enter", () => {
    const t = s(0.5);
    const m = t.motion({ window: [0, 1] });
    expect(m.enter).toBeGreaterThan(0.4);
    expect(m.enter).toBeLessThan(1);
  });

  it("exit pose defaults to mirror of enter start", () => {
    const t = s(1);
    const m = t.motion({ y: 30, exit: true });
    expect(m.transform).toContain("translateY(-30px)");
  });

  it("exit pose can be overridden per axis", () => {
    const t = s(1);
    const m = t.motion({ y: 30, exit: { y: -80 } });
    expect(m.transform).toContain("translateY(-80px)");
  });

  it("no exit when the layout has a single phase", () => {
    const t = s(1, { all: "100%" });
    const m = t.motion();
    expect(m.exit).toBe(0);
    expect(m.opacity).toBeCloseTo(1, 3);
  });

  it("exposes structured numeric values on MotionResult", () => {
    const t = s(0.5);
    const m = t.motion();
    expect(typeof m.x).toBe("number");
    expect(typeof m.y).toBe("number");
    expect(typeof m.scale).toBe("number");
    expect(typeof m.rotate).toBe("number");
    expect(typeof m.blur).toBe("number");
  });

  it("builds a ready-to-use style string with opacity", () => {
    const t = s(0.5);
    const m = t.motion({ y: 20 });
    expect(m.style).toMatch(/opacity:/);
    expect(m.transform).toBe("");
  });

  it("custom easing function works", () => {
    // Use full phase enter so easing midpoints differ
    const t = s(0.075, { enter: "15%", hold: "70%", exit: "15%" });
    const linear = t.motion({ easing: (x) => x, for: "100%" });
    const ease = t.motion({ easing: "easeOutCubic", for: "100%" });
    expect(ease.enter).toBeGreaterThan(linear.enter);
  });

  it("spring object easing works", () => {
    const t = s(0.5);
    const m = t.motion({ easing: { stiffness: 200, damping: 20 } });
    expect(m.enter).toBeGreaterThan(0);
    expect(m.enter).toBeLessThanOrEqual(1.5); // may overshoot
  });

  it("named spring easing works", () => {
    const t = s(0.5);
    const m = t.motion({ easing: "playful", for: "100%" });
    expect(m.enter).toBeGreaterThan(0);
  });

  it("semantic enter/exit aliases work", () => {
    const mid = s(0.05, { enter: "2s", hold: "6s", exit: "2s" }).motion({
      for: "2s",
      easing: "enter",
    });
    const linear = s(0.05, { enter: "2s", hold: "6s", exit: "2s" }).motion({
      for: "2s",
      easing: (x) => x,
    });
    expect(mid.enter).toBeGreaterThan(linear.enter);
  });

  it("omakase: default enter completes faster than full enter phase", () => {
    // 10s scene, enter 15% = 1.5s; default cap 375ms → fully entered early in enter
    const early = s(0.05).motion(); // 0.5s into 10s — past 375ms cap
    expect(early.enter).toBe(1);
    const start = s(0.01).motion(); // 0.1s — still entering
    expect(start.enter).toBeGreaterThan(0);
    expect(start.enter).toBeLessThan(1);
  });

  it("omakase: auto exit finishes before end of exit phase", () => {
    // exit phase 85%–100%; 75% of that → exit window ends at 96.25%
    const almostDone = s(0.97).motion({ for: "100%", exit: true });
    expect(almostDone.exit).toBe(1);
    // Early in exit phase, still exiting
    const earlyExit = s(0.88).motion({ for: "100%", exit: true });
    expect(earlyExit.exit).toBeGreaterThan(0);
    expect(earlyExit.exit).toBeLessThan(1);
  });

  it("tone sets default pose", () => {
    const t = createDirector(
      { timeline: makeTimeline(0.5), fps: 30 },
      undefined,
      { tone: "social" },
    );
    const m = t.motion({ for: "100%" });
    // fully entered in hold — y should be 0
    expect(m.y).toBeCloseTo(0, 3);
    // at start, social y is 32
    const start = createDirector(
      { timeline: makeTimeline(0), fps: 30 },
      undefined,
      { tone: "social" },
    ).motion({ for: "100%" });
    expect(start.y).toBeCloseTo(32, 3);
  });

  it("default y is 24", () => {
    const m = s(0).motion({ for: "100%" });
    expect(m.y).toBeCloseTo(24, 3);
  });

  it("all 31 EasingName values resolve without error", () => {
    const names = [
      "linear", "easeInQuad", "easeOutQuad", "easeInOutQuad",
      "easeInSine", "easeOutSine", "easeInOutSine",
      "easeInCubic", "easeOutCubic", "easeInOutCubic",
      "easeInQuart", "easeOutQuart", "easeInOutQuart",
      "easeInQuint", "easeOutQuint", "easeInOutQuint",
      "easeInExpo", "easeOutExpo", "easeInOutExpo",
      "easeInCirc", "easeOutCirc", "easeInOutCirc",
      "easeInBack", "easeOutBack", "easeInOutBack",
      "easeInElastic", "easeOutElastic", "easeInOutElastic",
      "easeInBounce", "easeOutBounce", "easeInOutBounce",
    ] as const;
    for (const name of names) {
      expect(() => s(0.5).motion({ easing: name })).not.toThrow();
    }
  });

  it("rejects unknown easing names", () => {
    expect(() => s(0.5).motion({ easing: "bogus" as never })).toThrow();
  });
});

describe("director — tween", () => {
  it("scopes scalar interpolation to a phase", () => {
    const phases = { enter: "20%", hold: "60%", exit: "20%" };
    expect(s(0, phases).tween(0, 100, { during: "enter" })).toBeCloseTo(0, 5);
    expect(s(0.2, phases).tween(0, 100, { during: "enter" })).toBeCloseTo(100, 5);
    expect(s(0.1, phases).tween(0, 100, { during: "enter" })).toBeGreaterThan(50);
  });

  it("respects `at` fraction offset inside the phase", () => {
    const early = s(0.05, { enter: "20%", hold: "80%" }).tween(0, 1, {
      during: "enter", at: "0%",
    });
    const late = s(0.05, { enter: "20%", hold: "80%" }).tween(0, 1, {
      during: "enter", at: "80%",
    });
    expect(early).toBeGreaterThan(late);
  });

  it("respects `for` seconds string", () => {
    const v = s(0.05, { enter: "2s", hold: "8s" }).tween(0, 100, {
      during: "enter", for: "0.5s",
    });
    // 0.5s window out of 2s enter → at sp=0.05 (0.5s) we're at the end of the window
    expect(v).toBeGreaterThan(90);
  });

  it("linear pattern", () => {
    const v = s(0.1, { enter: "20%", hold: "80%" }).tween(0, 100, {
      during: "enter", pattern: "linear",
    });
    expect(v).toBeCloseTo(50, 3);
  });

  it("sine pattern peaks at midpoint", () => {
    const phases = { enter: "20%", hold: "80%" };
    const mid = s(0.1, phases).tween(0, 100, { during: "enter", pattern: "sine" });
    expect(mid).toBeCloseTo(100, 3);
    const early = s(0.01, phases).tween(0, 100, { during: "enter", pattern: "sine" });
    expect(early).toBeLessThan(mid);
  });
});

describe("director — value", () => {
  it("passes through the value unchanged", () => {
    const t = s(0.5);
    const v = t.value(42, {});
    expect(v.current).toBe(42);
    expect(v.opacity).toBe(1);
  });

  it("fades opacity during fadeOn phase", () => {
    const phases = { enter: "10%", hold: "80%", exit: "10%" };
    const before = s(0.5, phases).value(0.7, { fadeOn: "exit" });
    const mid = s(0.95, phases).value(0.7, { fadeOn: "exit" });
    expect(before.opacity).toBe(1);
    expect(mid.opacity).toBeCloseTo(0.5, 1);
  });

  it("restricts visibility to `during` phases", () => {
    const phases = { a: "30%", b: "40%", c: "30%" };
    const inA = s(0.1, phases).value("x", { during: "b" });
    const inB = s(0.5, phases).value("x", { during: "b" });
    expect(inA.opacity).toBe(0);
    expect(inB.opacity).toBe(1);
  });

  it("accepts array of phases for fadeOn / during", () => {
    const phases = { a: "30%", b: "40%", c: "30%" };
    const inA = s(0.1, phases).value("x", { during: ["a", "b"] });
    const inC = s(0.8, phases).value("x", { during: ["a", "b"] });
    expect(inA.opacity).toBe(1);
    expect(inC.opacity).toBe(0);
  });
});

describe("director — mergeMotion()", () => {
  it("merges two motion results, last-wins per property", () => {
    const a = s(0.5).motion({ y: 20 });
    const b = { y: 40 };
    const merged = mergeMotion(a, b);
    expect(merged.y).toBe(40);
    expect(merged.opacity).toBe(a.opacity); // from a
  });

  it("rebuilds transform from merged values", () => {
    const a = s(0.5).motion();
    const merged = mergeMotion(a, { scale: 1.05 });
    expect(merged.transform).toContain("scale(1.05)");
    expect(merged.style).toMatch(/opacity:/);
  });

  it("visible flag carries through", () => {
    const m = s(0).motion(); // not yet entered
    const merged = mergeMotion(m, { scale: 1 });
    expect(merged.visible).toBe(false);
  });
});

describe("director — real migration samples", () => {
  it("stats-card pattern: y motion with stagger in enter (fraction at)", () => {
    const t = s(0.03, { enter: "30%", hold: "45%", exit: "25%" });
    const value = t.motion({ y: 15, at: "15%" });
    // sp 0.03 < (0.3 × 0.15 = 0.045), still before the staggered start → near-zero enter
    expect(value.enter).toBeLessThan(0.05);
  });

  it("stats-card pattern: y motion with stagger in enter (seconds at)", () => {
    // enter is 3s (30% of 10s). at "0.45s" = 15% into enter (same as 0.15 fraction)
    const t = s(0.03, { enter: "30%", hold: "45%", exit: "25%" });
    const value = t.motion({ y: 15, at: "0.45s" });
    expect(value.enter).toBeLessThan(0.05);
  });

  it("speaker window pattern: window timing", () => {
    const t = s(0.04, { enter: "8%", hold: "83%", exit: "9%" });
    const photo = t.motion({ window: [0, 0.08] });
    expect(photo.enter).toBeGreaterThan(0.1);
    expect(photo.exit).toBe(0);
  });

  it("list stagger: 5-item iteration via at = i/n", () => {
    const t = s(0.05, { enter: "20%", hold: "60%", exit: "20%" });
    const opacities = [0, 1, 2, 3, 4].map((i) =>
      t.motion({ at: `${(i / 5) * 100}%`, easing: "easeOutElastic" }).opacity,
    );
    for (let i = 0; i < opacities.length - 1; i++) {
      expect(opacities[i]!).toBeGreaterThanOrEqual(opacities[i + 1]!);
    }
  });
});

describe("director.clip", () => {
  it("clip({ during }) is active only inside the named phase", () => {
    const t = s(0.05, { hook: "2s", demo: "6s", outro: "2s" });
    const hook = t.clip({ during: "hook" });
    expect(hook.active).toBe(true);
    expect(hook.progress).toBeCloseTo(0.25, 5);

    const tDemo = s(0.5, { hook: "2s", demo: "6s", outro: "2s" });
    expect(tDemo.clip({ during: "hook" }).active).toBe(false);
    expect(tDemo.clip({ during: "demo" }).active).toBe(true);
  });

  it("rejects unitless numeric clip offsets", () => {
    const t = s(0, { hook: "2s", demo: "3s" });
    expect(() => t.clip({ from: 0.2 as unknown as string, duration: "1s" })).toThrow(
      /must be strings with units/,
    );
  });

  it("clip({ from, duration }) resolves relative to scene window", () => {
    const t = s(0.15, { all: "100%" });
    const clip = t.clip({ from: "1s", duration: "2s" });
    expect(clip.active).toBe(true);
    expect(clip.progress).toBeCloseTo(0.25, 5);
    expect(clip.seconds).toBeCloseTo(0.5, 5);
  });

  it("nested clip.director() uses local enter/hold/exit", () => {
    const t = s(0.05, { hook: "2s", demo: "6s", outro: "2s" });
    const hook = t.clip({ during: "hook" });
    const local = hook.director({ enter: "50%", hold: "50%" });
    expect(local.active).toBe("enter");
    const m = local.motion({ for: "100%" });
    expect(m.opacity).toBeGreaterThan(0);
    expect(m.opacity).toBeLessThan(1);
  });

  it("nested clip inside parent clip", () => {
    const t = s(0.35, { all: "100%" });
    const outer = t.clip({ from: "2s", duration: "4s" });
    const inner = outer.clip({ from: "1s", duration: "1s" });
    expect(outer.active).toBe(true);
    expect(inner.active).toBe(true);
    expect(inner.progress).toBeCloseTo(0.5, 5);
  });
});

describe("director — beats()", () => {
  const phases = { hook: "20%", app: "60%", cta: "20%" };

  it("returns settled name/local inside a beat", () => {
    // app is 0.2–0.8; three beats; mid of first beat ≈ 0.3 scene
    const beat = s(0.3, phases).beats({
      during: "app",
      of: ["board", "handoff", "insights"] as const,
      cross: "8%",
    });
    expect(beat.crossing).toBe(false);
    if (beat.crossing) throw new Error("expected settled");
    expect(beat.name).toBe("board");
    expect(beat.local).toBeGreaterThan(0.4);
    expect(beat.local).toBeLessThan(0.6);
    expect(beat.index).toBe(0);
  });

  it("cross is the exit of a beat", () => {
    // first beat of app occupies 0.2–0.4; last 8% of that beat starts at 0.384
    const beat = s(0.392, phases).beats({
      during: "app",
      of: ["board", "handoff", "insights"] as const,
      cross: "8%",
    });
    expect(beat.crossing).toBe(true);
    if (!beat.crossing) throw new Error("expected crossing");
    expect(beat.from).toBe("board");
    expect(beat.to).toBe("handoff");
    expect(beat.mix).toBeGreaterThan(0);
    expect(beat.mix).toBeLessThan(1);
    expect(beat.index).toBe(0);
  });

  it("does not expose a pageFrac field", () => {
    const beat = s(0.5, phases).beats({
      during: "app",
      of: ["board", "handoff", "insights"],
    });
    expect("pageFrac" in beat).toBe(false);
  });

  it("rejects an empty beat list", () => {
    expect(() => s(0.5, phases).beats({ of: [] })).toThrow(/at least one beat/);
  });

  it("does not cross out of the last beat", () => {
    const beat = s(0.79, phases).beats({
      during: "app",
      of: ["board", "handoff", "insights"] as const,
      cross: "8%",
    });
    expect(beat.crossing).toBe(false);
    if (beat.crossing) throw new Error("expected settled");
    expect(beat.name).toBe("insights");
  });

  it("resolves cue/phase names ending in s, ms, or % without treating them as time literals", () => {
    const d = createDirector(
      {
        timeline: {
          progress: 0.5,
          seconds: 5,
          durationSeconds: 10,
          frame: 150,
          totalFrames: 300,
          fps: 30,
        },
      },
      {
        acts: { intro: [0, 4], status: [4, 10] },
        cues: { axis: [2, 6], items: [4, 8] },
      },
    );
    expect(d.span("axis", "linear")).toBeCloseTo(0.75, 5);
    expect(d.span("axis", "easeOutCubic")).toBeGreaterThan(0.75);
    expect(d.span("items", "linear")).toBeCloseTo(0.25, 5);
    expect(d.span("status", "linear")).toBeCloseTo(1 / 6, 5);
    expect(d.span("0s", "10s", "linear")).toBeCloseTo(0.5, 5);
    expect(d.span("2000ms", "6000ms", "linear")).toBeCloseTo(0.75, 5);
  });
});
