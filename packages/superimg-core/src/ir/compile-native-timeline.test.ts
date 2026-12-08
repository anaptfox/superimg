import { describe, expect, it } from "vitest";
import { Frame, Vector, vector, lowerDisplayList } from "@superimg/stdlib/tree";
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
});
