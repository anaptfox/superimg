/**
 * SVG path morphing — interpolate between two path d strings.
 *
 * Both paths must normalize to the same number and type of segments.
 * Use std.svg.shape generators for guaranteed-compatible shapes.
 *
 * @example
 * ```ts
 * const a = std.svg.shape.polygon(100, 100, 80, 10);
 * const b = std.svg.shape.star(100, 100, 80, 35, 5);
 * const d = std.svg.morph(a, b, timeline.progress);
 * // arc path (Manim path_along_arc feel):
 * const d2 = std.svg.morph(a, b, p, { arc: Math.PI / 2 });
 * ```
 */

import { normalizePath, serializePath, type Segment } from "./segments.js";

interface MorphPair {
  segA: Segment[];
  segB: Segment[];
}

const pairCache = new Map<string, MorphPair>();

function getMorphPair(pathA: string, pathB: string): MorphPair {
  const key = pathA + "|" + pathB;
  const cached = pairCache.get(key);
  if (cached) return cached;

  const npA = normalizePath(pathA);
  const npB = normalizePath(pathB);
  const segA = npA.rawSegments;
  const segB = npB.rawSegments;

  if (segA.length !== segB.length) {
    throw new Error(
      `svg.morph: paths must have the same number of segments after normalization. ` +
      `Path A has ${segA.length} segments, path B has ${segB.length}. ` +
      `Use std.svg.shape generators for compatible shapes.`,
    );
  }

  for (let i = 0; i < segA.length; i++) {
    const a = segA[i];
    const b = segB[i];
    if (!a || !b) continue;
    if (a.key !== b.key) {
      throw new Error(
        `svg.morph: segment ${i} type mismatch — path A has "${a.key}", path B has "${b.key}".`,
      );
    }
    if (a.data.length !== b.data.length) {
      throw new Error(
        `svg.morph: segment ${i} data length mismatch — path A has ${a.data.length} values, path B has ${b.data.length}.`,
      );
    }
  }

  const pair = { segA, segB };
  pairCache.set(key, pair);
  return pair;
}

export interface MorphOptions {
  /**
   * Arc rotation (radians) applied to the midpoint offset (Manim path_along_arc).
   * 0 = straight linear morph (default). π/2 = quarter-circle bow.
   */
  arc?: number;
}

/**
 * Interpolate path coordinates. With `arc`, midpoints swing off the chord
 * for more organic morph motion.
 */
export function morph(
  pathA: string,
  pathB: string,
  progress: number,
  opts: MorphOptions = {},
): string {
  const t = Math.max(0, Math.min(1, progress));
  const { segA, segB } = getMorphPair(pathA, pathB);
  const arc = opts.arc ?? 0;

  // Arc envelope: 0 at ends, 1 at mid
  const bow = arc !== 0 ? Math.sin(t * Math.PI) : 0;
  const cosA = arc !== 0 ? Math.cos(arc) : 1;
  const sinA = arc !== 0 ? Math.sin(arc) : 0;

  const result: Segment[] = segA.map((sa, i) => {
    const sb = segB[i]!;
    return {
      key: sa.key,
      data: sa.data.map((val: number, j: number) => {
        const target = sb.data[j] ?? val;
        const linear = val + (target - val) * t;
        if (bow === 0) return linear;
        // Pair x,y components: even index = x-ish, odd = y-ish when length even
        // Rotate (target-val) offset by arc and scale by bow for mid bulge
        const dx = target - val;
        // Use orthogonal component for bow: rotate delta by arc around midpoint path
        if (j % 2 === 0 && j + 1 < sa.data.length) {
          // x component — bow applied with y coupling on next index in same map pass
          const dy = (sb.data[j + 1] ?? sa.data[j + 1] ?? 0) - (sa.data[j + 1] ?? 0);
          const ox = dx * cosA - dy * sinA;
          return linear + ox * bow * 0.35;
        }
        if (j % 2 === 1) {
          const dxPrev = (sb.data[j - 1] ?? sa.data[j - 1] ?? 0) - (sa.data[j - 1] ?? 0);
          const dy = dx; // this component's delta
          const oy = dxPrev * sinA + dy * cosA;
          return linear + oy * bow * 0.35;
        }
        return linear;
      }),
    };
  });

  return serializePath(result);
}

/**
 * Position lerp with arc path (for element centers, not path d strings).
 * Returns { x, y } along an arc from a→b.
 */
export function arcPoint(
  from: { x: number; y: number },
  to: { x: number; y: number },
  progress: number,
  arcRadians = Math.PI / 2,
): { x: number; y: number } {
  const t = Math.max(0, Math.min(1, progress));
  const mx = from.x + (to.x - from.x) * t;
  const my = from.y + (to.y - from.y) * t;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const bow = Math.sin(t * Math.PI);
  // Perpendicular unit * arc magnitude
  const len = Math.hypot(dx, dy) || 1;
  const px = -dy / len;
  const py = dx / len;
  const mag = (arcRadians / (Math.PI / 2)) * (len * 0.35) * bow;
  return { x: mx + px * mag, y: my + py * mag };
}

interface CubicCurve {
  x0: number;
  y0: number;
  c1x: number;
  c1y: number;
  c2x: number;
  c2y: number;
  x1: number;
  y1: number;
}

interface CubicPath {
  curves: CubicCurve[];
  closed: boolean;
}

function pathToCubics(d: string): CubicPath {
  const np = normalizePath(d);
  const curves: CubicCurve[] = [];
  let cx = 0;
  let cy = 0;
  let startX = 0;
  let startY = 0;
  let closed = false;

  for (const seg of np.rawSegments) {
    switch (seg.key) {
      case "M": {
        cx = seg.data[0] ?? 0;
        cy = seg.data[1] ?? 0;
        startX = cx;
        startY = cy;
        break;
      }
      case "L": {
        const x1 = seg.data[0] ?? cx;
        const y1 = seg.data[1] ?? cy;
        curves.push({
          x0: cx,
          y0: cy,
          c1x: cx + (x1 - cx) / 3,
          c1y: cy + (y1 - cy) / 3,
          c2x: cx + ((x1 - cx) * 2) / 3,
          c2y: cy + ((y1 - cy) * 2) / 3,
          x1,
          y1,
        });
        cx = x1;
        cy = y1;
        break;
      }
      case "C": {
        const [c1x = cx, c1y = cy, c2x = cx, c2y = cy, x1 = cx, y1 = cy] = seg.data;
        curves.push({ x0: cx, y0: cy, c1x, c1y, c2x, c2y, x1, y1 });
        cx = x1;
        cy = y1;
        break;
      }
      case "Z": {
        closed = true;
        if (Math.hypot(startX - cx, startY - cy) > 1e-6) {
          curves.push({
            x0: cx,
            y0: cy,
            c1x: cx + (startX - cx) / 3,
            c1y: cy + (startY - cy) / 3,
            c2x: cx + ((startX - cx) * 2) / 3,
            c2y: cy + ((startY - cy) * 2) / 3,
            x1: startX,
            y1: startY,
          });
          cx = startX;
          cy = startY;
        }
        break;
      }
    }
  }

  if (curves.length === 0) {
    curves.push({
      x0: startX,
      y0: startY,
      c1x: startX,
      c1y: startY,
      c2x: startX,
      c2y: startY,
      x1: startX,
      y1: startY,
    });
  }
  return { curves, closed };
}

function cubicChordLength(c: CubicCurve): number {
  const chord = Math.hypot(c.x1 - c.x0, c.y1 - c.y0);
  const net =
    Math.hypot(c.c1x - c.x0, c.c1y - c.y0) +
    Math.hypot(c.c2x - c.c1x, c.c2y - c.c1y) +
    Math.hypot(c.x1 - c.c2x, c.y1 - c.c2y);
  return (chord + net) * 0.5;
}

/** Exact De Casteljau split of a cubic Bézier at t = 0.5. */
function splitCubicMid(c: CubicCurve): [CubicCurve, CubicCurve] {
  const x01 = (c.x0 + c.c1x) * 0.5;
  const y01 = (c.y0 + c.c1y) * 0.5;
  const x12 = (c.c1x + c.c2x) * 0.5;
  const y12 = (c.c1y + c.c2y) * 0.5;
  const x23 = (c.c2x + c.x1) * 0.5;
  const y23 = (c.c2y + c.y1) * 0.5;
  const x012 = (x01 + x12) * 0.5;
  const y012 = (y01 + y12) * 0.5;
  const x123 = (x12 + x23) * 0.5;
  const y123 = (y12 + y23) * 0.5;
  const mx = (x012 + x123) * 0.5;
  const my = (y012 + y123) * 0.5;
  return [
    { x0: c.x0, y0: c.y0, c1x: x01, c1y: y01, c2x: x012, c2y: y012, x1: mx, y1: my },
    { x0: mx, y0: my, c1x: x123, c1y: y123, c2x: x23, c2y: y23, x1: c.x1, y1: c.y1 },
  ];
}

function subdivideToCount(curves: readonly CubicCurve[], targetCount: number): CubicCurve[] {
  const list = curves.slice();
  while (list.length < targetCount) {
    let bestIdx = 0;
    let bestLen = -1;
    for (let i = 0; i < list.length; i++) {
      const len = cubicChordLength(list[i]!);
      if (len > bestLen) {
        bestLen = len;
        bestIdx = i;
      }
    }
    const [left, right] = splitCubicMid(list[bestIdx]!);
    list.splice(bestIdx, 1, left, right);
  }
  return list;
}

interface MorphCubicPair {
  curvesA: CubicCurve[];
  curvesB: CubicCurve[];
  closedA: boolean;
  closedB: boolean;
}

const morphPathCache = new Map<string, MorphCubicPair>();

function getMorphCubicPair(dA: string, dB: string): MorphCubicPair {
  const key = `${dA}\0${dB}`;
  const cached = morphPathCache.get(key);
  if (cached) return cached;

  const pA = pathToCubics(dA);
  const pB = pathToCubics(dB);
  const targetCount = Math.max(pA.curves.length, pB.curves.length);
  const curvesA = subdivideToCount(pA.curves, targetCount);
  const curvesB = subdivideToCount(pB.curves, targetCount);

  if (morphPathCache.size >= 256) {
    const firstKey = morphPathCache.keys().next().value;
    if (firstKey !== undefined) morphPathCache.delete(firstKey);
  }
  const pair: MorphCubicPair = {
    curvesA,
    curvesB,
    closedA: pA.closed,
    closedB: pB.closed,
  };
  morphPathCache.set(key, pair);
  return pair;
}

function fmtCoord(n: number): string {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? "0" : String(r);
}

/**
 * Pure deterministic SVG path morph between ANY two SVG path strings `dA` and `dB`.
 *
 * Unlike `std.svg.morph`, `morphPath` automatically normalizes mixed commands (`M/L/H/V/Q/T/S/A/C/Z`)
 * into cubic Bézier curves and subdivides the shorter path with exact De Casteljau splitting
 * so mismatched segment counts morph smoothly without throwing.
 */
export function morphPath(
  dA: string,
  dB: string,
  progress: number,
  opts: MorphOptions = {},
): string {
  const t = Math.max(0, Math.min(1, progress));
  if (t <= 0) return dA;
  if (t >= 1) return dB;

  const { curvesA, curvesB, closedA, closedB } = getMorphCubicPair(dA, dB);
  const arc = opts.arc ?? 0;
  const bow = arc !== 0 ? Math.sin(t * Math.PI) : 0;
  const cosA = arc !== 0 ? Math.cos(arc) : 1;
  const sinA = arc !== 0 ? Math.sin(arc) : 0;

  const lerpPt = (ax: number, ay: number, bx: number, by: number): [number, number] => {
    const lx = ax + (bx - ax) * t;
    const ly = ay + (by - ay) * t;
    if (bow === 0) return [lx, ly];
    const dx = bx - ax;
    const dy = by - ay;
    return [
      lx + (dx * cosA - dy * sinA) * bow * 0.35,
      ly + (dx * sinA + dy * cosA) * bow * 0.35,
    ];
  };

  const parts: string[] = [];
  const firstA = curvesA[0]!;
  const firstB = curvesB[0]!;
  const [sx, sy] = lerpPt(firstA.x0, firstA.y0, firstB.x0, firstB.y0);
  parts.push(`M${fmtCoord(sx)} ${fmtCoord(sy)}`);

  for (let i = 0; i < curvesA.length; i++) {
    const a = curvesA[i]!;
    const b = curvesB[i]!;
    const [c1x, c1y] = lerpPt(a.c1x, a.c1y, b.c1x, b.c1y);
    const [c2x, c2y] = lerpPt(a.c2x, a.c2y, b.c2x, b.c2y);
    const [x1, y1] = lerpPt(a.x1, a.y1, b.x1, b.y1);
    parts.push(
      `C${fmtCoord(c1x)} ${fmtCoord(c1y)} ${fmtCoord(c2x)} ${fmtCoord(c2y)} ${fmtCoord(x1)} ${fmtCoord(y1)}`,
    );
  }

  if (closedA && closedB) {
    parts.push("Z");
  }
  return parts.join(" ");
}
