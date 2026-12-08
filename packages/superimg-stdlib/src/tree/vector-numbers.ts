/** SVG numbers allow exponents and a leading sign without a preceding separator. */
export const SVG_NUMBER = "[+-]?(?:\\d*\\.\\d+|\\d+\\.?\\d*)(?:[eE][+-]?\\d+)?";

export function svgNumbers(value: string): number[] {
  return Array.from(value.matchAll(new RegExp(SVG_NUMBER, "g")), match => Number(match[0]));
}

const numericStrings = new Set([
  "d", "points", "viewBox", "transform", "gradientTransform", "patternTransform",
  "x", "y", "x1", "x2", "y1", "y2", "cx", "cy", "r", "rx", "ry", "fx", "fy", "fr",
  "width", "height", "dx", "dy", "rotate", "opacity", "fillOpacity", "fill-opacity",
  "strokeWidth", "stroke-width", "strokeOpacity", "stroke-opacity", "strokeDasharray",
  "stroke-dasharray", "strokeDashoffset", "stroke-dashoffset", "size", "font-size",
  "letterSpacing", "letter-spacing", "pathLength", "textLength", "offset", "stopOpacity",
  "stop-opacity", "stdDeviation", "baseFrequency", "numOctaves", "seed", "scale",
]);

export function nonFiniteVectorAttributes(props: Record<string, unknown>): string[] {
  const invalidNumber = /(?:NaN|Infinity)/i;
  function invalid(value: unknown, scanString: boolean): boolean {
    if (typeof value === "number") return !Number.isFinite(value);
    if (typeof value === "string") return scanString &&
      (invalidNumber.test(value) || svgNumbers(value).some(number => !Number.isFinite(number)));
    if (Array.isArray(value)) return value.some(entry => invalid(entry, scanString));
    // Inspect structured geometry without traversing unrelated author data.
    return scanString && !!value && typeof value === "object" &&
      Object.values(value).some(entry => typeof entry === "number" && !Number.isFinite(entry));
  }
  return Object.entries(props).filter(([key, value]) => invalid(value, numericStrings.has(key))).map(([key]) => key);
}
