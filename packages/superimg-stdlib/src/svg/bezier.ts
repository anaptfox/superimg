import {
  cubicPoint,
  cubicTangent,
  normalizePath,
  pointAtProgress,
  angleAtProgress,
} from "./segments.js";
import { absolutize, parsePath } from "path-data-parser";

function r3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Cubic bezier segment as SVG path fragment (no leading M). */
export function cubic(p0: Point2D, c1: Point2D, c2: Point2D, p1: Point2D): string {
  return `M${r3(p0.x)},${r3(p0.y)} C${r3(c1.x)},${r3(c1.y)} ${r3(c2.x)},${r3(c2.y)} ${r3(p1.x)},${r3(p1.y)}`;
}

/** Quadratic bezier as SVG path (converted to cubic for consistency). */
export function quadratic(p0: Point2D, c: Point2D, p1: Point2D): string {
  const c1x = p0.x + (2 / 3) * (c.x - p0.x);
  const c1y = p0.y + (2 / 3) * (c.y - p0.y);
  const c2x = p1.x + (2 / 3) * (c.x - p1.x);
  const c2y = p1.y + (2 / 3) * (c.y - p1.y);
  return cubic(p0, { x: c1x, y: c1y }, { x: c2x, y: c2y }, p1);
}

/** Catmull-Rom spline through points → single closed/open path d string. */
export function smooth(points: Point2D[], tension = 0.5, closed = false): string {
  if (points.length < 2) return "";
  const parts: string[] = [`M${r3(points[0]!.x)},${r3(points[0]!.y)}`];
  const n = points.length;
  const last = closed ? n : n - 1;

  for (let i = 0; i < last; i++) {
    const p0 = points[(i - 1 + n) % n]!;
    const p1 = points[i % n]!;
    const p2 = points[(i + 1) % n]!;
    const p3 = points[(i + 2) % n]!;
    const c1x = p1.x + ((p2.x - p0.x) / 6) * tension;
    const c1y = p1.y + ((p2.y - p0.y) / 6) * tension;
    const c2x = p2.x - ((p3.x - p1.x) / 6) * tension;
    const c2y = p2.y - ((p3.y - p1.y) / 6) * tension;
    parts.push(`C${r3(c1x)},${r3(c1y)} ${r3(c2x)},${r3(c2y)} ${r3(p2.x)},${r3(p2.y)}`);
  }
  if (closed) parts.push("Z");
  return parts.join(" ");
}

export function pointAt(d: string, t: number): Point2D {
  return pointAtProgress(normalizePath(d), t);
}

export function tangentAt(d: string, t: number): number {
  return angleAtProgress(normalizePath(d), t);
}

/**
 * Sample points along one SVG elliptical arc using the endpoint-to-center
 * conversion from SVG 1.1 F.6.5. The shared normalizer rounds arc angles, so a
 * full-circle idiom (`A r r 0 1 1 x-0.001 y`) collapses there; the browser
 * still paints the whole ring, so bounds sample the arc directly.
 */
function arcSamples(
  x1: number, y1: number, rxIn: number, ryIn: number, phiDeg: number,
  largeArc: number, sweep: number, x2: number, y2: number,
): Point2D[] {
  if (x1 === x2 && y1 === y2) return [];
  let rx = Math.abs(rxIn), ry = Math.abs(ryIn);
  if (rx === 0 || ry === 0) return [{ x: x1, y: y1 }, { x: x2, y: y2 }];
  const phi = (phiDeg * Math.PI) / 180;
  const cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy;
  const y1p = -sin * dx + cos * dy;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const coef = (largeArc !== sweep ? 1 : -1) * Math.sqrt(Math.max(0, den === 0 ? 0 : num / den));
  const cxp = (coef * rx * y1p) / ry;
  const cyp = (-coef * ry * x1p) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number) =>
    Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const ux = (x1p - cxp) / rx, uy = (y1p - cyp) / ry;
  const vx = (-x1p - cxp) / rx, vy = (-y1p - cyp) / ry;
  const theta = angle(1, 0, ux, uy);
  let delta = angle(ux, uy, vx, vy);
  if (!sweep && delta > 0) delta -= Math.PI * 2;
  if (sweep && delta < 0) delta += Math.PI * 2;
  const steps = 64;
  const points: Point2D[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = theta + (delta * i) / steps;
    const ct = Math.cos(t), st = Math.sin(t);
    points.push({ x: cx + rx * ct * cos - ry * st * sin, y: cy + rx * ct * sin + ry * st * cos });
  }
  return points;
}

/** Endpoints of every arc command, tracked through absolute path data. */
function arcPoints(d: string): Point2D[] {
  const out: Point2D[] = [];
  let cx = 0, cy = 0, sx = 0, sy = 0;
  for (const seg of absolutize(parsePath(d))) {
    const v = seg.data;
    switch (seg.key) {
      case "M": cx = sx = v[0]!; cy = sy = v[1]!; break;
      case "H": cx = v[0]!; break;
      case "V": cy = v[0]!; break;
      case "Z": cx = sx; cy = sy; break;
      case "A":
        out.push(...arcSamples(cx, cy, v[0]!, v[1]!, v[2]!, v[3]!, v[4]!, v[5]!, v[6]!));
        cx = v[5]!; cy = v[6]!;
        break;
      default:
        if (v.length >= 2) { cx = v[v.length - 2]!; cy = v[v.length - 1]!; }
    }
  }
  return out;
}

/**
 * Rough axis-aligned bounds of a path (samples along length, plus sampled arc
 * extents). A zero-length path keeps the location of its first point.
 */
export function bounds(d: string): Bounds {
  const np = normalizePath(d);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const include = (p: Point2D) => {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  };
  if (np.totalLength > 0) {
    const samples = 32;
    for (let i = 0; i <= samples; i++) include(pointAtProgress(np, i / samples));
  } else {
    const first = np.rawSegments[0]?.data;
    if (first && first.length >= 2) include({ x: first[0]!, y: first[1]! });
  }
  if (/[Aa]/.test(d)) arcPoints(d).forEach(include);
  if (!Number.isFinite(minX)) return { x: 0, y: 0, width: 0, height: 0 };
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

