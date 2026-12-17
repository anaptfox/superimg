import { checkSize } from "./pixel-size.js";
import { colord } from "colord";

/** An existing palette index or a color to add on first use. */
export type PixelColor = number | string;

export interface PixelSnapshot {
  width: number;
  height: number;
  data: Uint8Array;
  palette: string[];
}

export interface PixelSprite {
  readonly width: number;
  readonly height: number;
  readonly rows: readonly string[];
  readonly palette: Readonly<Record<string, string>>;
}

export interface StampOptions {
  /** Positive integer magnification. */
  scale?: number;
}

export interface PixelDiff {
  changed: number;
  bounds: { x: number; y: number; width: number; height: number } | null;
}

export interface PixelDrawing {
  readonly width: number;
  readonly height: number;
  /** Fill the current clip. Defaults to palette index zero. */
  clear(color?: PixelColor): void;
  pixel(x: number, y: number, color: PixelColor): void;
  line(x0: number, y0: number, x1: number, y1: number, color: PixelColor): void;
  rect(x: number, y: number, width: number, height: number, color: PixelColor): void;
  circle(cx: number, cy: number, radius: number, color: PixelColor): void;
  stamp(image: PixelSprite, x: number, y: number, options?: StampOptions): void;
  /** Repeat a sprite over a rectangle measured in destination cells. */
  tile(image: PixelSprite, x: number, y: number, width: number, height: number, options?: StampOptions): void;
  /** Replace the drawing clip, or reset it with no arguments. */
  clip(...box: [] | [x: number, y: number, width: number, height: number]): void;
  /** Change display colors without altering indices. */
  palette(colors: readonly string[]): void;
  remap(index: number, color: string): void;
  /** An owned, tightly packed copy, ready for Raster({ ...snapshot, cell }). */
  snapshot(): PixelSnapshot;
}

function integer(n: number, name: string, min = -0x80000000) {
  if (!Number.isInteger(n) || n < min || n > 0x7fffffff) {
    throw new RangeError(`Expected ${name} to be an integer from ${min} to 2147483647`);
  }
}

function normalize(color: string, label = "color") {
  if (typeof color !== "string") throw new TypeError(`Invalid ${label}`);
  if (color.trim().toLowerCase() === "transparent") return "#00000000";
  const c = colord(color);
  if (!c.isValid()) throw new TypeError(`Invalid ${label} "${color}"`);
  return c.toHex();
}

function normalizePalette(colors: readonly string[]) {
  if (colors.length < 1 || colors.length > 256) throw new RangeError("Expected 1 to 256 palette colors");
  return Array.from(colors, (color, i) => normalize(color, `palette color at index ${i}`));
}

/** Convert CSS hex, rgb(), hsl() and transparent into straight RGBA8 bytes. */
export function paletteBytes(colors: readonly string[]): Uint8Array {
  const entries = normalizePalette(colors);
  const bytes = new Uint8Array(entries.length * 4);
  entries.forEach((hex, i) => {
    const { r, g, b, a } = colord(hex).toRgb();
    bytes.set([r, g, b, Math.round(255 * a)], i * 4);
  });
  return bytes;
}

/** Compile one printable ASCII symbol per cell. Coordinates in errors are one-based. */
export function sprite({ rows, palette }: Pick<PixelSprite, "rows" | "palette">): PixelSprite {
  const width = rows[0]?.length ?? 0;
  checkSize(width, rows.length);
  const colors: Record<string, string> = Object.create(null);
  for (const [symbol, color] of Object.entries(palette)) {
    if (!/^[ -~]$/.test(symbol)) throw new TypeError(`Expected one printable ASCII symbol, got "${symbol}"`);
    colors[symbol] = normalize(color, `sprite color for "${symbol}"`);
  }
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y]!;
    if (row.length !== width) throw new RangeError(`Row ${y + 1} needs ${width} cells, got ${row.length}`);
    for (let x = 0; x < width; x++) {
      if (colors[row[x]!] === undefined) {
        throw new TypeError(`Unknown symbol "${row[x]}" at row ${y + 1}, column ${x + 1}`);
      }
    }
  }
  return Object.freeze({ width, height: rows.length, rows: Object.freeze([...rows]), palette: Object.freeze(colors) });
}

function checkIndex(index: number, colors: readonly string[]) {
  if (!Number.isInteger(index) || index < 0 || index >= colors.length) {
    throw new RangeError(`Invalid palette index ${index} for ${colors.length} colors`);
  }
  return index;
}

/** Create an isolated indexed drawing. Coordinates are integer cells from the top left. */
export function pixels(width: number, height: number, initial: readonly string[] = ["transparent"]): PixelDrawing {
  checkSize(width, height);
  let colors = normalizePalette(initial);
  const data = new Uint8Array(width * height);
  let left = 0, top = 0, right = width, bottom = height;

  function index(color: PixelColor) {
    if (typeof color === "number") return checkIndex(color, colors);
    const hex = normalize(color);
    const existing = colors.indexOf(hex);
    if (existing >= 0) return existing;
    if (colors.length === 256) throw new RangeError("Pixel palette exceeds 256 colors");
    return colors.push(hex) - 1;
  }

  function span(x: number, y: number, end: number, ink: number) {
    const start = Math.max(left, x);
    const stop = Math.min(right, end);
    if (start < stop) data.fill(ink, y * width + start, y * width + stop);
  }

  function rectangle(x: number, y: number, w: number, h: number) {
    integer(x, "x"); integer(y, "y"); integer(w, "width", 0); integer(h, "height", 0);
  }

  function rect(x: number, y: number, w: number, h: number, color: PixelColor) {
    rectangle(x, y, w, h);
    const ink = index(color);
    for (let row = Math.max(top, y); row < Math.min(bottom, y + h); row++) span(x, row, x + w, ink);
  }

  function blit(image: PixelSprite, x: number, y: number, w: number, h: number, scale: number) {
    rectangle(x, y, w, h);
    integer(scale, "scale", 1);
    const x0 = Math.max(left, x), x1 = Math.min(right, x + w);
    const y0 = Math.max(top, y), y1 = Math.min(bottom, y + h);
    if (x0 >= x1 || y0 >= y1) return;
    // Resolve the sprite before writing so a palette overflow leaves the drawing intact.
    const inks: Record<string, number> = Object.create(null);
    const previous = colors.length;
    try {
      for (const [symbol, hex] of Object.entries(image.palette)) {
        if (hex.length !== 9 || !hex.endsWith("00")) inks[symbol] = index(hex);
      }
    } catch (error) {
      colors.length = previous;
      throw error;
    }
    for (let j = y0; j < y1; j++) {
      const row = image.rows[Math.floor((j - y) / scale) % image.height]!;
      for (let i = x0; i < x1; i++) {
        const ink = inks[row[Math.floor((i - x) / scale) % image.width]!];
        if (ink !== undefined) data[j * width + i] = ink;
      }
    }
  }

  return {
    width, height, rect,
    clear(color = 0) { rect(0, 0, width, height, color); },
    pixel(x, y, color) {
      integer(x, "x"); integer(y, "y");
      if (x >= left && x < right && y >= top && y < bottom) data[y * width + x] = index(color);
    },
    line(x0, y0, x1, y1, color) {
      integer(x0, "x0"); integer(y0, "y0"); integer(x1, "x1"); integer(y1, "y1");
      const ink = index(color);
      // Iterate only visible positions on the major axis, even for distant endpoints.
      const steep = Math.abs(y1 - y0) > Math.abs(x1 - x0);
      let [a, b, c, d] = steep ? [y0, x0, y1, x1] : [x0, y0, x1, y1];
      if (a > c) [a, b, c, d] = [c, d, a, b];
      const end = Math.min(c + 1, steep ? bottom : right);
      for (let i = Math.max(a, steep ? top : left); i < end; i++) {
        const j = a === c ? b : Math.round(b + (d - b) * (i - a) / (c - a));
        if (j >= (steep ? left : top) && j < (steep ? right : bottom)) {
          data[steep ? i * width + j : j * width + i] = ink;
        }
      }
    },
    circle(cx, cy, radius, color) {
      integer(cx, "cx"); integer(cy, "cy"); integer(radius, "radius", 0);
      const ink = index(color);
      for (let y = Math.max(top, cy - radius); y < Math.min(bottom, cy + radius + 1); y++) {
        const dx = Math.floor(Math.sqrt(radius ** 2 - (y - cy) ** 2));
        span(cx - dx, y, cx + dx + 1, ink);
      }
    },
    stamp(image, x, y, { scale = 1 } = {}) {
      blit(image, x, y, image.width * scale, image.height * scale, scale);
    },
    tile(image, x, y, w, h, { scale = 1 } = {}) { blit(image, x, y, w, h, scale); },
    clip(...box) {
      const [x, y, w, h] = box.length ? box : [0, 0, width, height] as const;
      rectangle(x, y, w, h);
      left = Math.max(0, x); top = Math.max(0, y);
      right = Math.min(width, x + w); bottom = Math.min(height, y + h);
    },
    palette(entries) {
      const next = normalizePalette(entries);
      if (next.length < colors.length && data.some(i => i >= next.length)) {
        throw new RangeError("Replacement palette is missing a used index");
      }
      colors = next;
    },
    remap(i, color) { colors[checkIndex(i, colors)] = normalize(color); },
    snapshot() { return { width, height, data: data.slice(), palette: colors.slice() }; },
  };
}

/** Compare displayed colors, including palette-only edits. */
export function diff(before: PixelSnapshot, after: PixelSnapshot): PixelDiff {
  const { width, height } = before;
  checkSize(width, height);
  if (width !== after.width || height !== after.height ||
      before.data.length !== width * height || after.data.length !== width * height) {
    throw new RangeError("Pixel snapshots require matching dimensions and one byte per cell");
  }
  const a = normalizePalette(before.palette), b = normalizePalette(after.palette);
  let changed = 0, left = width, top = height, right = -1, bottom = -1;
  for (let i = 0; i < before.data.length; i++) {
    if (a[checkIndex(before.data[i]!, a)] === b[checkIndex(after.data[i]!, b)]) continue;
    const x = i % width, y = Math.floor(i / width);
    changed++;
    left = Math.min(x, left); top = Math.min(y, top);
    right = Math.max(x, right); bottom = Math.max(y, bottom);
  }
  return { changed, bounds: changed ? { x: left, y: top, width: right - left + 1, height: bottom - top + 1 } : null };
}
