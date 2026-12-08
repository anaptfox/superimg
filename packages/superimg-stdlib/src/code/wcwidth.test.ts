import { describe, expect, it } from "vitest";
import {
  charCellWidth,
  expandTabs,
  geometricCharPath,
  isGeometricBoxChar,
  sliceByCellWidth,
  splitGraphemes,
  stringCellWidth,
} from "./wcwidth.js";

const FAMILY = "\u{1f468}\u200d\u{1f469}\u200d\u{1f467}";
const FLAG_US = "\u{1f1fa}\u{1f1f8}";
const FLAG_JP = "\u{1f1ef}\u{1f1f5}";

describe("expandTabs", () => {
  it("advances to the next tab stop, defaulting to 2", () => {
    expect(expandTabs("\tx")).toBe("  x");
    expect(expandTabs("a\tx")).toBe("a x");
    expect(expandTabs("ab\tx", 4)).toBe("ab  x");
    expect(expandTabs("abcd\tx", 4)).toBe("abcd    x");
    expect(expandTabs("\t\t", 4)).toBe(" ".repeat(8));
  });

  it("resets columns per line and measures wide characters in cells", () => {
    expect(expandTabs("abc\n\tx\r\n\ty\r\tz", 4)).toBe("abc\n    x\r\n    y\r    z");
    expect(expandTabs("中\tx", 4)).toBe("中  x");
    expect(expandTabs("e\u0301\tx", 4)).toBe("e\u0301   x");
  });

  it("sanitizes the tab size", () => {
    expect(expandTabs("\tx", 0)).toBe(" x");
    expect(expandTabs("\tx", Number.NaN)).toBe("  x");
    expect(expandTabs("\tx", 3.9)).toBe("   x");
  });
});

describe("splitGraphemes", () => {
  it.each([
    ["ascii", "abc", ["a", "b", "c"]],
    ["empty", "", []],
    ["combining marks", "e\u0301\u0302x", ["e\u0301\u0302", "x"]],
    ["ZWJ family", `${FAMILY}!`, [FAMILY, "!"]],
    ["skin tone", "\u{1f44d}\u{1f3fd}a", ["\u{1f44d}\u{1f3fd}", "a"]],
    ["ZWJ with variation selector", "\u{1f3f3}\ufe0f\u200d\u{1f308}", ["\u{1f3f3}\ufe0f\u200d\u{1f308}"]],
    ["flag pairs", FLAG_US + FLAG_JP, [FLAG_US, FLAG_JP]],
    ["odd regional indicator", `${FLAG_US}\u{1f1ef}`, [FLAG_US, "\u{1f1ef}"]],
    ["keycap", "1\ufe0f\u20e32", ["1\ufe0f\u20e3", "2"]],
    ["ZWJ before a letter does not join it", "a\u200db", ["a\u200d", "b"]],
    ["Hangul jamo", "\u1112\u1161\u11ab\u1100", ["\u1112\u1161\u11ab", "\u1100"]],
    ["CRLF", "a\r\n\nb", ["a", "\r\n", "\n", "b"]],
    ["mark after newline stands alone", "\n\u0301", ["\n", "\u0301"]],
    ["astral CJK", "\u{20000}a", ["\u{20000}", "a"]],
  ])("splits %s", (_name, input, expected) => {
    expect(splitGraphemes(input)).toEqual(expected);
    expect(splitGraphemes(input).join("")).toBe(input);
  });
});

describe("cell widths", () => {
  it.each([
    ["a", 1], [" ", 1], ["é", 1], ["λ", 1], ["→", 1], ["─", 1], ["█", 1], ["\u00ad", 1],
    ["中", 2], ["ア", 2], ["한", 2], ["Ａ", 2], ["、", 2], ["\u3000", 2], ["\u{20000}", 2],
    ["ｱ", 1],
    ["\u{1f680}", 2], ["✅", 2], ["⚡", 2], [FAMILY, 2], [FLAG_US, 2], ["\u{1f44d}\u{1f3fd}", 2],
    ["\u2764", 1], ["\u2764\ufe0f", 2], ["1\ufe0f\u20e3", 2], ["©", 1],
    ["e\u0301", 1], ["\u0301", 0], ["\u20dd", 0], ["\u093e", 0], ["\u200b", 0], ["\u200d", 0], ["\ufe0f", 0], ["\ufeff", 0],
    ["\u1161", 0], ["\u1112\u1161\u11ab", 2],
    ["\n", 0], ["\r\n", 0], ["\t", 0], ["\u0007", 0], ["", 0],
  ] as const)("charCellWidth(%j) is %i", (grapheme, width) => {
    expect(charCellWidth(grapheme)).toBe(width);
  });

  it("sums grapheme widths", () => {
    expect(stringCellWidth("hello")).toBe(5);
    expect(stringCellWidth("a中b")).toBe(4);
    expect(stringCellWidth(`${FAMILY}${FLAG_US}e\u0301`)).toBe(5);
    expect(stringCellWidth("")).toBe(0);
  });

  it("slices on grapheme boundaries without splitting wide characters", () => {
    expect(sliceByCellWidth("hello", 3)).toBe("hel");
    expect(sliceByCellWidth("a中b", 2)).toBe("a");
    expect(sliceByCellWidth("a中b", 3)).toBe("a中");
    expect(sliceByCellWidth(`x${FAMILY}y`, 3)).toBe(`x${FAMILY}`);
    expect(sliceByCellWidth("e\u0301f", 1)).toBe("e\u0301");
    expect(sliceByCellWidth("abc", 99)).toBe("abc");
    expect(sliceByCellWidth("abc", 0)).toBe("");
    expect(sliceByCellWidth("abc", -1)).toBe("");
    expect(sliceByCellWidth("abc", Number.NaN)).toBe("");
  });
});

describe("box drawing", () => {
  const SUPPORTED = "─│┌┐└┘├┤┬┴┼═║╔╗╚╝╠╣╦╩╬╭╮╯╰█▀▄▌▐░▒▓▁▂▃▅▆▇▉▊▋▍▎▏";

  /** Absolute points visited by a path built from M, H, V, Q, and Z. */
  function points(d: string): [number, number][] {
    const result: [number, number][] = [];
    let x = 0;
    let y = 0;
    for (const [, command, body] of d.matchAll(/([MHVQZ])([^MHVQZ]*)/g)) {
      const values = body!.trim().split(/\s+/).filter(Boolean).map(Number);
      if (command === "M") [x, y] = values as [number, number];
      else if (command === "H") x = values[0]!;
      else if (command === "V") y = values[0]!;
      else if (command === "Q") [x, y] = [values[2]!, values[3]!];
      else continue;
      result.push([x, y]);
    }
    return result;
  }

  it("detects the box-drawing and block ranges only", () => {
    expect(isGeometricBoxChar("\u2500")).toBe(true);
    expect(isGeometricBoxChar("\u257f")).toBe(true);
    expect(isGeometricBoxChar("\u2580")).toBe(true);
    expect(isGeometricBoxChar("\u259f")).toBe(true);
    expect(isGeometricBoxChar("\u24ff")).toBe(false);
    expect(isGeometricBoxChar("\u25a0")).toBe(false);
    expect(isGeometricBoxChar("-")).toBe(false);
    expect(isGeometricBoxChar("──")).toBe(false);
    expect(isGeometricBoxChar("")).toBe(false);
  });

  it.each([...SUPPORTED])("builds a finite in-cell path for %s", (ch) => {
    const path = geometricCharPath(ch, 20, 40, 10, 24)!;
    expect(path).not.toBeNull();
    expect(path.d).toMatch(/^M[\dMHVQZ .-]+$/);
    for (const [x, y] of points(path.d)) {
      expect(x).toBeGreaterThanOrEqual(20);
      expect(x).toBeLessThanOrEqual(30);
      expect(y).toBeGreaterThanOrEqual(40);
      expect(y).toBeLessThanOrEqual(64);
    }
    if (path.mode === "stroke") expect(path.strokeWidth).toBeGreaterThanOrEqual(1);
    else expect(path.strokeWidth).toBeUndefined();
  });

  it("builds every block element and returns null for unsupported characters", () => {
    for (let cp = 0x2580; cp <= 0x259f; cp++) {
      expect(geometricCharPath(String.fromCharCode(cp), 0, 0, 8, 16), cp.toString(16)).not.toBeNull();
    }
    expect(geometricCharPath("╌", 0, 0, 8, 16)).toBeNull();
    expect(geometricCharPath("a", 0, 0, 8, 16)).toBeNull();
  });

  it("chooses stroke or fill and thickens heavy lines", () => {
    expect(geometricCharPath("─", 0, 0, 8, 16)).toEqual({ d: "M0 8.5H8", mode: "stroke", strokeWidth: 1 });
    expect(geometricCharPath("━", 0, 0, 8, 16)).toEqual({ d: "M0 8H8", mode: "stroke", strokeWidth: 2 });
    expect(geometricCharPath("█", 0, 0, 8, 16)).toEqual({ d: "M0 0H8V16H0Z", mode: "fill" });
  });

  const metrics = [
    { cell: 8.4, line: 20.3 },
    { cell: 9.6015625, line: 23.2 },
    { cell: 14.4, line: 33.6 },
    { cell: 19.2, line: 27 },
    { cell: 7.25, line: 17.5 },
  ];

  it.each(metrics)("leaves no seams between neighbors at cell $cell, line $line", ({ cell, line }) => {
    const originX = 13.3;
    const originY = 7.7;
    const at = (ch: string, column: number, row: number) =>
      points(geometricCharPath(ch, originX + column * cell, originY + row * line, cell, line)!.d);
    for (let index = 0; index < 60; index++) {
      const xs = (list: [number, number][]) => list.map(([x]) => x);
      const ys = (list: [number, number][]) => list.map(([, y]) => y);
      expect(Math.max(...xs(at("█", index, 0)))).toBe(Math.min(...xs(at("█", index + 1, 0))));
      expect(Math.max(...ys(at("█", 0, index)))).toBe(Math.min(...ys(at("█", 0, index + 1))));
      expect(Math.max(...xs(at("─", index, 0)))).toBe(Math.min(...xs(at("─", index + 1, 0))));
      expect(Math.max(...ys(at("│", 0, index)))).toBe(Math.min(...ys(at("│", 0, index + 1))));
    }
  });

  it.each(metrics)("aligns junctions with straight lines at cell $cell, line $line", ({ cell, line }) => {
    const path = (ch: string, column = 3, row = 5) => geometricCharPath(ch, column * cell, row * line, cell, line)!.d;
    const centerY = /^M\S+ (\S+)H/.exec(path("─"))![1];
    const centerX = /^M(\S+) \S+V/.exec(path("│"))![1];
    for (const ch of "┌┐└┘├┤┬┴┼╭╮╯╰") {
      const values = path(ch);
      expect(points(values).some(([x]) => x === Number(centerX)), ch).toBe(true);
      expect(points(values).some(([, y]) => y === Number(centerY)), ch).toBe(true);
    }
    // The same column keeps one center on every row, and the same row on every column.
    expect(/^M(\S+) /.exec(path("│", 3, 41))![1]).toBe(centerX);
    expect(/^M\S+ (\S+)H/.exec(path("─", 77, 5))![1]).toBe(centerY);
  });

  it.each(metrics)("connects double lines at cell $cell, line $line", ({ cell, line }) => {
    const path = (ch: string) => points(geometricCharPath(ch, 0, 0, cell, line)!.d);
    const rails = (list: [number, number][], axis: 0 | 1, edge: number) =>
      [...new Set(list.filter((point) => point[axis] === edge).map((point) => point[1 - axis]!))].sort((a, b) => a - b);
    const width = Math.round(cell);
    const height = Math.round(line);
    const horizontal = rails(path("═"), 0, width);
    const vertical = rails(path("║"), 1, height);
    expect(horizontal).toHaveLength(2);
    expect(vertical).toHaveLength(2);
    for (const ch of "╔╠╦╩╬╚") expect(rails(path(ch), 0, width), ch).toEqual(horizontal);
    for (const ch of "╔╠╣╦╬╗") expect(rails(path(ch), 1, height), ch).toEqual(vertical);
    for (const ch of "╗╣╦╩╬╝") expect(rails(path(ch), 0, 0), ch).toEqual(horizontal);
    for (const ch of "╚╠╣╩╬╝") expect(rails(path(ch), 1, 0), ch).toEqual(vertical);
  });

  it("splits halves and quadrants along one shared midline", () => {
    const d = (ch: string) => geometricCharPath(ch, 0, 0, 9, 21)!.d;
    expect(d("▀")).toBe("M0 0H9V11H0Z");
    expect(d("▄")).toBe("M0 11H9V21H0Z");
    expect(d("▌")).toBe("M0 0H5V21H0Z");
    expect(d("▐")).toBe("M5 0H9V21H5Z");
    expect(d("▚")).toBe("M0 0H5V11H0ZM5 11H9V21H5Z");
  });

  it("shades cover 25, 50, and 75 percent", () => {
    const area = (ch: string) =>
      [...geometricCharPath(ch, 0, 0, 8, 16)!.d.matchAll(/M(\S+) (\S+?)H(\S+?)V(\S+?)H/g)].reduce(
        (sum, [, left, top, right, bottom]) => sum + (Number(right) - Number(left)) * (Number(bottom) - Number(top)),
        0,
      );
    expect(area("░")).toBeCloseTo(32);
    expect(area("▒")).toBeCloseTo(64);
    expect(area("▓")).toBeCloseTo(96);
  });
});
