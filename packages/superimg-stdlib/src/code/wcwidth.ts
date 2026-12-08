//! Monospace cell metrics: tab expansion, grapheme splitting, UAX #11 widths,
//! and seam-free geometry for terminal box-drawing and block characters.
//!
//! Splitting and widths use only built-in Unicode property escapes plus the
//! table below, never `Intl.Segmenter`, so results do not depend on host ICU.

// East_Asian_Width W and F ranges (Unicode 17, unassigned gaps merged).
const WIDE_RANGES: readonly (readonly [number, number])[] = [
  [0x1100, 0x115f], [0x231a, 0x231b], [0x2329, 0x232a], [0x23e9, 0x23ec], [0x23f0, 0x23f0], [0x23f3, 0x23f3],
  [0x25fd, 0x25fe], [0x2614, 0x2615], [0x2630, 0x2637], [0x2648, 0x2653], [0x267f, 0x267f], [0x268a, 0x268f],
  [0x2693, 0x2693], [0x26a1, 0x26a1], [0x26aa, 0x26ab], [0x26bd, 0x26be], [0x26c4, 0x26c5], [0x26ce, 0x26ce],
  [0x26d4, 0x26d4], [0x26ea, 0x26ea], [0x26f2, 0x26f3], [0x26f5, 0x26f5], [0x26fa, 0x26fa], [0x26fd, 0x26fd],
  [0x2705, 0x2705], [0x270a, 0x270b], [0x2728, 0x2728], [0x274c, 0x274c], [0x274e, 0x274e], [0x2753, 0x2755],
  [0x2757, 0x2757], [0x2795, 0x2797], [0x27b0, 0x27b0], [0x27bf, 0x27bf], [0x2b1b, 0x2b1c], [0x2b50, 0x2b50],
  [0x2b55, 0x2b55], [0x2e80, 0x303e], [0x3041, 0x3247], [0x3250, 0xa4c6], [0xa960, 0xa97c], [0xac00, 0xd7a3],
  [0xf900, 0xfaff], [0xfe10, 0xfe19], [0xfe30, 0xfe6b], [0xff01, 0xff60], [0xffe0, 0xffe6], [0x16fe0, 0x1b2fb],
  [0x1d300, 0x1d376], [0x1f004, 0x1f004], [0x1f0cf, 0x1f0cf], [0x1f18e, 0x1f18e], [0x1f191, 0x1f19a],
  [0x1f1ae, 0x1f1ae], [0x1f200, 0x1f320], [0x1f32d, 0x1f335], [0x1f337, 0x1f37c], [0x1f37e, 0x1f393],
  [0x1f3a0, 0x1f3ca], [0x1f3cf, 0x1f3d3], [0x1f3e0, 0x1f3f0], [0x1f3f4, 0x1f3f4], [0x1f3f8, 0x1f43e],
  [0x1f440, 0x1f440], [0x1f442, 0x1f4fc], [0x1f4ff, 0x1f53d], [0x1f54b, 0x1f54e], [0x1f550, 0x1f567],
  [0x1f57a, 0x1f57a], [0x1f595, 0x1f596], [0x1f5a4, 0x1f5a4], [0x1f5fb, 0x1f64f], [0x1f680, 0x1f6c5],
  [0x1f6cc, 0x1f6cc], [0x1f6d0, 0x1f6d2], [0x1f6d5, 0x1f6df], [0x1f6eb, 0x1f6ec], [0x1f6f4, 0x1f6fc],
  [0x1f7da, 0x1f7f0], [0x1f90c, 0x1f93a], [0x1f93c, 0x1f945], [0x1f947, 0x1f9ff], [0x1fa70, 0x1fafa],
  [0x20000, 0x3fffd],
];

const CONTROL = /^[\p{Cc}\u2028\u2029]/u;
const EXTEND = /^[\p{M}\p{Grapheme_Extend}\p{Emoji_Modifier}\u200d\uff9e\uff9f]$/u;
const ZERO_WIDTH = /^[\p{Mn}\p{Me}\p{Mc}\p{Grapheme_Extend}\u1160-\u11ff\ud7b0-\ud7ff\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff\u{e0000}-\u{e0fff}]$/u;
const PICTOGRAPHIC = /\p{Extended_Pictographic}/u;
const EMOJI_PRESENTATION = /^\p{Emoji_Presentation}/u;
const REGIONAL_INDICATOR = /^\p{Regional_Indicator}$/u;
const KEYCAP = /^[#*0-9]\ufe0f?\u20e3/u;
const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;

type HangulClass = "L" | "V" | "T" | "LV" | "LVT" | null;

function hangulClass(cp: number): HangulClass {
  if ((cp >= 0x1100 && cp <= 0x115f) || (cp >= 0xa960 && cp <= 0xa97c)) return "L";
  if ((cp >= 0x1160 && cp <= 0x11a7) || (cp >= 0xd7b0 && cp <= 0xd7c6)) return "V";
  if ((cp >= 0x11a8 && cp <= 0x11ff) || (cp >= 0xd7cb && cp <= 0xd7fb)) return "T";
  if (cp >= 0xac00 && cp <= 0xd7a3) return (cp - 0xac00) % 28 === 0 ? "LV" : "LVT";
  return null;
}

function joinsHangul(left: HangulClass, right: HangulClass): boolean {
  if (left === null || right === null) return false;
  if (left === "L") return right !== "T";
  if (left === "LV" || left === "V") return right === "V" || right === "T";
  return right === "T";
}

/** Split into user-perceived characters: combining marks, ZWJ emoji, flags, and Hangul jamo stay whole. */
export function splitGraphemes(text: string): string[] {
  const clusters: string[] = [];
  let current = "";
  let previous = "";
  let regionalCount = 0;
  for (const ch of text) {
    let joins = false;
    if (current !== "") {
      if (previous === "\r" && ch === "\n") joins = true;
      else if (!CONTROL.test(previous) && !CONTROL.test(ch)) {
        joins =
          EXTEND.test(ch) ||
          (previous === "\u200d" && PICTOGRAPHIC.test(ch) && PICTOGRAPHIC.test(current)) ||
          (regionalCount === 1 && REGIONAL_INDICATOR.test(ch)) ||
          joinsHangul(hangulClass(previous.codePointAt(0)!), hangulClass(ch.codePointAt(0)!));
      }
    }
    if (joins) {
      current += ch;
    } else {
      if (current !== "") clusters.push(current);
      current = ch;
      regionalCount = 0;
    }
    if (REGIONAL_INDICATOR.test(ch)) regionalCount++;
    previous = ch;
  }
  if (current !== "") clusters.push(current);
  return clusters;
}

function isWide(cp: number): boolean {
  let low = 0;
  let high = WIDE_RANGES.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const range = WIDE_RANGES[middle]!;
    if (cp < range[0]) high = middle - 1;
    else if (cp > range[1]) low = middle + 1;
    else return true;
  }
  return false;
}

/** Cells occupied by one grapheme. Controls (including tab: expand it first) and lone marks are 0. */
export function charCellWidth(grapheme: string): 0 | 1 | 2 {
  const cp = grapheme.codePointAt(0);
  if (cp === undefined || CONTROL.test(grapheme)) return 0;
  if (cp >= 0x20 && cp < 0x7f && grapheme.length === 1) return 1;
  const base = String.fromCodePoint(cp);
  if (ZERO_WIDTH.test(base)) return 0;
  if (KEYCAP.test(grapheme)) return 2;
  if (isWide(cp) || EMOJI_PRESENTATION.test(base)) return 2;
  // VS16 requests emoji presentation for an otherwise narrow pictograph (for example U+2764 U+FE0F).
  if (grapheme.includes("\ufe0f") && PICTOGRAPHIC.test(base)) return 2;
  return 1;
}

export function stringCellWidth(text: string): number {
  if (PRINTABLE_ASCII.test(text)) return text.length;
  let width = 0;
  for (const grapheme of splitGraphemes(text)) width += charCellWidth(grapheme);
  return width;
}

/** Longest whole-grapheme prefix that fits in `maxCells`. A wide grapheme is never split. */
export function sliceByCellWidth(text: string, maxCells: number): string {
  if (!(maxCells > 0)) return "";
  let width = 0;
  let result = "";
  for (const grapheme of splitGraphemes(text)) {
    width += charCellWidth(grapheme);
    if (width > maxCells) break;
    result += grapheme;
  }
  return result;
}

/** Replace tabs with spaces up to the next tab stop, measured in cells from the start of each line. */
export function expandTabs(text: string, tabSize = 2): string {
  if (!text.includes("\t")) return text;
  const size = Number.isFinite(tabSize) ? Math.max(1, Math.floor(tabSize)) : 2;
  let result = "";
  let column = 0;
  for (const part of text.split(/(\t|\r?\n|\r)/)) {
    if (part === "\t") {
      const spaces = size - (column % size);
      result += " ".repeat(spaces);
      column += spaces;
    } else {
      result += part;
      column = part === "\n" || part === "\r\n" || part === "\r" ? 0 : column + stringCellWidth(part);
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Box drawing and block elements
// ---------------------------------------------------------------------------

export function isGeometricBoxChar(ch: string): boolean {
  if (ch.length !== 1) return false;
  const cp = ch.charCodeAt(0);
  return cp >= 0x2500 && cp <= 0x259f;
}

/**
 * True for terminal glyphs that render as crisp geometric paths rather than
 * font glyphs: box-drawing / block elements, braille spinners (U+2800..U+28FF),
 * and common CLI status marks (✓ ✔ ✗ ✘) that compact mono subsets omit.
 */
export function isGeometricTerminalChar(ch: string): boolean {
  if (ch.length !== 1) return false;
  const cp = ch.charCodeAt(0);
  if (cp >= 0x2500 && cp <= 0x259f) return true;
  if (cp >= 0x2800 && cp <= 0x28ff) return true;
  return cp === 0x2713 || cp === 0x2714 || cp === 0x2717 || cp === 0x2718;
}

export interface GeometricCharPath {
  d: string;
  mode: "stroke" | "fill";
  strokeWidth?: number;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/**
 * Cell edges land on whole pixels. The right edge of one cell and the left edge
 * of the next round from the same value, so neighbors share an edge exactly.
 * `round4` first removes float drift such as 25.499999999 vs 25.5.
 */
function snapEdge(value: number): number {
  return Math.round(round4(value));
}

interface Cell {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

function rect(left: number, top: number, right: number, bottom: number): string {
  return `M${round4(left)} ${round4(top)}H${round4(right)}V${round4(bottom)}H${round4(left)}Z`;
}

type StrokeShape = (cell: Cell, cx: number, cy: number, gap: number) => string;

// Line shapes. L/R/T/B are cell edges and (x, y) is the snapped cell center.
const LINE_SHAPES: Readonly<Record<string, StrokeShape>> = {
  "─": (c, _x, y) => `M${c.left} ${y}H${c.right}`,
  "│": (c, x) => `M${x} ${c.top}V${c.bottom}`,
  "┌": (c, x, y) => `M${c.right} ${y}H${x}V${c.bottom}`,
  "┐": (c, x, y) => `M${c.left} ${y}H${x}V${c.bottom}`,
  "└": (c, x, y) => `M${x} ${c.top}V${y}H${c.right}`,
  "┘": (c, x, y) => `M${x} ${c.top}V${y}H${c.left}`,
  "├": (c, x, y) => `M${x} ${c.top}V${c.bottom}M${x} ${y}H${c.right}`,
  "┤": (c, x, y) => `M${x} ${c.top}V${c.bottom}M${c.left} ${y}H${x}`,
  "┬": (c, x, y) => `M${c.left} ${y}H${c.right}M${x} ${y}V${c.bottom}`,
  "┴": (c, x, y) => `M${c.left} ${y}H${c.right}M${x} ${c.top}V${y}`,
  "┼": (c, x, y) => `M${c.left} ${y}H${c.right}M${x} ${c.top}V${c.bottom}`,
};

const HEAVY_TO_LIGHT: Readonly<Record<string, string>> = {
  "━": "─", "┃": "│", "┏": "┌", "┓": "┐", "┗": "└", "┛": "┘", "┣": "├", "┫": "┤", "┳": "┬", "┻": "┴", "╋": "┼",
};

function roundedCorner(ch: string, c: Cell, x: number, y: number): string | null {
  // [horizontal edge, direction toward it, vertical edge, direction toward it]
  const corners: Record<string, readonly [number, 1 | -1, number, 1 | -1]> = {
    "╭": [c.right, 1, c.bottom, 1],
    "╮": [c.left, -1, c.bottom, 1],
    "╯": [c.left, -1, c.top, -1],
    "╰": [c.right, 1, c.top, -1],
  };
  const corner = corners[ch];
  if (!corner) return null;
  const [edgeX, signX, edgeY, signY] = corner;
  const radius = Math.min(Math.abs(edgeX - x), Math.abs(edgeY - y));
  return `M${edgeX} ${y}H${round4(x + signX * radius)}Q${x} ${y} ${x} ${round4(y + signY * radius)}V${edgeY}`;
}

const DOUBLE_SHAPES: Readonly<Record<string, StrokeShape>> = (() => {
  const shape = (build: (c: Cell, a: number, b: number, t: number, u: number) => string): StrokeShape =>
    (c, x, y, gap) => build(c, round4(x - gap), round4(x + gap), round4(y - gap), round4(y + gap));
  // a/b are the left/right vertical rails; t/u are the top/bottom horizontal rails.
  return {
    "═": shape((c, _a, _b, t, u) => `M${c.left} ${t}H${c.right}M${c.left} ${u}H${c.right}`),
    "║": shape((c, a, b) => `M${a} ${c.top}V${c.bottom}M${b} ${c.top}V${c.bottom}`),
    "╔": shape((c, a, b, t, u) => `M${c.right} ${t}H${a}V${c.bottom}M${c.right} ${u}H${b}V${c.bottom}`),
    "╗": shape((c, a, b, t, u) => `M${c.left} ${t}H${b}V${c.bottom}M${c.left} ${u}H${a}V${c.bottom}`),
    "╚": shape((c, a, b, t, u) => `M${a} ${c.top}V${u}H${c.right}M${b} ${c.top}V${t}H${c.right}`),
    "╝": shape((c, a, b, t, u) => `M${b} ${c.top}V${u}H${c.left}M${a} ${c.top}V${t}H${c.left}`),
    "╠": shape((c, a, b, t, u) => `M${a} ${c.top}V${c.bottom}M${b} ${c.top}V${t}H${c.right}M${c.right} ${u}H${b}V${c.bottom}`),
    "╣": shape((c, a, b, t, u) => `M${b} ${c.top}V${c.bottom}M${a} ${c.top}V${t}H${c.left}M${c.left} ${u}H${a}V${c.bottom}`),
    "╦": shape((c, a, b, t, u) => `M${c.left} ${t}H${c.right}M${c.left} ${u}H${a}V${c.bottom}M${c.right} ${u}H${b}V${c.bottom}`),
    "╩": shape((c, a, b, t, u) => `M${c.left} ${u}H${c.right}M${a} ${c.top}V${t}H${c.left}M${b} ${c.top}V${t}H${c.right}`),
    "╬": shape((c, a, b, t, u) =>
      `M${a} ${c.top}V${t}H${c.left}M${b} ${c.top}V${t}H${c.right}M${c.left} ${u}H${a}V${c.bottom}M${c.right} ${u}H${b}V${c.bottom}`),
  };
})();

// Quadrant masks: 1 = upper left, 2 = upper right, 4 = lower left, 8 = lower right.
const QUADRANTS: Readonly<Record<string, number>> = {
  "▖": 4, "▗": 8, "▘": 1, "▙": 1 | 4 | 8, "▚": 1 | 8, "▛": 1 | 2 | 4, "▜": 1 | 2 | 8, "▝": 2, "▞": 2 | 4, "▟": 2 | 4 | 8,
};

const SHADES: Readonly<Record<string, (column: number, row: number) => boolean>> = {
  "░": (column, row) => column % 2 === 0 && row % 2 === 0,
  "▒": (column, row) => (column + row) % 2 === 0,
  "▓": (column, row) => !(column % 2 === 1 && row % 2 === 1),
};

function blockPath(ch: string, c: Cell, x: number, y: number, width: number, height: number): string | null {
  const midX = snapEdge(x + width / 2);
  const midY = snapEdge(y + height / 2);
  if (ch === "█") return rect(c.left, c.top, c.right, c.bottom);
  if (ch === "▀") return rect(c.left, c.top, c.right, midY);
  if (ch === "▐") return rect(midX, c.top, c.right, c.bottom);
  if (ch === "▔") return rect(c.left, c.top, c.right, snapEdge(y + height / 8));
  if (ch === "▕") return rect(snapEdge(x + (width * 7) / 8), c.top, c.right, c.bottom);

  const cp = ch.charCodeAt(0);
  // U+2581..U+2587: lower 1/8 .. 7/8 (U+2584 is the lower half).
  if (cp >= 0x2581 && cp <= 0x2587) {
    return rect(c.left, snapEdge(y + (height * (8 - (cp - 0x2580))) / 8), c.right, c.bottom);
  }
  // U+2589..U+258F: left 7/8 .. 1/8 (U+258C is the left half).
  if (cp >= 0x2589 && cp <= 0x258f) {
    return rect(c.left, c.top, snapEdge(x + (width * (0x2590 - cp)) / 8), c.bottom);
  }

  const mask = QUADRANTS[ch];
  if (mask !== undefined) {
    let d = "";
    if (mask & 1) d += rect(c.left, c.top, midX, midY);
    if (mask & 2) d += rect(midX, c.top, c.right, midY);
    if (mask & 4) d += rect(c.left, midY, midX, c.bottom);
    if (mask & 8) d += rect(midX, midY, c.right, c.bottom);
    return d;
  }

  const covers = SHADES[ch];
  if (covers) {
    // Even column and row counts keep the dither continuous across neighboring cells.
    const columns = 4;
    const rows = 8;
    const dotWidth = (c.right - c.left) / columns;
    const dotHeight = (c.bottom - c.top) / rows;
    let d = "";
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        if (!covers(column, row)) continue;
        d += rect(
          c.left + column * dotWidth, c.top + row * dotHeight,
          c.left + (column + 1) * dotWidth, c.top + (row + 1) * dotHeight,
        );
      }
    }
    return d;
  }
  return null;
}

function braillePath(cp: number, x: number, y: number, width: number, height: number): string {
  const mask = cp - 0x2800;
  if (mask === 0) return "";
  // Standard Unicode braille dot bit-to-(col,row) mapping on a 2x4 grid.
  const bits: readonly (readonly [number, number, number])[] = [
    [0x01, 0, 0], [0x02, 0, 1], [0x04, 0, 2], [0x40, 0, 3],
    [0x08, 1, 0], [0x10, 1, 1], [0x20, 1, 2], [0x80, 1, 3],
  ];
  const padX = width * 0.22;
  const padY = height * 0.16;
  const innerW = Math.max(2, width - padX * 2);
  const innerH = Math.max(4, height - padY * 2);
  const r = Math.max(0.8, Math.min(innerW * 0.2, innerH * 0.085));
  let d = "";
  for (const [bit, col, row] of bits) {
    if ((mask & bit) === 0) continue;
    const cx = round4(x + padX + (col === 0 ? innerW * 0.25 : innerW * 0.75));
    const cy = round4(y + padY + ((row + 0.5) / 4) * innerH);
    d += rect(cx - r, cy - r, cx + r, cy + r);
  }
  return d;
}

function statusMarkPath(
  cp: number,
  x: number,
  y: number,
  width: number,
  height: number,
  strokeWidth: number,
): GeometricCharPath | null {
  const lx = round4(x + width * 0.16);
  const rx = round4(x + width * 0.86);
  const ty = round4(y + height * 0.28);
  const by = round4(y + height * 0.72);
  if (cp === 0x2713 || cp === 0x2714) {
    const mx = round4(x + width * 0.4);
    const my = round4(y + height * 0.68);
    const sy = round4(y + height * 0.5);
    return {
      d: `M${lx} ${sy}L${mx} ${my}L${rx} ${ty}`,
      mode: "stroke",
      strokeWidth: cp === 0x2714 ? Math.max(2, strokeWidth * 1.5) : Math.max(1.5, strokeWidth * 1.2),
    };
  }
  if (cp === 0x2717 || cp === 0x2718) {
    return {
      d: `M${lx} ${ty}L${rx} ${by}M${rx} ${ty}L${lx} ${by}`,
      mode: "stroke",
      strokeWidth: cp === 0x2718 ? Math.max(2, strokeWidth * 1.5) : Math.max(1.5, strokeWidth * 1.2),
    };
  }
  return null;
}

/**
 * SVG path for a box-drawing, block, braille, or CLI status character filling the cell at (x, y).
 * Returns null for characters without a geometric form (render those as text).
 * Strokes assume butt caps and miter joins, the SVG defaults.
 */
export function geometricCharPath(
  ch: string,
  x: number,
  y: number,
  cellWidth: number,
  lineHeight: number,
): GeometricCharPath | null {
  if (!isGeometricTerminalChar(ch)) return null;
  const cp = ch.charCodeAt(0);
  const light = Math.max(1, Math.round(cellWidth / 8));
  if (cp >= 0x2800 && cp <= 0x28ff) {
    const d = braillePath(cp, x, y, cellWidth, lineHeight);
    return d ? { d, mode: "fill" } : null;
  }
  const status = statusMarkPath(cp, x, y, cellWidth, lineHeight, light);
  if (status) return status;

  const cell: Cell = {
    left: snapEdge(x),
    right: snapEdge(x + cellWidth),
    top: snapEdge(y),
    bottom: snapEdge(y + lineHeight),
  };

  const heavy = HEAVY_TO_LIGHT[ch];
  const strokeWidth = heavy ? light * 2 : light;
  // Odd strokes center on half pixels and even strokes on whole pixels, so both edges stay sharp.
  const offset = strokeWidth % 2 === 1 ? 0.5 : 0;
  const center = (value: number): number => Math.round(round4(value - offset)) + offset;
  const cx = center(x + cellWidth / 2);
  const cy = center(y + lineHeight / 2);

  const line = LINE_SHAPES[heavy ?? ch];
  if (line) return { d: line(cell, cx, cy, 0), mode: "stroke", strokeWidth };

  const double = DOUBLE_SHAPES[ch];
  if (double) {
    const gap = Math.max(strokeWidth, Math.round(cellWidth / 5));
    return { d: double(cell, cx, cy, gap), mode: "stroke", strokeWidth };
  }

  const rounded = roundedCorner(ch, cell, cx, cy);
  if (rounded) return { d: rounded, mode: "stroke", strokeWidth };

  const block = blockPath(ch, cell, x, y, cellWidth, lineHeight);
  return block === null ? null : { d: block, mode: "fill" };
}
