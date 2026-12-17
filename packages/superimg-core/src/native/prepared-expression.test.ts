import { describe, expect, it } from "vitest";
import {
  compilePreparedExpression as compile,
  evaluatePreparedExpression as evaluate,
} from "./prepared-expression.js";

describe("prepared numeric expressions", () => {
  it("lowers dependencies lazily and gives supplied paths priority over declarations", () => {
    const expr = compile(
      `
      const unrelated = arbitraryCall(), speed = Number(data.speed);
      const p: number = (ctx.timeline.progress * Math.max(0.25, speed)) % 1;
      export const trim = 0.2 + 0.8 * (0.5 - 0.5 * Math.cos(p * Math.PI * 2));
    `,
      "trim as number",
      { "ctx.timeline.progress": "progress", speed: "input:speed" },
    );
    expect(evaluate(expr, { progress: 0.25, "input:speed": 2 })).toBe(1);
    expect(evaluate(expr, { progress: 0.5, "input:speed": 2 })).toBe(0.2);
  });

  it("preserves operator order and variadic extrema", () => {
    const expr = compile("const a = (-x) ** 2", "Math.min(12, a, 2 + y / 2)", {
      x: "state:ctaX",
      y: 10,
    });
    expect(expr).toEqual([12, "state:ctaX", "neg", 2, "pow", "min", 2, 10, 2, "div", "add", "min"]);
    expect(evaluate(expr, { "state:ctaX": 3 })).toBe(7);
    expect(evaluate([-1.5, "round"], {})).toBe(-1);
  });

  it.each([
    "Math.random()",
    "foo()",
    "x[0]",
    "Math.sin(1,2)",
    "Math.round(...values)",
    "Math.cos?.(1)",
    "x ? 1 : 0",
    "'text'",
    "1); alert(); (2",
    "1e999",
    "obj?.value",
  ])("rejects unsupported %s", (expr) => expect(() => compile("", expr, {})).toThrow());

  it("rejects ambiguous, cyclic and shadowed source", () => {
    expect(() => compile("const x=1; const x=2;", "x", {})).toThrow();
    expect(() => compile("const x=y,y=x", "x", {})).toThrow(/Cyclic/);
    expect(() => compile("const Math={}", "Math.sin(0)", {})).toThrow(/Shadowed/);
    expect(() => compile("const { custom: Math } = cfg", "Math.PI", {})).toThrow(/Shadowed/);
    expect(() => compile("", "x", { x: "add" })).toThrow();
  });

  it("requires finite values, known tokens and one result", () => {
    for (const expr of [[], [1, 2], ["div"], [1, 0, "div"], ["unknown"], ["input:x"], [Infinity]]) {
      expect(() => evaluate(expr, {})).toThrow();
    }
  });
});
