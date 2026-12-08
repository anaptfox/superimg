import type { MediaElement } from "./node-types.js";
import { SVG_NUMBER, svgNumbers } from "./vector-numbers.js";

export interface Matrix {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function multiply(left: Matrix, right: Matrix): Matrix {
  return {
    a: left.a * right.a + left.c * right.b,
    b: left.b * right.a + left.d * right.b,
    c: left.a * right.c + left.c * right.d,
    d: left.b * right.c + left.d * right.d,
    e: left.a * right.e + left.c * right.f + left.e,
    f: left.b * right.e + left.d * right.f + left.f,
  };
}

function translate(x: number, y: number): Matrix {
  return { a: 1, b: 0, c: 0, d: 1, e: x, f: y };
}

function scale(x: number, y: number): Matrix {
  return { a: x, b: 0, c: 0, d: y, e: 0, f: 0 };
}

function rotate(degrees: number, originX = 0, originY = 0): Matrix {
  const radians = degrees * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const rotation = { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 };
  return multiply(
    translate(originX, originY),
    multiply(rotation, translate(-originX, -originY)),
  );
}

export function parseSvgTransform(value: string): Matrix | undefined {
  let result = IDENTITY;
  const pattern = /([a-zA-Z]+)\s*\(([^)]*)\)/g;
  let offset = 0;
  for (const match of value.matchAll(pattern)) {
    if (!/^[\s,]*$/.test(value.slice(offset, match.index))) return undefined;
    offset = match.index! + match[0].length;
    const values = svgNumbers(match[2]!);
    if (!/^[\s,]*$/.test(match[2]!.replace(new RegExp(SVG_NUMBER, "g"), "")) || !values.every(Number.isFinite)) return undefined;
    const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = values;
    let next: Matrix;
    switch (match[1]) {
      case "matrix": if (values.length !== 6) return undefined; next = { a, b, c, d, e, f }; break;
      case "translate": if (values.length < 1 || values.length > 2) return undefined; next = translate(a, b); break;
      case "scale": if (values.length < 1 || values.length > 2) return undefined; next = scale(a, values[1] ?? a); break;
      case "rotate": if (values.length !== 1 && values.length !== 3) return undefined; next = rotate(a, b, c); break;
      case "skewX": if (values.length !== 1) return undefined; next = { ...IDENTITY, c: Math.tan(a * Math.PI / 180) }; break;
      case "skewY": if (values.length !== 1) return undefined; next = { ...IDENTITY, b: Math.tan(a * Math.PI / 180) }; break;
      default: return undefined;
    }
    result = multiply(result, next);
  }
  return /^[\s,]*$/.test(value.slice(offset)) ? result : undefined;
}

export function transformMatrix(value: unknown): Matrix {
  if (typeof value === "string") return parseSvgTransform(value) ?? IDENTITY;
  if (!value || typeof value !== "object" || Array.isArray(value)) return IDENTITY;
  const t = value as Record<string, unknown>;
  const x = num(t.x) ?? 0;
  const y = num(t.y) ?? 0;
  const uniform = num(t.scale);
  const sx = num(t.scaleX) ?? uniform ?? 1;
  const sy = num(t.scaleY) ?? uniform ?? 1;
  const angle = num(t.rotate) ?? 0;
  const ox = num(t.originX) ?? 0;
  const oy = num(t.originY) ?? 0;
  return multiply(translate(x, y), multiply(rotate(angle, ox, oy), scale(sx, sy)));
}

export function vectorViewMatrix(el: MediaElement): Matrix {
  const layout = el.type === "VectorViewport"
    ? { x: num(el.props.x) ?? 0, y: num(el.props.y) ?? 0, width: num(el.props.width) ?? 0, height: num(el.props.height) ?? 0 }
    : el.layout ?? { x: 0, y: 0, width: 1920, height: 1080 };
  const raw = el.props.viewBox;
  const view = raw && typeof raw === "object" && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : undefined;
  if (el.type === "VectorViewport" && view === undefined) return translate(layout.x, layout.y);
  const vx = num(view?.x) ?? 0;
  const vy = num(view?.y) ?? 0;
  const vw = Math.max(1e-9, num(view?.width) ?? layout.width);
  const vh = Math.max(1e-9, num(view?.height) ?? layout.height);
  const sx = layout.width / vw;
  const sy = layout.height / vh;
  const aspect = typeof el.props.preserveAspectRatio === "string"
    ? el.props.preserveAspectRatio.trim()
    : el.props.fit === "fill" ? "none" : el.props.fit === "cover" ? "xMidYMid slice" : "xMidYMid meet";
  if (aspect === "none") {
    return { a: sx, b: 0, c: 0, d: sy, e: layout.x - vx * sx, f: layout.y - vy * sy };
  }
  const [align = "xMidYMid", sizing] = aspect.split(/\s+/);
  const uniform = sizing === "slice" ? Math.max(sx, sy) : Math.min(sx, sy);
  const ax = align.startsWith("xMin") ? 0 : align.startsWith("xMax") ? 1 : 0.5;
  const ay = align.endsWith("YMin") ? 0 : align.endsWith("YMax") ? 1 : 0.5;
  return {
    a: uniform, b: 0, c: 0, d: uniform,
    e: layout.x + (layout.width - vw * uniform) * ax - vx * uniform,
    f: layout.y + (layout.height - vh * uniform) * ay - vy * uniform,
  };
}
