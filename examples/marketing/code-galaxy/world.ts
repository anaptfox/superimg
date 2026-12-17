import { Vector, vector } from "@foxworth/superimg";

export const particleCount = 14_000;
const fract = (x: number) => x - Math.floor(x);
const palette = ["#f5e7ff", "#99dfff", "#7aa6ff", "#9872ed", "#b462dc", "#e394cd"];

// Keep fixed world coordinates across seeks. Only camera projection changes.
const stars = Array.from({ length: particleCount }, (_, i) => {
  const t = i / particleCount;
  const angle = t * 7.5 + (i % 4) * Math.PI / 2;
  const jitter = (fract(Math.sin(i * 12.9898) * 43758.5453) - 0.5) * 0.38 * (1 - t * 0.5);
  const radius = 0.15 + t ** 0.65 * 5.5 + jitter;
  const y = (fract(Math.sin(i * 78.233) * 43758.5453) - 0.5) * 0.35 * (1 - t);
  const band = Math.floor(t * palette.length);
  const bright = fract(Math.sin(i * 37.234) * 1325.72) > 0.94;
  return { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius, y, band, bright };
});

export function galaxy(width: number, height: number, progress: number) {
  const orbit = progress * Math.PI * 2;
  const angle = orbit + progress * Math.PI * 0.35;
  const sin = Math.sin(angle), cos = Math.cos(angle);
  const r = 10.5 - progress * 1.2, altitude = 12 + Math.sin(orbit) * 0.6;
  const distance = Math.hypot(r, altitude);
  const focal = height / (2 * Math.tan(Math.PI / 8));
  const cx = width / 2, cy = height / 2;
  const paths = Array<string>(palette.length * 2).fill("");
  // Project onto the orbiting camera's right/up axes. Batch equal paints
  // into paths so the scene has twelve draw operations for 14,000 points.
  for (const star of stars) {
    const radial = cos * star.x + sin * star.z;
    const scale = focal / (distance - (radial * r + star.y * altitude) / distance);
    const x = cx + (sin * star.x - cos * star.z) * scale;
    const y = cy + (radial * altitude - star.y * r) * scale / distance;
    const bucket = star.band + (star.bright ? palette.length : 0);
    paths[bucket] += `M${x.toFixed(1)} ${y.toFixed(1)}h0.1`;
  }
  const pointSize = (0.024 + 0.004 * Math.sin(orbit * 4)) * focal / distance;
  return Vector(
    { id: "galaxy", width, height, viewBox: { x: 0, y: 0, width, height } },
    ...paths.map((d, index) => {
      const bright = index >= palette.length;
      return vector.path({
        id: `stars-${index}`, d, fill: "none", stroke: palette[index % palette.length]!,
        strokeWidth: pointSize * (bright ? 2.1 : 1), strokeLinecap: "round", opacity: bright ? 1 : 0.72,
      });
    }),
    vector.circle({ id: "nucleus", cx, cy, r: 0.095 * (1 + 0.25 * Math.sin(orbit * 2)) * focal / distance, fill: "#fff5e6" }),
  );
}
