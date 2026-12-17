import { Fill, Frame } from "@foxworth/superimg";

/** Size an elliptical glow in canvas fractions. A centered radial gradient
 * reaches the corners at √½ of its box size on each axis. */
export function radial(
  width: number, height: number,
  cx: number, cy: number, rx: number, ry: number,
  stops: string[],
) {
  const w = 2 * width * rx;
  const h = 2 * height * ry;
  return Frame(
    { width, height, overflow: "hidden" },
    Fill({
      x: width * cx - w / 2, y: height * cy - h / 2, width: w, height: h,
      gradient: { kind: "radial", stops: stops.map((color, i) => `${color} ${100 * i / ((stops.length - 1) * Math.SQRT2)}%`) },
    }),
  );
}
