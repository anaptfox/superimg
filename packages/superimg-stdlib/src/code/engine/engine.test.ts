import { describe, expect, it } from "vitest";

import { isMediaElement } from "../../tree/h.js";
import { layoutTree } from "../../tree/layout.js";
import { Frame } from "../../tree/primitives.js";
import type { MediaElement } from "../../tree/node-types.js";
import { isStructuredCodeProps, type CodeLayout, type LexLine, type StructuredCodeProps } from "../types.js";
import {
  createCodeFromDiff,
  createCodeFromMarkdown,
  createCodeSteps,
  diffCodeFrames,
  FALLBACK_CODE_ENGINE_DEPS,
  interpolateLogZoomCamera,
  layoutCode,
  parseDurationSeconds,
  parseUnifiedDiff,
  type CodeFrameDiff,
  type CodeTokenPair,
} from "./index.js";

const tokenize = (code: string): readonly LexLine[] => FALLBACK_CODE_ENGINE_DEPS.tokenizeCode(code, "ts");
const diff = (before: string, after: string) => diffCodeFrames(tokenize(before), tokenize(after));
const moves = (result: CodeFrameDiff) =>
  result.pairs.filter((pair): pair is Extract<CodeTokenPair, { kind: "move" }> => pair.kind === "move");

function walk(node: MediaElement): MediaElement[] {
  return [node, ...node.children.filter(isMediaElement).flatMap(walk)];
}

function codeProps(layout: CodeLayout<unknown>): StructuredCodeProps {
  const node = walk(layout.artwork).find((candidate) => candidate.type === "Code")!;
  expect(isStructuredCodeProps(node.props)).toBe(true);
  return node.props as unknown as StructuredCodeProps;
}

const texts = (layout: CodeLayout<unknown>) =>
  walk(layout.artwork).flatMap((node) => node.children.filter((child) => typeof child === "string"));

const lineText = (props: StructuredCodeProps, id: string) =>
  props.lines?.find((line) => line.id === id)?.runs.map((run) => run.text).join("");

const numbered = (count: number) => Array.from({ length: count }, (_, i) => `const v${i + 1} = ${i + 1};`).join("\n");

describe("diffCodeFrames", () => {
  it("never flies punctuation across distant lines", () => {
    const filler = "\nlet a = 1\nlet b = 2\nlet c = 3\nlet d = 4\nlet e = 5\nlet f = 6";
    const result = diff(`call(alpha);${filler}`, `let z = 0${filler}\nother[beta] = {};`);
    for (const pair of moves(result)) {
      if (pair.from.tokenClass !== "punctuation") continue;
      expect(result.linePairs).toContainEqual(
        expect.objectContaining({ from: pair.from.line, to: pair.to.line }),
      );
    }
    expect(result.pairs.some((pair) => pair.kind === "exit" && pair.from.text === ";")).toBe(true);
    expect(result.pairs.some((pair) => pair.kind === "enter" && pair.to.text === ";")).toBe(true);
  });

  it("keeps punctuation behind when a whole line is relocated far away", () => {
    const body = "const one = 1\nconst two = 2\nconst three = 3\nconst four = 4\nconst five = 5";
    const result = diff(`send(payload);\n${body}`, `${body}\nsend(payload);`);
    expect(result.linePairs).toContainEqual({ from: 1, to: 6, kind: "moved" });
    const flown = moves(result).filter((pair) => pair.from.line === 1 && pair.to.line === 6);
    expect(flown.map((pair) => pair.from.text)).toEqual(["send", "payload"]);
  });

  it("lets punctuation travel with its own line when that line shifts", () => {
    const result = diff("run(x);", "const a = 1\nconst b = 2\nconst c = 3\nrun(x);");
    expect(moves(result).map((pair) => [pair.from.text, pair.to.line])).toEqual([
      ["run", 4], ["(", 4], ["x", 4], [")", 4], [";", 4],
    ]);
    expect(result.stats).toEqual({ added: 3, removed: 0, unchanged: 1 });
  });

  it("flies identifiers and literals, but not keywords, between lines", () => {
    const result = diff("return total(price, 42)", "const sum = 42\nconst keep = 1\nreturn total(sum)\nlog(price)");
    const crossed = moves(result).filter((pair) => pair.from.line === 1 && pair.to.line !== 3);
    expect(crossed.map((pair) => pair.from.text).sort()).toEqual(["42", "price"]);
    expect(moves(result).find((pair) => pair.from.text === "return")?.to.line).toBe(3);
  });

  it("matches swapped arguments by identity and breaks ties left to right", () => {
    const swapped = diff("mix(first, second)", "mix(second, first)");
    expect(moves(swapped).find((pair) => pair.from.text === "first")?.to.column).toBe(12);
    const tied = diff("x + x", "x");
    expect(moves(tied).map((pair) => pair.from.column)).toEqual([0]);
    expect(diff("x + x", "x")).toEqual(tied);
  });

  it("does not let a lone brace outvote real code when anchoring", () => {
    const result = diff("function f() {\n  return 1\n}", "function f() {\n  const x = 2\n  if (x) {\n    return 1\n  }\n}");
    expect(result.linePairs).toContainEqual({ from: 2, to: 4, kind: "unchanged" });
    expect(result.linePairs).toContainEqual({ from: 3, to: 6, kind: "unchanged" });
  });

  it("honours explicit entity ids first and rejects duplicates in one frame", () => {
    const result = diffCodeFrames(tokenize("alpha\nzzz"), tokenize("zzz\nomega"), {
      fromEntities: { "1:alpha": "hero" },
      toEntities: { "2:omega": "hero" },
    });
    expect(result.pairs.find((pair) => pair.id === "e-hero")).toMatchObject({
      kind: "move", from: { text: "alpha" }, to: { text: "omega" },
    });
    expect(() =>
      diffCodeFrames(tokenize("a b"), tokenize("a b"), { toEntities: { "1:a": "dup", "1:b": "dup" } }),
    ).toThrowError(expect.objectContaining({ code: "DUPLICATE_ENTITY_ID" }));
  });

  it("emits unique token ids", () => {
    const ids = diff(numbered(8), numbered(8).replace(/v/g, "w")).pairs.map((pair) => pair.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("parseUnifiedDiff", () => {
  it("strips headers, keeps context and records changed lines", () => {
    const parsed = parseUnifiedDiff(
      [
        "diff --git a/src/db.sql b/src/db.sql",
        "index 111..222 100644",
        "--- a/src/db.sql",
        "+++ b/src/db.sql",
        "@@ -1,3 +1,3 @@ header",
        " SELECT 1;",
        "--- old comment",
        "+++ new comment",
        "",
        "@@ -10 +10,2 @@",
        " tail",
        "+more",
        "\\ No newline at end of file",
      ].join("\n"),
    );
    expect(parsed).toEqual({
      filename: "src/db.sql",
      before: "SELECT 1;\n-- old comment\n\ntail",
      after: "SELECT 1;\n++ new comment\n\ntail\nmore",
      addedLines: [2, 5],
      removedLines: [2],
    });
  });

  it("accepts bare hunk bodies, stops at the second file and rejects non-diffs", () => {
    expect(parseUnifiedDiff("-a\n+b\n c")).toMatchObject({ before: "a\nc", after: "b\nc" });
    const two = "--- a/x\n+++ b/x\n@@ -1 +1 @@\n-1\n+2\ndiff --git a/y b/y\n--- a/y\n+++ b/y\n@@ -1 +1 @@\n-3\n+4\n";
    expect(parseUnifiedDiff(two)).toMatchObject({ filename: "x", after: "2" });
    expect(() => parseUnifiedDiff("diff --git a/x b/x\nBinary files differ\n@@ -0,0 +0,0 @@")).toThrow(/INVALID_DIFF/);
  });
});

describe("CodeTimeline", () => {
  it("parses durations", () => {
    expect([1.5, "1.5s", "400ms", "30f", "2"].map((value) => parseDurationSeconds(value))).toEqual([1.5, 1.5, 0.4, 1, 2]);
    expect(parseDurationSeconds(undefined, 7)).toBe(7);
    expect(() => parseDurationSeconds("fast")).toThrow(/INVALID_DURATION/);
    expect(() => parseDurationSeconds(-1)).toThrow(/INVALID_DURATION/);
  });

  const timeline = createCodeSteps(
    [
      { id: "one", code: "const a = 1", hold: "100ms" },
      { id: "two", code: "const a = 2\nconst b = 3", hold: "200ms", transition: "400ms" },
      { id: "three", focus: 2, activeLine: 2, hold: "300ms", transition: "500ms" },
    ],
    { lang: "ts" },
  );

  it("accumulates without float drift and inherits code", () => {
    expect(timeline.durationSeconds).toBe(1.5);
    expect(timeline.steps.map((step) => [step.startSeconds, step.endSeconds])).toEqual([[0, 0.1], [0.1, 0.7], [0.7, 1.5]]);
    expect(timeline.steps[2]!.code).toBe(timeline.steps[1]!.code);
    expect(timeline.steps[2]!.focusLines).toEqual([2]);
    expect(timeline.steps[1]!.focusLines).toEqual([]);
    expect(() => createCodeSteps([{ focus: 1 }])).toThrow(/MISSING_CODE/);
    expect(() => createCodeSteps([{ id: "x", code: "a" }, { id: "x" }])).toThrow(/DUPLICATE_STEP_ID/);
  });

  it("computes default timings and a resolve() plan", () => {
    const auto = createCodeSteps([{ code: "a" }, { code: "b" }]);
    expect(auto.steps[0]!.transitionSeconds).toBe(0);
    expect(auto.steps[1]!.transitionSeconds).toBeGreaterThan(0);
    expect(auto.steps.every((step) => step.holdSeconds >= 1.2)).toBe(true);
    const plan = timeline.resolve();
    expect(plan.duration).toBe("1.5s");
    expect(plan.phases).toEqual({ one: "0.1s", two: "0.6s", three: "0.8s" });
    expect(plan.markers.map((marker) => marker.at)).toEqual([0, 0.1, 0.7]);
    expect(plan.cues[1]).toEqual({ id: "two", start: 0.1, end: 0.7, still: 0.6 });
  });

  it("samples by clock with spring-eased progress", () => {
    expect(timeline.sample(0)).toMatchObject({ stepIndex: 0, progress: 1 });
    const start = timeline.sample(0.1);
    expect([start.from.id, start.to.id, start.progress]).toEqual(["one", "two", 0]);
    const middle = timeline.sample({ seconds: 0.3 });
    expect(middle.progress).toBeGreaterThan(0.5);
    expect(middle.progress).toBeLessThan(1);
    let previous = 0;
    for (let t = 0.1; t < 0.5; t += 0.01) {
      const value = timeline.sample(t).progress;
      expect(value).toBeGreaterThanOrEqual(previous);
      expect(value).toBeLessThanOrEqual(1);
      previous = value;
    }
    expect(timeline.sample(0.4999).progress).toBeGreaterThan(0.999);
    const rest = timeline.sample(0.5);
    expect(rest.from).toBe(rest.to);
    expect(timeline.sample(99).to.id).toBe("three");
    expect(timeline.sample(-5).to.id).toBe("one");
  });

  it("samples by continuous fractional step and by id", () => {
    const frame = timeline.sample({ step: 1.35 });
    expect([frame.from.index, frame.to.index, frame.stepIndex]).toEqual([1, 2, 2]);
    expect(frame.progress).toBeCloseTo(0.35, 12);
    expect(frame.activeLine).toBeUndefined();
    expect(timeline.sample({ step: 1.65 }).activeLine).toBe(2);
    expect(timeline.sample({ step: "two" })).toMatchObject({ stepIndex: 1, progress: 1 });
    expect(timeline.sample({ step: 50 }).to.id).toBe("three");
    expect(() => timeline.sample({ step: "nope" })).toThrow(/UNKNOWN_STEP_ID/);
  });

  it("applies fold and unfold relative to directive folds", () => {
    const folded = createCodeSteps([
      { code: "// !fold[body]\nconst a = 1\nconst b = 2\n// !endfold" },
      { unfold: ["body"] },
      {},
    ]);
    expect(folded.steps.map((step) => step.folds[0]!.open)).toEqual([0, 1, 0]);
    expect(() => createCodeSteps([{ code: "a", fold: ["ghost"] }])).toThrow(/UNKNOWN_FOLD_ID/);
  });

  it("builds a two-step diff timeline with highlights and a filename title", () => {
    const built = createCodeFromDiff(
      "--- a/app.py\n+++ b/app.py\n@@ -1,2 +1,2 @@\n x = 1\n-y = 2  # !focus\n+y = 3  # !focus\n",
    );
    expect(built.steps.map((step) => step.id)).toEqual(["before", "after"]);
    expect(built.lang).toBe("python");
    expect(built.sample({ step: 1 }).title).toBe("app.py");
    expect(built.steps[0]!.diffLines).toEqual([{ line: 2, kind: "del" }]);
    expect(built.steps[1]!.diffLines).toEqual([{ line: 2, kind: "add" }]);
    // Diff content is literal: comments that look like directives survive.
    expect(built.steps[1]!.code).toContain("# !focus");
  });

  it("parses markdown fences and adjacent prose into steps", () => {
    const built = createCodeFromMarkdown(
      [
        "# Intro",
        "",
        "Start here.",
        "",
        '```ts title="sum.ts" id=setup hold=1s',
        "const a = 1",
        "const b = 2",
        "```",
        "Now look at b.",
        "````ts focus=2 transition=250ms",
        "````",
        "```{1} active=1",
        "```",
        "The end.",
      ].join("\n"),
    );
    expect(built.steps.map((step) => step.id)).toEqual(["setup", "step-2", "step-3"]);
    expect(built.steps.map((step) => step.state?.prose)).toEqual([
      "# Intro\n\nStart here.",
      "Now look at b.",
      "The end.",
    ]);
    expect(built.steps[1]).toMatchObject({ code: "const a = 1\nconst b = 2", title: "sum.ts", transitionSeconds: 0.25 });
    expect(built.steps[1]!.focusLines).toEqual([2]);
    expect(built.steps[2]).toMatchObject({ focusLines: [1], activeLine: 1 });
    expect(() => createCodeFromMarkdown("just prose")).toThrow(/NO_CODE_BLOCKS/);
  });

  it("uses injected helpers", () => {
    let calls = 0;
    createCodeSteps([{ code: "a" }], {}, {
      tokenizeCode: (code, lang) => {
        calls++;
        return FALLBACK_CODE_ENGINE_DEPS.tokenizeCode(code, lang);
      },
    });
    expect(calls).toBe(1);
  });
});

describe("layoutCode", () => {
  const base = { width: 1000, fontSize: 20 } as const;

  it("emits compact lines at rest and keyed FLIP tokens in motion", () => {
    const timeline = createCodeSteps([{ code: "const total = price" }, { code: "// sum\nconst total = price" }]);
    const rest = codeProps(layoutCode(timeline.sample({ step: 0 }), base));
    expect(rest.tokens).toBeUndefined();
    expect(lineText(rest, "l1")).toBe("const total = price");
    expect(rest).toMatchObject({ cellWidth: 12, lineHeight: 1.55 });

    const moving = codeProps(layoutCode(timeline.sample({ step: 0.5 }), base));
    expect(moving.lines).toBeUndefined();
    const total = moving.tokens!.find((token) => token.text === "total")!;
    expect(total).toMatchObject({ y: 31, ty: -15.5, opacity: 1 });
    expect(new Set(moving.tokens!.map((token) => token.id)).size).toBe(moving.tokens!.length);
  });

  it("is continuous with the resting frame at both ends of a transition", () => {
    const timeline = createCodeSteps([{ code: "a = foo(b)" }, { code: "const longerName = 1\na = foo(b, c)" }]);
    const options = { width: 520, height: 300 };
    for (const [near, end] of [[0.000001, 0], [0.999999, 1]] as const) {
      const moving = layoutCode(timeline.sample({ step: near }), options);
      const settled = layoutCode(timeline.sample({ step: end }), options);
      expect(moving.fontSize).toBeCloseTo(settled.fontSize, 2);
      expect(moving.token("foo")!.x).toBeCloseTo(settled.token("foo")!.x, 2);
      expect(moving.token("foo")!.y).toBeCloseTo(settled.token("foo")!.y, 2);
    }
  });

  it("keeps entering and exiting tokens on the moving grid when the font size changes", () => {
    const timeline = createCodeSteps([{ code: "old gone" }, { code: `new here\nconst wide = "${"x".repeat(70)}"` }]);
    const layout = layoutCode(timeline.sample({ step: 0.5 }), { width: 900 });
    const tokens = codeProps(layout).tokens!;
    for (const [first, second] of [["old", "gone"], ["new", "here"]] as const) {
      const [a, b] = [first, second].map((text) => tokens.find((token) => token.text === text)!);
      expect(b!.x - a!.x).toBeCloseTo(4 * layout.cellWidth, 3);
    }
  });

  it("strikes removed lines and slides added lines", () => {
    const timeline = createCodeSteps([{ code: "keep()\ndrop()" }, { code: "keep()\nfresh.value = 9" }]);
    const early = codeProps(layoutCode(timeline.sample({ step: 0.25 }), base));
    const dropped = early.tokens!.find((token) => token.text === "drop")!;
    expect(dropped.strikethrough).toBe(true);
    expect(dropped.opacity).toBeLessThan(1);
    expect(dropped.scale).toBeLessThan(1);
    const late = codeProps(layoutCode(timeline.sample({ step: 0.75 }), base));
    const fresh = late.tokens!.find((token) => token.text === "fresh")!;
    expect(fresh.tx).toBeLessThan(0);
    expect(fresh.opacity).toBeGreaterThan(0);
  });

  it("expands tabs onto the monospace grid, including wide characters", () => {
    const layout = layoutCode("\tif x:\n漢字 = 1", { ...base, tabSize: 4, lang: "python" } as never);
    expect(layout.token("if")!.column).toBe(5);
    expect(layout.token("=")!.column).toBe(6);
  });

  it("keeps source numbering across folds and answers folded queries with the pill", () => {
    const folds = [{ id: "mid", startLine: 10, endLine: 25 }];
    const input = { code: numbered(30), folds };
    const layout = layoutCode(input, { ...base, lineNumbers: true });
    const props = codeProps(layout);
    const cells = props.gutter!.cells.map((cell) => cell.text.trim());
    expect(cells.slice(7, 11)).toEqual(["8", "9", "26", "27"]);
    expect(props.lines!.find((line) => line.id === "fold-mid")!.runs.map((run) => run.text).join("")).toBe("⋯ 16 lines");
    expect(props.lines!.some((line) => line.lineNumber === 12)).toBe(false);

    const pill = layout.anchor("mid")!;
    for (const hidden of [layout.line(12)!, layout.token("v12")!, layout.range(11, 20)!]) {
      expect(hidden).toMatchObject({ folded: true, foldId: "mid", x: pill.x, y: pill.y, width: pill.width, height: pill.height });
    }
    expect(layout.line(26)!.y - layout.line(9)!.y).toBe(2 * layout.lineHeightPx);
  });

  it("interpolates fold opening smoothly", () => {
    const at = (open: number) =>
      layoutCode({ code: numbered(30), folds: [{ id: "mid", startLine: 10, endLine: 25, open }] }, base);
    const heights = [0, 0.25, 0.5, 0.75, 1].map((open) => at(open).bounds.height);
    expect(heights).toEqual([...heights].sort((a, b) => a - b));
    expect(heights[4]! - heights[0]!).toBe(15 * at(0).lineHeightPx);
    expect(at(1).line(12)!.folded).toBeUndefined();
    expect(at(0.5).line(10)!.folded).toBeUndefined();

    const timeline = createCodeSteps([
      { code: numbered(8), folds: [{ id: "f", startLine: 3, endLine: 6 }] },
      { unfold: ["f"] },
    ]);
    const ys = [0, 0.25, 0.5, 0.75, 1].map((step) => layoutCode(timeline.sample({ step }), base).line(7)!.y);
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
    expect(new Set(ys).size).toBe(5);
  });

  it("auto-fits a crisp font size inside width, height and clamps", () => {
    const long = `const message = "${"x".repeat(60)}";`;
    const fitted = layoutCode(long, { width: 1200, height: 600 });
    expect(Number.isInteger(fitted.fontSize)).toBe(true);
    expect(fitted.fontSize).toBeGreaterThan(16);
    expect(long.length * fitted.cellWidth).toBeLessThanOrEqual(1160);
    expect(layoutCode("a", { width: 1200 }).fontSize).toBe(40);
    expect(layoutCode(long, { width: 300 }).fontSize).toBe(16);
    expect(layoutCode(long, { width: 300 }).diagnostics.map((item) => item.code)).toContain("CODE_OVERFLOW_X");
    const tall = layoutCode(numbered(20), { width: 1920, height: 600 });
    expect(20 * tall.lineHeightPx).toBeLessThanOrEqual(560);
    expect(layoutCode(long, { width: 300, minFontSize: 8 }).fontSize).toBeLessThan(16);
  });

  it("takes cell width from an exact measurer", () => {
    const layout = layoutCode("abc", {
      ...base,
      measurer: { measure: (_text, request) => ({ width: request.fontSize * 0.5, ascent: 16, descent: 4, exact: true }) },
    });
    expect(layout.cellWidth).toBe(10);
    expect(layout.token("abc")!.width).toBe(30);
  });

  it("queries tokens, matches, ranges and named anchors", () => {
    const layout = layoutCode("// !anchor[amid] second\nconst mid = amid + mid\nconst b = 2", { ...base, x: 100, y: 50 });
    const second = layout.match("mid", 1)!;
    expect(second).toMatchObject({ line: 1, column: 20, text: "mid" });
    expect(second.x).toBe(100 + 20 + 19 * 12);
    expect(layout.token({ match: /\d+/, line: 2 })!.text).toBe("2");
    expect(layout.range(1, 2)!.height).toBe(2 * layout.lineHeightPx);
    expect(layout.anchor("second")!.width).toBe(48);
    expect(layout.line(9)).toBeUndefined();
    expect(layout.token("missing")).toBeUndefined();
    expect(layout.line(1)!.baselineY).toBeGreaterThan(layout.line(1)!.y);
  });

  it("substitutes live params with pills and semantic hit regions", () => {
    const input = {
      code: 'const gap = {{gap}}\nconst label = "{{name}} {{missing}}"',
      params: { gap: { value: 12, range: [0, 40] as const, semanticId: "gap-knob" }, name: { value: "hi", visual: "plain" as const } },
    };
    const layout = layoutCode(input, { ...base, semanticHits: true, id: "demo" });
    const props = codeProps(layout);
    expect(lineText(props, "l1")).toBe("const gap = 12");
    expect(lineText(props, "l2")).toBe('const label = "hi {{missing}}"');
    expect(props.rects!.filter((rect) => rect.id?.startsWith("demo-pill-"))).toHaveLength(1);
    expect(props.hitRegions).toContainEqual(
      expect.objectContaining({ nodeId: "gap-knob", actions: ["click", "scrub"], x: 144, width: 24 }),
    );
    expect(props.lines![0]!.runs.find((run) => run.semanticId === "gap-knob")?.text).toBe("12");
    expect(layout.diagnostics.map((item) => item.code)).toContain("UNKNOWN_PARAM");
    expect(codeProps(layoutCode(input, base)).hitRegions).toBeUndefined();

    // A changing value keeps its identity through a transition.
    const timeline = createCodeSteps([
      { code: "w = {{w}}", params: { w: { value: 8 } } },
      { params: { w: { value: 640 } } },
    ]);
    const moving = codeProps(layoutCode(timeline.sample({ step: 0.75 }), base));
    expect(moving.tokens!.find((token) => token.id.startsWith("e-param"))).toMatchObject({ text: "640", opacity: 1 });
  });

  it("reveals pre-tokenized code without ever recolouring a partial word", () => {
    const code = "function greet(name) {\n  return `hi ${name}` // done\n}";
    const full = codeProps(layoutCode(code, base));
    const coloured = (props: StructuredCodeProps) =>
      props.lines!.flatMap((line) => line.runs.flatMap((run) => Array.from(run.text, (char) => [line.lineNumber, char, run.color] as const)))
        .filter(([, char]) => char !== " ");
    const reference = coloured(full);
    let previous = 0;
    for (let i = 0; i <= 40; i++) {
      const partial = coloured(codeProps(layoutCode(code, { ...base, reveal: i / 40 })));
      expect(partial).toEqual(reference.slice(0, partial.length));
      expect(partial.length).toBeGreaterThanOrEqual(previous);
      previous = partial.length;
    }
    expect(previous).toBe(reference.length);
    const half = layoutCode(code, { ...base, reveal: 0.1 });
    expect(half.cursor).not.toBeNull();
    expect(half.bounds.height).toBe(layoutCode(code, base).bounds.height);
    expect(layoutCode(code, base).cursor).toBeNull();

    const folded = { code: numbered(6), folds: [{ id: "tail", startLine: 3, endLine: 5 }] };
    const ids = (reveal: number) => codeProps(layoutCode(folded, { ...base, reveal })).lines!.map((line) => line.id);
    expect(ids(0)).not.toContain("fold-tail");
    expect(ids(1)).toContain("fold-tail");
  });

  it("dims unfocused lines and bands the focused ones", () => {
    const props = codeProps(layoutCode({ code: numbered(4), focus: "2-3" }, { ...base, id: "code" }));
    expect(props.lines!.map((line) => line.opacity ?? 1)).toEqual([0.32, 1, 1, 0.32]);
    expect(props.rects).toContainEqual(expect.objectContaining({ id: "code-focus-0", y: 31, height: 62, layer: "under" }));
  });

  it("renders execution traces: arrow, value lens and palette overrides", () => {
    const layout = layoutCode(
      { code: "const mid = 3\nreturn mid", activeLine: 1, values: { mid: 3 }, palette: { mid: "#ff00aa" } },
      { ...base, lineNumbers: "relative" },
    );
    const props = codeProps(layout);
    expect(lineText(props, "l1")).toBe("const mid = 3  // => mid = 3");
    expect(lineText(codeProps(layoutCode({ code: "run()", activeLine: 1, values: { "=>": 42 } }, base)), "l1")).toBe("run()  // => 42");
    expect(props.lines!.flatMap((line) => line.runs).filter((run) => run.text.trim() === "mid").map((run) => run.color))
      .toEqual(["#ff00aa", "#ff00aa"]);
    expect(props.paths!.some((path) => path.d.endsWith("Z"))).toBe(true);
    expect(props.gutter!.cells.map((cell) => cell.text.trim())).toEqual(["1", "1"]);
    expect(layout.cursor).not.toBeNull();
  });

  it("draws wavy diagnostics and collision-free badges", () => {
    const layout = layoutCode(
      {
        code: "const a = 1\nconst b: string = a\nconsole.log(b)",
        annotations: [
          { id: "bad", kind: "error", line: 2, match: "a", text: "Type 'number' is not assignable" },
          { id: "hint", kind: "type", line: 1, match: "a", text: "const a: 1" },
          { id: "hl", kind: "mark", line: 3, match: "log" },
          { kind: "callout", line: 3, text: "prints it" },
          { kind: "warning", line: 99, text: "nowhere" },
          { kind: "inline", line: 3, text: "// side effect" },
        ],
      },
      { ...base, id: "code" },
    );
    const props = codeProps(layout);
    const wave = props.paths!.find((path) => path.fill === "none")!;
    expect(wave.d).toMatch(/^M [\d.]+ [\d.]+ Q .+ T /);
    expect(wave.d).not.toContain("NaN");
    expect(props.rects!.some((rect) => rect.id === "code-note-hl-0")).toBe(true);
    expect(texts(layout)).toEqual(expect.arrayContaining(["Type 'number' is not assignable", "const a: 1", "prints it"]));
    expect(lineText(props, "l3")).toBe("console.log(b)  // side effect");
    expect(layout.diagnostics.map((item) => item.code)).toContain("ANNOTATION_OUT_OF_RANGE");

    const badges = layout.artwork.children.filter(isMediaElement).filter((node) => node.type === "Frame" && node.props.radius === 6);
    expect(badges).toHaveLength(3);
    const boxes = badges.map((node) => node.props as unknown as { x: number; y: number; width: number; height: number });
    const hits = (a: (typeof boxes)[number], b: (typeof boxes)[number]) =>
      a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    boxes.forEach((box, i) => {
      boxes.slice(i + 1).forEach((next) => expect(hits(box, next)).toBe(false));
      for (const n of [1, 2, 3]) {
        const line = layout.line(n)!;
        const content = layout.range(n, n)!;
        const textWidth = [11, 19, 14][n - 1]! * layout.cellWidth;
        expect(hits(box, { x: line.x, y: content.y, width: textWidth, height: content.height })).toBe(false);
      }
    });
  });

  it("interpolates zoom logarithmically with straight screen paths", () => {
    const from = { x: 0, y: 0, zoom: 1 };
    const to = { x: -600, y: -300, zoom: 4 };
    const middle = interpolateLogZoomCamera(from, to, 0.5);
    expect(middle.zoom).toBeCloseTo(2, 12);
    for (const point of [{ x: 0, y: 0 }, { x: 500, y: 200 }]) {
      const screen = (camera: typeof from) => ({ x: camera.x + camera.zoom * point.x, y: camera.y + camera.zoom * point.y });
      const [a, b, m] = [screen(from), screen(to), screen(middle)];
      expect((b.x - a.x) * (m.y - a.y) - (b.y - a.y) * (m.x - a.x)).toBeCloseTo(0, 6);
    }
    expect(interpolateLogZoomCamera(from, to, 0)).toEqual(from);
    expect(interpolateLogZoomCamera(from, to, 1)).toEqual(to);
    expect(interpolateLogZoomCamera(from, { x: 10, y: 20, zoom: 1 }, 0.5)).toEqual({ x: 5, y: 10, zoom: 1 });
  });

  it("zooms the viewport camera onto focus and keeps queries post-camera", () => {
    const input = { code: numbered(20), focus: 12 };
    const options = { width: 900, height: 500, fontSize: 18 };
    const flat = layoutCode(input, options);
    expect(codeProps(flat).camera).toBeUndefined();
    const zoomed = layoutCode(input, { ...options, camera: "auto" });
    const camera = codeProps(zoomed).camera!;
    expect(camera.zoom).toBeGreaterThan(1);
    expect(camera.zoom).toBeLessThanOrEqual(1.8);
    expect(zoomed.line(12)!.height).toBeCloseTo(zoomed.lineHeightPx * camera.zoom, 2);
    // Queries agree with how the lowerers place content: box + camera + zoom * (pad + content).
    const row = codeProps(zoomed).lines!.find((line) => line.lineNumber === 12)!;
    expect(zoomed.line(12)!.y).toBeCloseTo(camera.y + camera.zoom * (20 + row.y), 2);
    expect(zoomed.token("v12")!.x).toBeCloseTo(camera.x + camera.zoom * (20 + 6 * zoomed.cellWidth), 2);
    const center = zoomed.line(12)!.y + zoomed.line(12)!.height / 2;
    expect(Math.abs(center - 250)).toBeLessThan(40);
    const lensed = layoutCode(
      { code: "short()\nother()", activeLine: 1, values: { "=>": "a fairly long lens value here" } },
      { width: 700, height: 300, fontSize: 18, camera: "auto" },
    );
    const lens = codeProps(lensed).lines![0]!.runs.map((run) => run.text).join("");
    expect(lensed.line(1)!.x + codeProps(lensed).camera!.zoom * lens.length * lensed.cellWidth).toBeLessThanOrEqual(700);

    const explicit = layoutCode(input, { ...options, camera: { focus: flat.token("v5")!, zoom: 2 } });
    expect(codeProps(explicit).camera!.zoom).toBe(2);
  });

  it("composes chrome from native nodes only", () => {
    for (const chrome of ["minimal", "window", "nvim"] as const) {
      const layout = layoutCode(
        { code: "a\nb", title: "app.ts", activeLine: 2 },
        { ...base, chrome: { style: chrome, branch: "main", diffStats: { added: 3, removed: 1 } } },
      );
      const types = new Set(walk(layout.artwork).map((node) => node.type));
      expect([...types].sort()).toEqual(["Code", "Frame", "Text"]);
      expect(texts(layout).join(" ")).toContain("app.ts");
      expect(texts(layout)).toContain("+3");
      if (chrome === "nvim") expect(texts(layout)).toEqual(expect.arrayContaining(["NORMAL", "ts  2:1"]));
      else expect(layout.contentBounds.y).toBeGreaterThan(20);
    }
  });

  it("uses the live cursor for camera, relative numbers, and status position", () => {
    const source = createCodeSteps([{ code: numbered(20), activeLine: 1 }]).sample({ step: 0 });
    const cursor = { line: 12, col: 4, style: "underline", visible: true } as const;
    const options = {
      ...base,
      id: "editor",
      height: 320,
      chrome: "nvim",
      lineNumbers: "relative",
      camera: { focus: "cursor" },
    } as const;
    const layout = layoutCode({ ...source, cursor, vimMode: "NORMAL" }, options);
    const props = codeProps(layout);
    const caret = props.rects!.find((rect) => rect.id === "editor-caret")!;
    expect(caret).toMatchObject({
      x: props.gutter!.width + cursor.col * layout.cellWidth,
      height: Math.round(layout.lineHeightPx * 0.12),
      layer: "over",
    });
    expect(props.gutter!.cells.slice(10, 13).map((entry) => entry.text.trim())).toEqual(["1", "12", "1"]);
    expect(layout.cursor!.y).toBeGreaterThanOrEqual(layout.contentBounds.y);
    expect(layout.cursor!.y).toBeLessThan(layout.contentBounds.y + layout.contentBounds.height);
    expect(texts(layout)).toContain("ts  12:5");

    const hidden = layoutCode({ ...source, cursor: { ...cursor, visible: false }, vimMode: "NORMAL" }, options);
    expect(hidden.cursor).toEqual(layout.cursor);
    expect(codeProps(hidden).rects?.some((rect) => rect.id === "editor-caret")).toBe(false);

    const longLine = createCodeSteps([{ code: "x".repeat(120) }]).sample({ step: 0 });
    const long = layoutCode({ ...longLine, cursor: { line: 1, col: 120, style: "bar" } }, { ...options, width: 350 });
    expect(long.cursor!.x + long.cursor!.width).toBeLessThanOrEqual(long.contentBounds.x + long.contentBounds.width);
  });

  it("paints characterwise selections and full-width linewise selections beneath code", () => {
    const source = createCodeSteps([{ code: "12345\nabcdef\nxyz" }]).sample({ step: 0 });
    const selection = { startLine: 1, startCol: 2, endLine: 3, endCol: 1 };
    const options = { ...base, id: "select", lineNumbers: true } as const;
    const visual = layoutCode({ ...source, selection }, options);
    const props = codeProps(visual);
    const [start, middle, end] = props.rects!.filter((rect) => rect.id?.startsWith("select-selection-"));
    const gutter = props.gutter!.width;
    expect(start).toMatchObject({ x: gutter + 2 * visual.cellWidth, y: 0, width: 4 * visual.cellWidth, layer: "under" });
    expect(middle).toMatchObject({ x: gutter, y: visual.lineHeightPx, width: 7 * visual.cellWidth });
    expect(end).toMatchObject({ x: gutter, y: 2 * visual.lineHeightPx, width: visual.cellWidth });
    const linewise = layoutCode({ ...source, selection: { ...selection, linewise: true } }, options);
    expect(codeProps(linewise).rects!.filter((rect) => rect.id?.startsWith("select-selection-"))).toEqual(
      Array.from({ length: 3 }, (_, index) => expect.objectContaining({
        x: gutter,
        width: visual.contentBounds.width - gutter,
        y: index * visual.lineHeightPx,
      })),
    );
  });

  it("reserves command-bar height between modes and shows current Vim command", () => {
    const source = createCodeSteps([{ code: "const x = 1", title: "query.ts" }]).sample({ step: 0 });
    const opts = { ...base, chrome: "nvim" } as const;
    const normal = layoutCode({ ...source, vimMode: "NORMAL" }, opts);
    const edit = layoutCode({ ...source, vimMode: "INSERT" }, opts);
    const command = layoutCode({ ...source, vimMode: "COMMAND", commandBar: ":w" }, opts);
    expect(command.bounds).toEqual(normal.bounds);
    expect(command.contentBounds).toEqual(edit.contentBounds);
    expect(texts(command)).toEqual(expect.arrayContaining(["COMMAND", ":w"]));
    expect(texts(edit)).toContain("INSERT");
    expect(walk(edit.artwork).map((node) => node.props.fill)).not.toEqual(walk(normal.artwork).map((node) => node.props.fill));
  });

  it("keeps completion inside the code viewport and fades/restricts the key HUD", () => {
    const source = createCodeSteps([{ code: numbered(8) }]).sample({ step: 0 });
    const options = { width: 410, height: 290, id: "live", fontSize: 20, hud: { style: "keys", maxKeys: 1 } } as const;
    const frame = {
      ...source,
      completionMenu: {
        line: 7,
        col: 21,
        items: [{ label: "fetch" }, { label: "fetchJson", detail: "Promise<Response>" }],
        selectedIndex: 1,
      },
      hudKeys: [{ label: "ciw", timeSeconds: 0 }, { label: "Tab", timeSeconds: 1, highlight: true }],
      timeSeconds: 3,
    };
    const layout = layoutCode(frame, options);
    const tree = walk(layout.artwork);
    const popup = tree.find((node) => node.props.id === "live-completion")!;
    const pop = popup.props as unknown as { x: number; y: number; width: number; height: number };
    expect(pop.x + pop.width).toBeLessThanOrEqual(layout.contentBounds.x + layout.contentBounds.width);
    expect(pop.y + pop.height).toBeLessThan(layout.line(7)!.y);
    expect(texts(layout)).toEqual(expect.arrayContaining(["fetch", "fetchJson", "Promise<Response>", "Tab"]));
    expect(texts(layout)).not.toContain("ciw");
    const hud = tree.find((node) => node.props.id === "live-keys")!;
    expect((hud.children[0] as MediaElement).props.style).toMatchObject({ opacity: expect.closeTo(0.4) });
    expect(texts(layoutCode({ ...frame, timeSeconds: 4 }, options))).not.toContain("Tab");
  });

  it("lays out under the real tree layout where its bounds say it will", () => {
    const layout = layoutCode("a", { ...base, x: 40, y: 30, chrome: "window" });
    const placed = layoutTree(Frame({ width: 1920, height: 1080 }, layout.artwork), { width: 1920, height: 1080 });
    const root = (placed as MediaElement).children[0] as MediaElement;
    expect(root.layout).toEqual({ x: 40, y: 30, width: 1000, height: layout.bounds.height });
    const code = walk(root).find((node) => node.type === "Code")!;
    expect(code.layout!.y + 20).toBe(layout.contentBounds.y);
    expect(code.layout!.height).toBeCloseTo(layout.contentBounds.height + 40, 4);
  });

  it("accepts timeline sources with overrides, and is deterministic", () => {
    const timeline = createCodeSteps<{ n: number }>([{ code: "a", state: { n: 1 } }, { code: "a\nb", state: { n: 2 } }]);
    const layout = layoutCode({ source: timeline, step: 1, focus: 2, title: "t" }, base);
    expect(layout.state).toEqual({ n: 2 });
    expect(codeProps(layout).lines![0]!.opacity).toBe(0.32);
    const render = () =>
      JSON.stringify(layoutCode({ source: timeline, at: timeline.steps[1]!.startSeconds + 0.2 }, { ...base, camera: "auto", lineNumbers: true }).artwork);
    expect(render()).toBe(render());
    expect(render()).not.toMatch(/NaN|Infinity|"html"/);
  });

  it("never overlaps two badges on the same line in a narrow viewport", () => {
    const layout = layoutCode(
      {
        code: [
          "const res = await fetch('/api/user');",
          "const data = await res.json();",
          "if (!res.ok) throw new Error();",
          "console.log(data.name);",
        ].join("\n"),
        annotations: [
          { line: 2, match: "res.json()", kind: "error", text: "Type 'any' leaks to caller" },
          { line: 2, match: "res.json()", kind: "type", text: "const data: any" },
        ],
      },
      { id: "narrow", width: 920, height: 640, fontSize: 24, lineNumbers: true, chrome: "minimal" },
    );
    const badges = walk(layout.artwork).filter(
      (n) => n.type === "Frame" && typeof n.props.id === "string" && n.props.id.startsWith("narrow-"),
    );
    expect(badges).toHaveLength(2);
    const [a, b] = badges.map((n) => ({
      x: Number(n.props.x ?? 0),
      y: Number(n.props.y ?? 0),
      w: Number(n.props.width ?? 0),
      h: Number(n.props.height ?? 0),
    })) as [{ x: number; y: number; w: number; h: number }, { x: number; y: number; w: number; h: number }];
    const overlapArea =
      Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
      Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    expect(overlapArea).toBe(0);
  });

  it("gives distinct default scopes to id-less panels and unique token ids across zero-width chars and emoji", () => {
    const left = codeProps(layoutCode("const a = 1;", { width: 400, x: 0 }));
    const right = codeProps(layoutCode("const b = 2;", { width: 400, x: 420 }));
    expect(left.codeScope).not.toBe(right.codeScope);

    const tl = createCodeSteps([{ code: "x\u200by = 1\n❤️" }, { code: "x\u200by = 2\n❤️" }]);
    const mid = codeProps(layoutCode(tl.sample({ step: 0.5 }), { width: 500, fontSize: 18 }));
    const ids = (mid.tokens ?? []).map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("accepts '..' line ranges, inline markdown range folds, NaN fold open, and timeline tabSize", () => {
    const md = "```ts focus=1..2 fold=3..4\nconst a = 1;\nconst b = 2;\nconst c = 3;\nconst d = 4;\nconst e = 5;\n```";
    const tl = createCodeFromMarkdown(md, { tabSize: 4 });
    expect(tl.steps[0]!.focusLines).toEqual([1, 2]);
    expect(tl.steps[0]!.folds).toHaveLength(1);
    expect(tl.steps[0]!.folds[0]).toMatchObject({ startLine: 3, endLine: 4, open: 0 });
    expect(tl.sample(0).tabSize).toBe(4);

    const nanFold = layoutCode(
      { code: "a\nb\nc\nd", folds: [{ id: "f", startLine: 2, endLine: 3, open: Number.NaN }] },
      base,
    );
    expect(Number.isFinite(nanFold.bounds.height)).toBe(true);
    expect(nanFold.bounds.height).toBeGreaterThan(0);
  });
});
