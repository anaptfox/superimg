// Five by seven bitmap type, stored as vertical strips.
const glyphs: Record<string, number[]> = {
  A: [126, 9, 9, 9, 126],
  B: [127, 73, 73, 73, 54],
  C: [62, 65, 65, 65, 34],
  D: [127, 65, 65, 34, 28],
  E: [127, 73, 73, 73, 65],
  F: [127, 9, 9, 9, 1],
  G: [62, 65, 73, 73, 122],
  H: [127, 8, 8, 8, 127],
  I: [65, 127, 65],
  J: [32, 64, 65, 63, 1],
  K: [127, 8, 20, 34, 65],
  L: [127, 64, 64, 64, 64],
  M: [127, 2, 12, 2, 127],
  N: [127, 4, 8, 16, 127],
  O: [62, 65, 65, 65, 62],
  P: [127, 9, 9, 9, 6],
  Q: [62, 65, 81, 33, 94],
  R: [127, 9, 25, 41, 70],
  S: [70, 73, 73, 73, 49],
  T: [1, 1, 127, 1, 1],
  U: [63, 64, 64, 64, 63],
  V: [31, 32, 64, 32, 31],
  W: [127, 32, 24, 32, 127],
  X: [99, 20, 8, 20, 99],
  Y: [7, 8, 112, 8, 7],
  Z: [97, 81, 73, 69, 67],
  "?": [2, 1, 81, 9, 6],
  "0": [62, 81, 73, 69, 62],
  "1": [66, 127, 64],
  "2": [98, 81, 73, 73, 70],
  "3": [34, 65, 73, 73, 54],
  "4": [24, 20, 18, 127, 16],
  "5": [39, 69, 69, 69, 57],
  "6": [62, 73, 73, 73, 50],
  "7": [1, 113, 9, 5, 3],
  "8": [54, 73, 73, 73, 54],
  "9": [38, 73, 73, 73, 62],
  ",": [64, 48],
  ".": [96, 96],
  " ": [0, 0, 0],
  "=": [20, 20, 20, 20, 20],
  "/": [96, 16, 8, 4, 3],
};

export interface PixelTextOptions {
  scale?: number;
  align?: "left" | "center" | "right";
}

function glyph(c: string) {
  return glyphs[c.toUpperCase()] ?? glyphs["?"]!;
}

/** Includes the single-column gaps between letters but no trailing gap. */
export function measureText(text: string, { scale = 1 }: PixelTextOptions = {}) {
  if (!Number.isSafeInteger(scale) || scale < 1) throw new RangeError("Expected positive integer text scale");
  let width = 0;
  for (const c of text) width += glyph(c).length + 1;
  return Math.max(0, width - 1) * scale;
}

export function bitmapText(
  rect: (x: number, y: number, w: number, h: number, ink: number) => void,
  x: number, y: number, text: string, ink: number, options: PixelTextOptions = {},
) {
  const { scale = 1, align = "left" } = options;
  const width = measureText(text, options);
  x = Math.round(x - (align === "center" ? width / 2 : align === "right" ? width : 0));
  for (const c of text) {
    for (const bits of glyph(c)) {
      for (let row = 0; row < 7; row++) if (bits & (1 << row)) rect(x, y + row * scale, scale, scale, ink);
      x += scale;
    }
    x += scale;
  }
}
