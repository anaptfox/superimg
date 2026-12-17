import { describe, expect, it } from "vitest";
import { Frame, Text, lower, lowerDisplayList, lowerSvg } from "./index.js";

describe("fail-loud validation for portable rigs", () => {
  it("throws an actionable TypeError when x/y is passed directly to Text()", () => {
    expect(() =>
      // @ts-expect-error runtime guard for loose JS/TS callers
      Text({ x: 12 }, "Hello"),
    ).toThrow(/Text cannot take x\/y.*Frame\(\{ x, y \}/);

    expect(() =>
      // @ts-expect-error runtime guard for loose JS/TS callers
      Text({ y: 40 }, "World"),
    ).toThrow(/Text cannot take x\/y.*Frame\(\{ x, y \}/);
  });

  it("throws an actionable TypeError when fontSize is passed to Text()", () => {
    expect(() =>
      // @ts-expect-error runtime guard for loose JS/TS callers
      Text({ fontSize: 24 }, "Hello"),
    ).toThrow(/Text uses `size`, not `fontSize`/);
  });

  it("allows positioning Text inside Frame({ x, y }) with size", () => {
    const tree = Frame({ width: 200, height: 100 }, Frame({ x: 10, y: 20 }, Text({ size: 24 }, "OK")));
    const svg = lowerSvg(tree, { width: 200, height: 100 });
    expect(svg).toContain("OK");
  });

  it("throws an actionable TypeError when raw HTML/SVG strings are passed to lowerers", () => {
    expect(() => lowerSvg("<svg><rect/></svg>" as never)).toThrow(
      /raw SVG string instead of a portable MediaElement/,
    );
    expect(() => lowerDisplayList("<div>oops</div>" as never)).toThrow(
      /raw HTML\/SVG string instead of a portable MediaElement/,
    );
    expect(() => lower("<div>oops</div>" as never)).toThrow(
      /raw HTML\/SVG string instead of a portable MediaElement/,
    );
  });
});
