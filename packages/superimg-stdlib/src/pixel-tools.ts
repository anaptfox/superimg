// A frame-local indexed pen. All geometry is expressed in logical cells.
import { bitmapText, measureText, type PixelTextOptions } from "./pixel-font.js";
import { checkSize } from "./pixel-size.js";
export { palette, type PaletteKeyframe, type PixelPalette } from "./pixel-palette.js";
export type { PixelTextOptions } from "./pixel-font.js";

export interface PixelPoint { x: number; y: number }
interface Box extends PixelPoint { width: number; height: number }
export interface PixelRegion extends Box { id: string }
interface Grid { width: number; height: number; data: Uint8Array }
export interface PixelSpriteTransform extends PixelPoint {
  /** Source cell placed at (x, y). If omitted, (x, y) is the top-left edge for scaled stamps. */
  originX?: number;
  originY?: number;
  /** Clockwise radians around the origin. */
  rotation?: number;
  scale?: number;
  transparent?: number;
  clip?: Box;
  /** Vertical displacement in source cells as a function of local X. */
  warpY?: (x: number) => number;
  /** Tag the bounding box of the visible, nontransparent cells. */
  id?: string;
}

export interface PixelCameraOptions {
  zoom: number;
  /** 0 leaves the view centered, 1 centers it on the target. */
  follow?: number;
  /** Palette index for samples outside the source. */
  fill?: number;
  /** Optional remapping of in-bounds samples at their original coordinates. */
  sample?: (index: number, x: number, y: number) => number;
}

export interface PixelCamera {
  readonly transform: PixelPoint & { zoom: number };
  /** Apply immediately to all existing drawings. Draw HUD elements afterwards. */
  focus(target: PixelPoint | string, options: PixelCameraOptions): void;
  /** Evaluate a tracked target at the current frame, interpolating magnification exponentially. */
  track(target: PixelPoint | string, options: Omit<PixelCameraOptions, "zoom"> & {
    zoom: readonly [number, number]; progress: number;
  }): void;
}

export interface PixelTools {
  draw: PixelPen;
  camera: PixelCamera;
  /** Visible annotation bounds in the current logical viewport. */
  regions: PixelRegion[];
}

function finite(...values: number[]) {
  if (!values.every(Number.isFinite)) throw new RangeError("Expected finite pixel coordinates");
}
function ink(value: number) {
  if (!Number.isInteger(value) || value < 0 || value > 255) throw new RangeError("Invalid pixel index " + value);
  return value;
}
function grid({data, width, height}: Grid) {
  checkSize(width, height);
  if (!(data instanceof Uint8Array) || data.length !== width * height) throw new RangeError("Expected one byte per cell");
}
function bounds(x: number, y: number, w: number, h: number, width: number, height: number) {
  const left = Math.max(0, x), top = Math.max(0, y);
  return { x: left, y: top, width: Math.max(0, Math.min(width, x + w) - left), height: Math.max(0, Math.min(height, y + h) - top) };
}

/** Draw into a tightly packed, caller-owned byte array. Fractional positions snap to the nearest cell. */
export function pixelPen(data: Uint8Array, width: number, height: number, ox = 0, oy = 0) {
  grid({data, width, height});
  finite(ox, oy);
  ox = Math.round(ox);
  oy = Math.round(oy);
  const regions: PixelRegion[] = [];
  const ids = new Set<string>();

  function region(id: string, x: number, y: number, w: number, h: number): PixelRegion {
    finite(x, y, w, h);
    if (!id.trim() || ids.has(id)) throw new RangeError("Expected a unique nonempty pixel region id: " + id);
    if (w <= 0 || h <= 0) throw new RangeError("Expected positive pixel region dimensions");
    ids.add(id);
    const area = {id, x: Math.round(x) + ox, y: Math.round(y) + oy, width: Math.ceil(w), height: Math.ceil(h)};
    const visible = bounds(area.x, area.y, area.width, area.height, width, height);
    if (visible.width && visible.height) regions.push({ id, ...visible });
    return area;
  }
  function anchor(id: string, x: number, y: number) { return region(id, x, y, 1, 1); }
  function pixel(x: number, y: number, color: number, tag?: {id: string}) {
    finite(x, y);
    ink(color);
    if (tag) anchor(tag.id, x, y);
    x = Math.round(x) + ox; y = Math.round(y) + oy;
    if (x >= 0 && x < width && y >= 0 && y < height) data[y * width + x] = color;
  }
  function rect(x: number, y: number, w: number, h: number, color: number) {
    finite(x, y, w, h);
    ink(color);
    const box = bounds(Math.round(x) + ox, Math.round(y) + oy, Math.ceil(w), Math.ceil(h), width, height);
    if (!box.width) return;
    for (let j = box.y; j < box.y + box.height; j++) {
      const start = j * width + box.x;
      data.fill(color, start, start + box.width);
    }
  }
  function line(x: number, y: number, endX: number, endY: number, color: number) {
    finite(x, y, endX, endY);
    ink(color);
    const steep = Math.abs(endY - y) > Math.abs(endX - x);
    let [a, b, c, d] = steep ? [y + oy, x + ox, endY + oy, endX + ox] : [x + ox, y + oy, endX + ox, endY + oy];
    if (a > c) [a, b, c, d] = [c, d, a, b];
    const stop = Math.min(steep ? height : width, Math.round(c) + 1);
    for (let i = Math.max(0, Math.round(a)); i < stop; i++) {
      const t = c === a ? 0 : Math.max(0, Math.min(1, (i - a) / (c - a)));
      const j = Math.round(b + (d - b) * t);
      if (j >= 0 && j < (steep ? width : height)) data[steep ? i * width + j : j * width + i] = color;
    }
  }
  function oval(x: number, y: number, rx: number, ry: number, color: number) {
    finite(x, y, rx, ry);
    ink(color);
    if (rx < 0 || ry < 0) throw new RangeError("Expected nonnegative radii");
    const cx = Math.round(x), cy = Math.round(y);
    const last = Math.min(height - 1, cy + oy + Math.floor(ry));
    for (let row = Math.max(0, cy + oy - Math.floor(ry)); row <= last; row++) {
      const ratio = ry === 0 ? 0 : (row - oy - cy) / ry;
      const dx = Math.floor(rx * Math.sqrt(Math.max(0, 1 - ratio * ratio)));
      rect(cx - dx, row - oy, dx * 2 + 1, 1, color);
    }
  }
  function circle(x: number, y: number, radius: number, color: number) { oval(x, y, radius, radius, color); }

  /** Even-odd fill. Horizontal runs include both rounded intersections. */
  function polygon(points: readonly number[] | readonly PixelPoint[], color: number) {
    const p: number[] = [];
    for (const point of points) {
      if (typeof point === "number") p.push(point);
      else p.push(point.x, point.y);
    }
    if (p.length < 6 || p.length % 2 || !p.every(Number.isFinite)) throw new RangeError("Expected at least three finite coordinate pairs");
    ink(color);
    let low = Infinity, high = -Infinity;
    for (let i = 1; i < p.length; i += 2) { low = Math.min(low, p[i]!); high = Math.max(high, p[i]!); }
    const cuts: number[] = [];
    for (let row = Math.max(0, Math.ceil(low + oy)); row < Math.min(height, high + oy); row++) {
      const y = row - oy;
      cuts.length = 0;
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        const a = p[i + 1]!, b = p[j + 1]!;
        if ((a > y) !== (b > y)) cuts.push(p[i]! + (p[j]! - p[i]!) * (y - a) / (b - a));
      }
      cuts.sort((a, b) => a - b);
      for (let i = 0; i < cuts.length; i += 2) {
        const x = Math.round(cuts[i]!);
        rect(x, y, Math.round(cuts[i + 1]!) - x + 1, 1, color);
      }
    }
  }
  function poly(color: number, ...pairs: number[]) { polygon(pairs, color); }
  function text(x: number, y: number, value: string, color: number, options?: PixelTextOptions) {
    finite(x, y);
    ink(color);
    bitmapText(rect, x, y, value, color, options);
  }
  function sprite(source: Grid, options: PixelSpriteTransform) {
    grid(source);
    const {x, y, originX = 0, originY = 0, rotation = 0, scale = 1, transparent, clip, warpY, id} = options;
    finite(x, y, originX, originY, rotation, scale);
    if (scale <= 0) throw new RangeError("Expected a positive sprite scale");
    if (transparent !== undefined) ink(transparent);
    if (clip) finite(clip.x, clip.y, clip.width, clip.height);
    const area = clip ? bounds(Math.round(clip.x) + ox, Math.round(clip.y) + oy, Math.ceil(clip.width), Math.ceil(clip.height), width, height)
      : {x:0, y:0, width, height};
    const cos = Math.cos(rotation) / scale, sin = Math.sin(rotation) / scale;
    // Integer enlargement of an unanchored stamp must cover exactly scale × scale cells per texel.
    const edge = originX === 0 && originY === 0 && options.originX === undefined && options.originY === undefined && rotation === 0;
    const offset = edge ? (scale - 1) / 2 : 0;
    const centerX = x + ox + offset, centerY = y + oy + offset;
    let firstX = area.x, firstY = area.y, lastX = area.x + area.width, lastY = area.y + area.height;
    if (!warpY) {
      // Bound inverse sampling to the rotated source footprint. A displacement callback
      // can move arbitrarily far, so its only bound is the explicit destination clip.
      const radiusX = Math.max(Math.abs(originX + .5), Math.abs(source.width - .5 - originX));
      const radiusY = Math.max(Math.abs(originY + .5), Math.abs(source.height - .5 - originY));
      const extentX = scale * (Math.abs(Math.cos(rotation)) * radiusX + Math.abs(Math.sin(rotation)) * radiusY);
      const extentY = scale * (Math.abs(Math.sin(rotation)) * radiusX + Math.abs(Math.cos(rotation)) * radiusY);
      firstX = Math.max(firstX, Math.floor(centerX - extentX));
      firstY = Math.max(firstY, Math.floor(centerY - extentY));
      lastX = Math.min(lastX, Math.ceil(centerX + extentX) + 1);
      lastY = Math.min(lastY, Math.ceil(centerY + extentY) + 1);
    }
    const src = source.data.buffer === data.buffer ? new Uint8Array(source.data) : source.data;
    let l = width, t = height, r = -1, b = -1;
    for (let j = firstY; j < lastY; j++) {
      for (let i = firstX; i < lastX; i++) {
        const dx = i - centerX, dy = j - centerY;
        const u = Math.round(dx * cos + dy * sin + originX);
        if (u < 0 || u >= source.width) continue;
        const shift = warpY ? warpY(u - originX) : 0;
        if (!Number.isFinite(shift)) throw new RangeError("Expected a finite sprite displacement");
        const v = Math.round(dy * cos - dx * sin + originY - shift);
        if (v < 0 || v >= source.height) continue;
        const color = src[v * source.width + u]!;
        if (color === transparent) continue;
        data[j * width + i] = color;
        if (id !== undefined) { l = Math.min(i, l); t = Math.min(j, t); r = Math.max(i, r); b = Math.max(j, b); }
      }
    }
    if (id !== undefined && r >= 0) region(id, l - ox, t - oy, r - l + 1, b - t + 1);
  }
  return { pixel, dot: pixel, rect, line, oval, circle, poly, polygon, sprite, text, measureText, anchor, region, regions };
}

export type PixelPen = ReturnType<typeof pixelPen>;

export function createPixelTools({ data, width, height }: Grid): PixelTools {
  const draw = pixelPen(data, width, height);
  const { regions } = draw;
  const cx = Math.floor(width / 2), cy = Math.floor(height / 2);
  let transform = { x: cx, y: cy, zoom: 1 };
  function focus(target: PixelPoint | string, { zoom, fill = 0, follow = 1, sample }: PixelCameraOptions) {
    const found = typeof target === "string" ? regions.find(r => r.id === target) : undefined;
    if (typeof target === "string" && !found) throw new RangeError("Unknown or offscreen pixel target " + target);
    const point = typeof target === "string" ? {x: found!.x + (found!.width - 1) / 2, y: found!.y + (found!.height - 1) / 2} : target;
    finite(point.x, point.y, zoom, follow);
    ink(fill);
    if (zoom <= 0 || follow < 0 || follow > 1) throw new RangeError("Expected positive zoom and follow in [0, 1]");
    const centerX = cx + (point.x - cx) * follow, centerY = cy + (point.y - cy) * follow;
    const src = new Uint8Array(data);
    for (let row = 0; row < height; row++) {
      const y = Math.round(centerY + (row - cy) / zoom);
      for (let col = 0; col < width; col++) {
        const x = Math.round(centerX + (col - cx) / zoom);
        let value = fill;
        if (x >= 0 && y >= 0 && x < width && y < height) {
          value = src[y * width + x]!;
          if (sample) value = ink(sample(value, x, y));
        }
        data[row * width + col] = value;
      }
    }
    // Rounding samples from [k - 0.5, k + 0.5) gives these half-open projected edges.
    const projectX = (x: number) => Math.ceil(cx + (x - 0.5 - centerX) * zoom);
    const projectY = (y: number) => Math.ceil(cy + (y - 0.5 - centerY) * zoom);
    for (let i = regions.length - 1; i >= 0; i--) {
      const r = regions[i]!, x = projectX(r.x), y = projectY(r.y);
      const box = bounds(x, y, projectX(r.x + r.width) - x, projectY(r.y + r.height) - y, width, height);
      if (box.width && box.height) regions[i] = { id: r.id, ...box };
      else regions.splice(i, 1);
    }
    transform = { x: transform.x + (centerX - cx) / transform.zoom, y: transform.y + (centerY - cy) / transform.zoom, zoom: transform.zoom * zoom };
  }
  const camera: PixelCamera = {
    get transform() { return {...transform}; },
    focus,
    track(target, {zoom: [a, b], progress, ...options}) {
      finite(a, b, progress);
      if (a <= 0 || b <= 0) throw new RangeError("Expected positive zoom endpoints");
      focus(target, {...options, zoom: a * (b / a) ** Math.min(1, Math.max(0, progress))});
    },
  };
  return {draw, camera, regions};
}
