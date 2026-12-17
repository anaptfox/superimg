import { describe, expect, it } from "vitest";
import {
  parameters,
  timeline,
  type ParameterGraph,
  type StoryTimeline,
  type TimelineDuration,
} from "./story-timeline.js";

const storyLayout = {
  eye: "3s",
  reveal: "8s",
  freeze: "9s",
  dive: "2.5s",
  beneath: "8s",
  return: "11.5s",
} as const satisfies Record<string, TimelineDuration>;

describe("timeline", () => {
  it("computes frame-exact spans, metadata, and frozen collections", () => {
    const story = timeline(24, storyLayout);

    expect(story.fps).toBe(24);
    expect(story.total).toBe(1008);
    expect(story.duration).toBe(42);
    expect(story.phases).toEqual([
      "eye",
      "reveal",
      "freeze",
      "dive",
      "beneath",
      "return",
    ]);
    expect(story.layout).toEqual(storyLayout);
    expect(Object.isFrozen(story)).toBe(true);
    expect(Object.isFrozen(story.layout)).toBe(true);
    expect(Object.isFrozen(story.phases)).toBe(true);
    expect(Object.isFrozen(story.range("freeze"))).toBe(true);

    expect(story.range("eye")).toEqual({ from: 0, until: 72 });
    expect(story.range("reveal")).toEqual({ from: 72, until: 264 });
    expect(story.range("freeze")).toEqual({ from: 264, until: 480 });
    expect(story.range("dive")).toEqual({ from: 480, until: 540 });
    expect(story.range("beneath")).toEqual({ from: 540, until: 732 });
    expect(story.range("return")).toEqual({ from: 732, until: 1008 });
  });

  it("quantizes cumulative boundaries once so fractional durations do not drift", () => {
    const tiny = timeline(24, { a: "0.1s", b: "0.1s", c: "0.1s", d: "0.1s" });
    expect(tiny.total).toBe(10);
    expect(tiny.range("a")).toEqual({ from: 0, until: 2 });
    expect(tiny.range("b")).toEqual({ from: 2, until: 5 });
    expect(tiny.range("c")).toEqual({ from: 5, until: 7 });
    expect(tiny.range("d")).toEqual({ from: 7, until: 10 });
  });

  it("supports mixed frame and second durations", () => {
    const mixed = timeline(30, { intro: "15f", main: "1.5s", outro: "10f" });
    expect(mixed.range("intro")).toEqual({ from: 0, until: 15 });
    expect(mixed.range("main")).toEqual({ from: 15, until: 60 });
    expect(mixed.range("outro")).toEqual({ from: 60, until: 70 });
    expect(mixed.total).toBe(70);
  });

  it("validates fps, layout, phase names, and frame spans", () => {
    expect(() => timeline(0, { a: "3f" })).toThrow(RangeError);
    expect(() => timeline(-24, { a: "3f" })).toThrow(RangeError);
    expect(() => timeline(Number.NaN, { a: "3f" })).toThrow(RangeError);
    expect(() => timeline(Number.POSITIVE_INFINITY, { a: "3f" })).toThrow(
      RangeError,
    );
    expect(() => timeline(24, {})).toThrow(RangeError);
    expect(() => timeline(24, { "": "3f" })).toThrow(RangeError);
    expect(() => timeline(24, { "   ": "3f" })).toThrow(RangeError);
    expect(() => timeline(24, { "0": "3f" })).toThrow(RangeError);
    expect(() => timeline(24, { "42": "3f" })).toThrow(RangeError);
    expect(() => timeline(24, { a: "0.001s" })).toThrow(RangeError);
    expect(() => timeline(24, { a: "0f" })).toThrow(RangeError);
    expect(() => timeline(24, { a: "0s" })).toThrow(RangeError);
    expect(() => timeline(24, { a: "1.5f" })).toThrow(RangeError);
    expect(() =>
      timeline(24, { a: "50%" as unknown as TimelineDuration }),
    ).toThrow(RangeError);
    expect(() =>
      timeline(24, { a: "-5f" as unknown as TimelineDuration }),
    ).toThrow(RangeError);
    expect(() =>
      timeline(24, { a: "10ms" as unknown as TimelineDuration }),
    ).toThrow(RangeError);
    expect(() =>
      timeline(24, { a: "9007199254740992f" as TimelineDuration }),
    ).toThrow(RangeError);
  });

  it("handles range() with includeResume and rejects final phase resume", () => {
    const story = timeline(24, storyLayout);
    expect(story.range("freeze", { includeResume: true })).toEqual({
      from: 264,
      until: 481,
    });
    expect(Object.isFrozen(story.range("freeze", { includeResume: true }))).toBe(
      true,
    );
    expect(() => story.range("return", { includeResume: true })).toThrow(
      RangeError,
    );
    expect(() => story.range("missing" as "eye")).toThrow(RangeError);
  });

  it("computes inclusive span() ranges and validates ordering and resume", () => {
    const story = timeline(24, storyLayout);

    expect(story.span("freeze", "freeze")).toEqual(story.range("freeze"));
    expect(story.span("reveal", "dive")).toEqual({ from: 72, until: 540 });
    expect(story.span("eye", "return")).toEqual({ from: 0, until: 1008 });
    expect(story.span("reveal", "dive", { includeResume: true })).toEqual({
      from: 72,
      until: 541,
    });
    expect(Object.isFrozen(story.span("reveal", "dive"))).toBe(true);

    expect(() => story.span("dive", "reveal")).toThrow(RangeError);
    expect(() =>
      story.span("dive", "reveal", { includeResume: true }),
    ).toThrow(RangeError);
    expect(() =>
      story.span("beneath", "return", { includeResume: true }),
    ).toThrow(RangeError);
    expect(() => story.span("missing" as "eye", "reveal")).toThrow(RangeError);
    expect(() => story.span("eye", "missing" as "eye")).toThrow(RangeError);
  });

  it("samples phase boundaries and local progress with at()", () => {
    const revised = timeline(24, storyLayout).edit({ freeze: "12s" });

    for (const [frame, expectedName] of [
      [263, "reveal"],
      [264, "freeze"],
      [551, "freeze"],
      [552, "dive"],
      [612, "beneath"],
      [804, "return"],
    ] as const) {
      expect(revised.at(frame).name).toBe(expectedName);
    }

    expect(revised.at(264)).toEqual({
      name: "freeze",
      frame: 264,
      localFrame: 0,
      localSeconds: 0,
      elapsed: 0,
    });

    const midDive = revised.at(552 + 30);
    expect(midDive).toEqual({
      name: "dive",
      frame: 582,
      localFrame: 30,
      localSeconds: 1.25,
      elapsed: 0.5,
    });

    expect(() => revised.at(-1)).toThrow(RangeError);
    expect(() => revised.at(revised.total)).toThrow(RangeError);
    expect(() => revised.at(1.5)).toThrow(RangeError);
    expect(() => revised.at(Number.NaN)).toThrow(RangeError);
  });

  it("pauses derived clock during specified phases and deduplicates pause list", () => {
    const revised = timeline(24, storyLayout).edit({ freeze: "12s" });

    expect(revised.clock(264)).toEqual({ frame: 264, seconds: 11 });

    const water = (frame: number) =>
      revised.clock(frame, { pause: ["freeze", "beneath"] }).frame;

    expect(
      [263, 264, 551, 552, 553, 612, 803, 804, 805].map(water),
    ).toEqual([263, 264, 264, 264, 265, 324, 324, 324, 325]);

    expect(revised.clock(552, { pause: ["freeze", "freeze"] })).toEqual({
      frame: 264,
      seconds: 11,
    });

    expect(() =>
      revised.clock(0, { pause: ["unknown" as "freeze"] }),
    ).toThrow(RangeError);
    expect(() => revised.clock(revised.total)).toThrow(RangeError);
  });

  it("resolves cue() offsets in frames, seconds, and percentages and rejects >= until", () => {
    const story = timeline(24, storyLayout);

    expect(story.cue("eye", "0f")).toBe(0);
    expect(story.cue("eye", "12f")).toBe(12);
    expect(story.cue("eye", "1.5s")).toBe(36);
    expect(story.cue("eye", "50%")).toBe(36);
    expect(story.cue("freeze", "0%")).toBe(264);

    expect(() => story.cue("eye", "100%")).toThrow(RangeError);
    expect(() => story.cue("eye", "72f")).toThrow(RangeError);
    expect(() => story.cue("eye", "3s")).toThrow(RangeError);
    expect(() => story.cue("eye", "110%")).toThrow(RangeError);
    expect(() => story.cue("missing" as "eye", "0f")).toThrow(RangeError);
  });

  it("maps frames proportionally across edited timelines and custom fps sources", () => {
    const story = timeline(24, storyLayout);
    const revised = story.edit({ freeze: "12s" });

    expect(revised.mapTo(story, 440)).toEqual({ seconds: 16.5, sample: 396 });
    expect(revised.mapTo(story, 552)).toEqual({ seconds: 20, sample: 480 });

    const audioSource = {
      fps: 48000,
      range(name: keyof typeof storyLayout) {
        const r = story.range(name);
        return { from: r.from * 2000, until: r.until * 2000 };
      },
    };
    expect(revised.mapTo(audioSource, 552)).toEqual({
      sample: 480 * 2000,
      seconds: 20,
    });

    expect(() =>
      revised.mapTo({ fps: 0, range: story.range }, 0),
    ).toThrow(RangeError);
    expect(() => revised.mapTo(story, -1)).toThrow(RangeError);
  });

  it("produces an independent timeline via edit() without mutating the original", () => {
    const story: StoryTimeline<keyof typeof storyLayout> = timeline(
      24,
      storyLayout,
    );
    const lead = story.edit({ reveal: "11s" });

    expect(story.range("freeze")).toEqual({ from: 264, until: 480 });
    expect(lead.range("freeze")).toEqual({ from: 336, until: 552 });
    expect(lead.total).toBe(story.total + 72);

    expect(() =>
      story.edit({ oops: "1f" } as Partial<
        Record<keyof typeof storyLayout, TimelineDuration>
      >),
    ).toThrow(RangeError);
  });
});

describe("parameters", () => {
  it("propagates updates, short-circuits equal derived values, and skips unrelated branches", () => {
    const story = timeline(24, storyLayout);
    const p: ParameterGraph<"lead" | "hold" | "ink"> = parameters({
      lead: 192,
      hold: 216,
      ink: 31,
    });

    p.derive("start", ["lead"], (lead) => 72 + lead);
    p.derive("resume", ["start", "hold"], (start, hold) => start + hold);
    p.derive(
      "poster",
      ["start", "hold"],
      (start, hold) => start + Math.round((hold * 132) / 216),
    );
    p.derive("reviewUntil", ["resume"], (resume) => resume + 1);
    p.derive("splash", ["resume"], (resume) => resume + 36);
    p.derive("title", ["resume"], (resume) => resume + 448);
    p.derive("end", ["resume"], (resume) => resume + 528);
    p.derive("grid", ["ink"], (ink) => ink);
    p.derive("scoreNeedsEdit", ["end"], (end) => Number(end !== story.total));

    expect(p.get("start")).toBe(264);
    expect(p.get("resume")).toBe(480);
    expect(p.get("end")).toBe(1008);
    expect(p.get("scoreNeedsEdit")).toBe(0);

    const edit = p.update({ hold: 288 });
    expect(edit.values["resume"]).toBe(552);
    expect(edit.values["poster"]).toBe(440);
    expect(edit.values["reviewUntil"]).toBe(553);
    expect(edit.values["splash"]).toBe(588);
    expect(edit.values["title"]).toBe(1000);
    expect(edit.values["end"]).toBe(1080);
    expect(edit.values["scoreNeedsEdit"]).toBe(1);
    expect(edit.evaluated).not.toContain("grid");
    expect(edit.changed).toContain("hold");
    expect(edit.changed).toContain("resume");

    // Identical update evaluates nothing.
    const noop = p.update({ hold: 288 });
    expect(noop.changed).toEqual([]);
    expect(noop.evaluated).toEqual([]);

    // Compensating update: start increases by 72 and hold decreases by 72,
    // so resume stays 552 and downstream nodes of resume are NOT evaluated.
    const combined = p.update({ hold: 216, lead: 264 });
    expect(combined.values["start"]).toBe(336);
    expect(combined.values["resume"]).toBe(552);
    expect(combined.values["poster"]).toBe(468);
    expect(combined.evaluated).toContain("resume");
    expect(combined.changed).not.toContain("resume");
    expect(combined.evaluated).not.toContain("end");
    expect(combined.evaluated).not.toContain("title");
    expect(combined.evaluated).not.toContain("splash");
  });

  it("enforces strict finite checks, rejects duplicates/unknowns, and rolls back atomically on error", () => {
    expect(() => parameters({ a: Number.NaN })).toThrow(RangeError);
    expect(() => parameters({ a: Number.POSITIVE_INFINITY })).toThrow(
      RangeError,
    );
    expect(() => parameters({ a: Number.NEGATIVE_INFINITY })).toThrow(
      RangeError,
    );

    const p = parameters({ a: 10, b: 2 });
    const deps = ["a", "b"];
    p.derive("ratio", deps, (a, b) => a / b);
    // Mutating caller's dependency array must not affect the graph.
    deps.push("nonexistent");

    expect(p.get("ratio")).toBe(5);
    expect(() => p.get("missing")).toThrow();
    expect(() => p.derive("a", [], () => 1)).toThrow();
    expect(() => p.derive("ratio", [], () => 1)).toThrow();
    expect(() => p.derive("badDep", ["missing"], (x) => x)).toThrow();
    expect(() => p.derive("badVal", ["a"], () => Number.NaN)).toThrow(
      RangeError,
    );
    expect(() =>
      p.derive("infVal", ["a"], () => Number.POSITIVE_INFINITY),
    ).toThrow(RangeError);

    // Unknown input in patch rolls back prior valid keys in the same patch.
    expect(() =>
      p.update({ a: 99, unknown: 4 } as Partial<Record<"a" | "b", number>>),
    ).toThrow();
    expect(p.get("a")).toBe(10);
    expect(p.get("ratio")).toBe(5);

    // Non-finite input in patch rolls back atomically.
    expect(() => p.update({ a: 20, b: Number.NaN })).toThrow(RangeError);
    expect(p.get("a")).toBe(10);
    expect(p.get("b")).toBe(2);

    // Derived value becoming non-finite (10 / 0 = Infinity) rolls back atomically.
    expect(() => p.update({ b: 0 })).toThrow(RangeError);
    expect(p.get("b")).toBe(2);
    expect(p.get("ratio")).toBe(5);

    // Valid update still works cleanly afterwards.
    const ok = p.update({ a: 20 });
    expect(ok.values["ratio"]).toBe(10);
  });
});
