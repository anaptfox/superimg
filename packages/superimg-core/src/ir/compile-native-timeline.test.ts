import { describe, expect, it } from "vitest";
import { Frame, Text, Vector, vector, lowerDisplayList } from "@superimg/stdlib/tree";
import { compileNativeTimeline, evaluateNativeTimeline } from "./compile-native-timeline.js";

describe("compileNativeTimeline (Zero-JS)", () => {
  it("compiles structurally invariant motion into compact channels and evaluates identically", () => {
    const samples = Array.from({ length: 11 }, (_, i) => {
      const t = i * 0.1;
      const tree = Frame(
        { id: "root", width: 400, height: 240, fill: "#0f172a" },
        Frame({
          id: "pill",
          x: 20 + t * 200,
          y: 80,
          width: 100,
          height: 50,
          fill: "#38bdf8",
          radius: 12,
          opacity: 0.2 + t * 0.8,
        }),
        Vector(
          { viewBox: { x: 0, y: 0, width: 400, height: 240 } },
          vector.path({
            id: "arc",
            d: "M 40 200 Q 200 120 360 200",
            stroke: "#f59e0b",
            strokeWidth: 4,
            trimStart: 0,
            trimEnd: t,
          }),
        ),
      );
      return { time: t, frame: lowerDisplayList(tree, { width: 400, height: 240 }) };
    });

    const compiled = compileNativeTimeline(samples, { fps: 30, duration: 1.0 });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    // Linear motion should compress down to just 2 keyframes per animated channel!
    const xChan = compiled.timeline.channels.find((c) => c.opId === "pill" && c.property === "x");
    expect(xChan?.keyframes.length).toBe(2);

    const mid = evaluateNativeTimeline(compiled.timeline, 0.5);
    const pill = mid.ops.find((o) => o.id === "pill");
    const arc = mid.ops.find((o) => o.id === "arc");
    expect(pill?.bounds.x).toBeCloseTo(120, 2);
    expect(pill?.opacity).toBeCloseTo(0.6, 2);
    expect(arc?.kind === "path" ? arc.trimEnd : -1).toBeCloseTo(0.5, 2);
  });

  it("gracefully reports DYNAMIC_TOPOLOGY when op count changes across frames", () => {
    const f0 = lowerDisplayList(Frame({ width: 200, height: 100, fill: "#000" }), { width: 200, height: 100 });
    const f1 = lowerDisplayList(
      Frame({ width: 200, height: 100, fill: "#000" }, Frame({ id: "extra", width: 40, height: 40, fill: "#fff" })),
      { width: 200, height: 100 },
    );
    const compiled = compileNativeTimeline(
      [{ time: 0, frame: f0 }, { time: 1, frame: f1 }],
      { fps: 30, duration: 1 },
    );
    expect(compiled.ok).toBe(false);
    if (!compiled.ok) expect(compiled.reason).toBe("DYNAMIC_TOPOLOGY_COUNT");
  });
  function marker(x: number) {
    return lowerDisplayList(Frame(
      { id: "stage", width: 64, height: 16, fill: "#000000" },
      Frame({ id: "marker", x, width: 16, height: 16, fill: "#ff0000" }),
    ), { width: 64, height: 16 });
  }

  it("preserves every 60 Hz timestamp and subpixel value through serialization and seeking", () => {
    const samples = Array.from({ length: 601 }, (_, i) => {
      const p = (i % 61) / 60;
      const frame = marker(Math.round(48 * (1 - (1 - p) ** 3)));
      frame.ops[1]!.opacity = 0.9 + (i % 2) * 0.000012345;
      return { time: i / 60, frame };
    });
    const result = compileNativeTimeline(samples, { fps: 60, duration: samples.length / 60 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const timeline = JSON.parse(JSON.stringify(result.timeline));
    for (const { frame, time } of samples.reverse()) {
      const op = evaluateNativeTimeline(timeline, time).ops[1]!;
      expect(op.bounds.x).toBeCloseTo(frame.ops[1]!.bounds.x, 10);
      expect(op.opacity).toBe(frame.ops[1]!.opacity);
    }
  });

  it("translates text lines, baselines and inline runs with the parent frame", () => {
    const samples = [0, 1].map(time => ({
      time,
      frame: lowerDisplayList(Frame(
        { width: 300, height: 150 },
        Frame({ x: 30 * time, y: 15 * time, width: 200, height: 100 },
          Text({ id: "label", size: 20, runs: [{ text: "Launch", color: "#fff" }] }, "Launch")),
      ), { width: 300, height: 150 }),
    }));
    const result = compileNativeTimeline(samples, { fps: 30, duration: 1 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const expected = samples[1]!.frame;
    expect(expected.ops[0]).toMatchObject({ lines: [{ x: 30, y: 15, runs: [{ x: 30 }] }] });
    expect(evaluateNativeTimeline(result.timeline, 1)).toEqual(expected);
    expect(evaluateNativeTimeline(result.timeline, 0)).toEqual(samples[0]!.frame);
  });

  it("rejects changing fields outside the channel set, including a one-frame change", () => {
    const frame = marker(0);
    const changed = marker(1);
    changed.ops[1]!.clips = [{ x: 1, y: 0, width: 8, height: 8 }];
    const result = compileNativeTimeline([{ time: 0, frame }, { time: 0.5, frame: changed }, { time: 1, frame }],
      { fps: 2, duration: 1 });
    expect(result).toEqual({ ok: false, reason: expect.stringContaining("marker:clips") });
  });

  it("reports unsupported frame metadata and nested paint changes", () => {
    const frame = marker(0);
    const changed = marker(0);
    const compile = () => compileNativeTimeline([{ time: 0, frame }, { time: 1, frame: changed }],
      { fps: 30, duration: 1 });
    changed.anchors = [{ entity: "marker", name: "center", x: 8, y: 8 }];
    expect(compile()).toEqual({ ok: false, reason: expect.stringContaining("frame:anchors") });
    changed.anchors = [];
    const rect = changed.ops[1]!;
    if (rect.kind !== "rect") throw new Error("Expected rectangle");
    rect.stroke = { width: 1, color: "#ff0000" };
    const base = frame.ops[1]!;
    if (base.kind !== "rect") throw new Error("Expected rectangle");
    base.stroke = { width: 2, color: "#ff0000" };
    expect(compile()).toEqual({ ok: false, reason: expect.stringContaining("marker:stroke:width") });
  });

  it("retains authored color tokens at an interior keyframe", () => {
    const samples = ["#ff0000", "#00FF00", "#0000ff"].map((color, time) => {
      const frame = marker(0);
      const rect = frame.ops[1]!;
      if (rect.kind !== "rect") throw new Error("Expected rectangle");
      rect.fill = { kind: "solid", color };
      return { time, frame };
    });
    const result = compileNativeTimeline(samples, { fps: 1, duration: 3 });
    expect(result.ok).toBe(true);
    if (result.ok) expect(evaluateNativeTimeline(result.timeline, 1)).toEqual(samples[1]!.frame);
  });

  it("treats an absent matrix as identity when compiling motion", () => {
    const frame = marker(0);
    const moved = marker(0);
    moved.ops[1]!.matrix = { a: 1, b: 0, c: 0, d: 1, e: 10, f: 0 };
    const result = compileNativeTimeline([{ time: 1, frame: moved }, { time: 0, frame }], { fps: 2, duration: 1 });
    expect(result.ok).toBe(true);
    if (result.ok) expect(evaluateNativeTimeline(result.timeline, 1)).toEqual(moved);
  });

  it.each([NaN, Infinity, -1, 0, 2])("rejects invalid or duplicate timestamps (%s)", time => {
    const frame = marker(0);
    expect(compileNativeTimeline([{ time: 0, frame }, { time, frame }], { fps: 30, duration: 1 }))
      .toMatchObject({ ok: false, reason: "INVALID_SAMPLE_TIME" });
  });
});
