import { vector } from "@foxworth/superimg";

/** SuperImg-owned lockup. One geometry, many paints. Do not move the mark. */

export const CREAM = "#F3E6C8";
export const INK = "#16120E";
export const RUST = "#C45C26";
export const TEAL = "#2A6B62";
export const PINK = "#E23E6B";

export type PaintName =
  | "cream"
  | "noir"
  | "riso"
  | "split"
  | "bit"
  | "neon"
  | "bauhaus"
  | "ink"
  | "smash";

export const TOUR: PaintName[] = [
  "cream",
  "noir",
  "riso",
  "split",
  "bit",
  "neon",
  "bauhaus",
  "ink",
  "smash",
];

export function ringLeft(cx: number, cy: number, r: number): string {
  return `M ${cx},${cy - r} A ${r} ${r} 0 0 0 ${cx},${cy + r}`;
}

export function ringRight(cx: number, cy: number, r: number): string {
  return `M ${cx},${cy - r} A ${r} ${r} 0 0 1 ${cx},${cy + r}`;
}

export function bar(cx: number, cy: number, r: number): string {
  const x = cx + r * 0.15;
  const w = r * 0.92;
  const h = r * 0.22;
  return `M ${x},${cy - h / 2} h ${w} v ${h} h ${-w} z`;
}

export interface MarkGeom {
  cx: number;
  cy: number;
  r: number;
  wordY: number;
  size: number;
}

export function geom(width: number, height: number): MarkGeom {
  const size = Math.min(width, height);
  const cx = width / 2;
  const cy = height * 0.46;
  const r = size * 0.18;
  return { cx, cy, r, wordY: cy + r + size * 0.08, size };
}

export function paintMark(
  name: PaintName,
  g: MarkGeom,
  { width, height, smashShift, scale }: { width: number; height: number; smashShift: number; scale: number },
) {
  const left = ringLeft(g.cx, g.cy, g.r);
  const right = ringRight(g.cx, g.cy, g.r);
  const background = name === "bit" ? "#0B1220" : name === "neon" ? "#07070C"
    : name === "smash" || name === "noir" ? INK : CREAM;
  const ink = name === "bit" ? "#7CFF6B" : name === "noir" || name === "neon" || name === "smash" ? CREAM : INK;
  const tracking = name === "noir" ? 0.5 : name === "bit" ? 0.62 : name === "smash" ? 0.7 : name === "ink" ? 0.28 : 0.42;
  const stroke = {
    fill: "none",
    strokeWidth: g.r * (name === "bit" ? 0.2 : name === "ink" ? 0.18 : 0.14),
    strokeLinecap: "square" as const,
  };
  const mark = (color: string, rightColor = color) => vector.group({},
    vector.path({ d: left, ...stroke, stroke: color }),
    vector.path({ d: right, ...stroke, stroke: rightColor }),
    vector.path({ d: bar(g.cx, g.cy, g.r), fill: color }),
  );
  const art = [];
  if (name === "noir" || name === "ink") {
    for (let x = g.cx - g.r * 2; x < g.cx + g.r * 3; x += name === "ink" ? 6 : 9) {
      art.push(vector.line({ x1: x, y1: g.cy - g.r * 1.6, x2: x + g.r * 1.4, y2: g.cy + g.r * 1.6,
        stroke: ink, strokeWidth: 1.2, opacity: 0.35 }));
    }
  } else if (name === "riso" || name === "split") {
    const riso = name === "riso";
    const x = riso ? 3 : 2.5;
    const y = riso ? 2 : 0;
    art.push(
      vector.group({ opacity: 0.7, transform: { x: -x, y } }, mark(riso ? PINK : "#FF2A2A")),
      vector.group({ opacity: 0.7, transform: { x, y: -y } }, mark(riso ? TEAL : "#2A6BFF")),
    );
  } else if (name === "neon") {
    art.push(vector.path({ d: left, ...stroke, stroke: RUST, feather: 6 }),
      vector.path({ d: right, ...stroke, stroke: RUST, feather: 6 }));
  } else if (name === "bauhaus") {
    art.push(vector.circle({ cx: g.cx - g.r, cy: g.cy, r: g.r * 0.55, fill: RUST }),
      vector.circle({ cx: g.cx + g.r * 0.2, cy: g.cy - g.r * 0.7, r: g.r * 0.35, fill: TEAL }));
  }
  if (name !== "riso") {
    art.push(vector.group({ transform: { x: smashShift } }, mark(ink, name === "smash" ? RUST : ink)));
  }
  const size = g.size * 0.055;
  return vector.group(
    { transform: { scale, originX: g.cx, originY: g.cy } },
    vector.rect({ x: 0, y: 0, width, height, fill: background }),
    ...art,
    vector.text({ x: g.cx, y: g.wordY, anchor: "middle", fill: ink, family: "Fraunces, Palatino, Georgia, serif",
      size, weight: 600, letterSpacing: size * tracking }, "SUPERIMG"),
  );
}
