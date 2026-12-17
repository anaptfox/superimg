import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { discoverPreparedSignals } from "./prepared-signals.js";
import { evaluatePreparedExpression } from "./prepared-expression.js";

function fixture(path: string) {
  return readFileSync(new URL("../../../../" + path, import.meta.url), "utf8");
}

describe("numeric signal discovery", () => {
  it("extracts authored inputs, guarded state reads, and composed timeline math", () => {
    const source = fixture("examples/apple-swiftui-demo/scene/LaunchCard.media.ts");
    const signals = discoverPreparedSignals(source, ["speed"], ["ctaX", "ringGlow"]);
    const values = signals.map((expr) =>
      evaluatePreparedExpression(expr, {
        progress: 0.25,
        seconds: 2.75,
        "input:speed": 2,
        "state:ctaX": 51.9,
        "state:ringGlow": 0.7,
      }),
    );
    expect(values).toEqual(expect.arrayContaining([0.7 * 0.45, 1, 52, 0.75, 260]));
  });

  it("specializes fixed booleans without guessing missing inputs", () => {
    const source = fixture("packages/superimg-runtime-conformance/src/fixtures/pulse.media.ts");
    const evaluate = (fixed: Record<string, unknown>) =>
      discoverPreparedSignals(source, ["progress"], [], fixed).map((expr) =>
        evaluatePreparedExpression(expr, { progress: 0.5, "input:progress": 2 }),
      );
    expect(evaluate({ useInput: false })).toEqual([42]);
    expect(evaluate({ useInput: true })).toEqual([48]);
    expect(evaluate({})).toEqual([]);
  });

  it("skips dynamic calls, deduplicates signals and respects context aliases", () => {
    const source =
      "export default video({render: t => Frame({x: t.timeline.frame, y: t.timeline.frame, opacity: custom(t)})})";
    expect(discoverPreparedSignals(source, [], [])).toEqual([["frame"]]);
  });
});
