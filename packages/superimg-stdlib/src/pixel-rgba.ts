//! Direct 32-bit straight RGBA8 pen. No palette cap; coordinates are logical pixels.
import { colord } from "colord";
import { checkSize } from "./pixel-size.js";
import type { PixelRegion } from "./pixel-tools.js";

/** Straight RGBA8 byte tuple `[r, g, b, a]`, opaque `[r, g, b]`, or any CSS color string. */
export type RgbaColor =
  | readonly [number, number, number, number]
  | readonly [number, number, number]
  | string;

function finite(...values: number[]): void {
  if (!values.every(Number.isFinite)) {
    throw new RangeError("Expected finite pixel coordinates and color values");
  }
}

function clampByte(value: number): number {
  return value <= 0 ? 0 : value >= 255 ? 255 : Math.round(value);
}

function parseRgbaColor(color: RgbaColor): [number, number, number, number] {
  if (typeof color === "string") {
    if (color.trim().toLowerCase() === "transparent") return [0, 0, 0, 0];
    const parsed = colord(color);
    if (!parsed.isValid()) throw new TypeError(`Invalid RGBA color "${color}"`);
    const { r, g, b, a } = parsed.toRgb();
    return [clampByte(r), clampByte(g), clampByte(b), clampByte(a * 255)];
  }
  if (Array.isArray(color) && (color.length === 3 || color.length === 4)) {
    const r = color[0]!;
    const g = color[1]!;
    const b = color[2]!;
    const a = color.length === 4 ? color[3]! : 255;
    finite(r, g, b, a);
    return [clampByte(r), clampByte(g), clampByte(b), clampByte(a)];
  }
  throw new TypeError("Invalid RGBA color: expected a CSS color string or [r, g, b, a?] tuple");
}

function bounds(x: number, y: number, w: number, h: number, width: number, height: number) {
  const left = Math.max(0, x);
  const top = Math.max(0, y);
  return {
    x: left,
    y: top,
    width: Math.max(0, Math.min(width, x + w) - left),
    height: Math.max(0, Math.min(height, y + h) - top),
  };
}

/** Create a direct RGBA8 drawing pen over a tightly packed, caller-owned byte buffer. */
export function createRgbaPen(data: Uint8Array, width: number, height: number) {
  checkSize(width, height);
  if (!(data instanceof Uint8Array) || data.length !== width * height * 4) {
    throw new RangeError(`Expected a Uint8Array of ${width * height * 4} RGBA8 bytes`);
  }

  const regions: PixelRegion[] = [];
  const ids = new Set<string>();

  function region(id: string, x: number, y: number, w: number, h: number): PixelRegion {
    finite(x, y, w, h);
    if (!id.trim() || ids.has(id)) {
      throw new RangeError("Expected a unique nonempty pixel region id: " + id);
    }
    if (w <= 0 || h <= 0) {
      throw new RangeError("Expected positive pixel region dimensions");
    }
    ids.add(id);
    const area = { id, x: Math.round(x), y: Math.round(y), width: Math.ceil(w), height: Math.ceil(h) };
    const visible = bounds(area.x, area.y, area.width, area.height, width, height);
    if (visible.width && visible.height) regions.push({ id, ...visible });
    return area;
  }

  function anchor(id: string, x: number, y: number): PixelRegion {
    return region(id, x, y, 1, 1);
  }

  function blendPixel(ix: number, iy: number, sr: number, sg: number, sb: number, saByte: number): void {
    if (saByte <= 0) return;
    const idx = (iy * width + ix) * 4;
    if (saByte >= 255 || data[idx + 3]! === 0) {
      data[idx] = sr;
      data[idx + 1] = sg;
      data[idx + 2] = sb;
      data[idx + 3] = saByte;
      return;
    }
    const sa = saByte / 255;
    const da = data[idx + 3]! / 255;
    const invSa = 1 - sa;
    const outA = sa + da * invSa;
    // Straight RGBA8 Porter-Duff source-over; un-premultiply by outA (> 0 since sa > 0).
    const daInvSa = da * invSa;
    data[idx] = clampByte((sr * sa + data[idx]! * daInvSa) / outA);
    data[idx + 1] = clampByte((sg * sa + data[idx + 1]! * daInvSa) / outA);
    data[idx + 2] = clampByte((sb * sa + data[idx + 2]! * daInvSa) / outA);
    data[idx + 3] = clampByte(outA * 255);
  }

  function clear(color?: RgbaColor): void {
    if (color === undefined) {
      data.fill(0);
      return;
    }
    const [r, g, b, a] = parseRgbaColor(color);
    if (r === g && g === b && b === a) {
      data.fill(r);
      return;
    }
    for (let i = 0; i < data.length; i += 4) {
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = a;
    }
  }

  function set(x: number, y: number, r: number, g: number, b: number, a = 255): void {
    finite(x, y, r, g, b, a);
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= width || iy < 0 || iy >= height) return;
    const idx = (iy * width + ix) * 4;
    data[idx] = clampByte(r);
    data[idx + 1] = clampByte(g);
    data[idx + 2] = clampByte(b);
    data[idx + 3] = clampByte(a);
  }

  function blend(x: number, y: number, r: number, g: number, b: number, a: number): void {
    finite(x, y, r, g, b, a);
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= width || iy < 0 || iy >= height) return;
    blendPixel(ix, iy, clampByte(r), clampByte(g), clampByte(b), clampByte(a));
  }

  function pixel(x: number, y: number, color: RgbaColor, tag?: { id: string }): void {
    finite(x, y);
    const [r, g, b, a] = parseRgbaColor(color);
    if (tag) anchor(tag.id, x, y);
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= width || iy < 0 || iy >= height) return;
    blendPixel(ix, iy, r, g, b, a);
  }

  function rect(x: number, y: number, w: number, h: number, color: RgbaColor): void {
    finite(x, y, w, h);
    const [r, g, b, a] = parseRgbaColor(color);
    const box = bounds(Math.round(x), Math.round(y), Math.ceil(w), Math.ceil(h), width, height);
    if (!box.width || !box.height || a === 0) return;
    if (a === 255) {
      for (let py = box.y; py < box.y + box.height; py++) {
        for (let px = box.x; px < box.x + box.width; px++) {
          const idx = (py * width + px) * 4;
          data[idx] = r;
          data[idx + 1] = g;
          data[idx + 2] = b;
          data[idx + 3] = 255;
        }
      }
      return;
    }
    for (let py = box.y; py < box.y + box.height; py++) {
      for (let px = box.x; px < box.x + box.width; px++) {
        blendPixel(px, py, r, g, b, a);
      }
    }
  }

  function line(x0: number, y0: number, x1: number, y1: number, color: RgbaColor): void {
    finite(x0, y0, x1, y1);
    const [r, g, b, a] = parseRgbaColor(color);
    if (a === 0) return;
    const steep = Math.abs(y1 - y0) > Math.abs(x1 - x0);
    let [a0, b0, a1, b1] = steep ? [y0, x0, y1, x1] : [x0, y0, x1, y1];
    if (a0 > a1) [a0, b0, a1, b1] = [a1, b1, a0, b0];
    const stop = Math.min(steep ? height : width, Math.round(a1) + 1);
    for (let i = Math.max(0, Math.round(a0)); i < stop; i++) {
      const t = a1 === a0 ? 0 : Math.max(0, Math.min(1, (i - a0) / (a1 - a0)));
      const j = Math.round(b0 + (b1 - b0) * t);
      if (j >= 0 && j < (steep ? width : height)) {
        const px = steep ? j : i;
        const py = steep ? i : j;
        blendPixel(px, py, r, g, b, a);
      }
    }
  }

  function oval(cx: number, cy: number, rx: number, ry: number, color: RgbaColor): void {
    finite(cx, cy, rx, ry);
    const [r, g, b, a] = parseRgbaColor(color);
    if (rx < 0 || ry < 0) throw new RangeError("Expected nonnegative radii");
    if (a === 0) return;
    const icx = Math.round(cx);
    const icy = Math.round(cy);
    const last = Math.min(height - 1, icy + Math.floor(ry));
    for (let row = Math.max(0, icy - Math.floor(ry)); row <= last; row++) {
      const ratio = ry === 0 ? 0 : (row - icy) / ry;
      const dx = Math.floor(rx * Math.sqrt(Math.max(0, 1 - ratio * ratio)));
      const xStart = Math.max(0, icx - dx);
      const xEnd = Math.min(width, icx + dx + 1);
      for (let px = xStart; px < xEnd; px++) {
        blendPixel(px, row, r, g, b, a);
      }
    }
  }

  function circle(cx: number, cy: number, radius: number, color: RgbaColor): void {
    oval(cx, cy, radius, radius, color);
  }

  return {
    clear,
    set,
    blend,
    pixel,
    dot: pixel,
    rect,
    line,
    oval,
    circle,
    anchor,
    region,
    regions,
  };
}

export type RgbaPen = ReturnType<typeof createRgbaPen>;
