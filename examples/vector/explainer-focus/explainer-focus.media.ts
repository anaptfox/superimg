/**
 * Derivative of sine — pedagogical explainer
 *
 * Lesson: the derivative of sin x is cos x
 * (slope of the sine wave is the cosine wave).
 *
 * APIs in service of the story:
 * director phases · plot progress · equation crossfade ·
 * peak marker · camera zoom · dual curves
 */
import { define, Frame, Vector, vector, googleFont } from "@foxworth/superimg";

/**
 * Percent phases (sum 100%) so director is robust for full video + single-frame stills.
 * At duration 12s: ~1.2 / 1.8 / 1.3 / 1.8 / 1.0 / 1.2 / 1.8 / 1.9s holds.
 */
const PHASES = {
  axes: "10%",
  curve: "15%",
  name: "11%",
  peak: "15%",
  zoom: "8%",
  match: "10%",
  cos: "15%",
  hold: "16%",
} as const;

export default define({
  sample: {
    title: "Derivative of sine",
  },
  config: {
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 12,
    background: "#0b1020",
    fonts: [googleFont("IBM+Plex+Sans:wght@400;600")],
  },
  render(ctx) {
    const { std, width, height } = ctx;
    const t = ctx.director(PHASES);

    const family = "IBM Plex Sans";
    const left = 120, right = width - 100, top = 100, bottom = height - 150;
    const limit = Math.PI * 1.15;
    const px = (x: number) => left + (x + limit) / (2 * limit) * (right - left);
    const py = (y: number) => top + (1.55 - y) / 3.1 * (bottom - top);

    // Phase locals
    const axesP = t.in("axes");
    const curveP = t.in("curve");
    const nameP = t.in("name");
    const peakP = t.in("peak");
    const zoomP = t.in("zoom");
    const matchP = t.in("match");
    const cosP = t.in("cos");
    const holdP = t.in("hold");

    // Peak of sin at π/2
    const peakX = Math.PI / 2;
    const peakY = 1;
    const peakPx = { px: px(peakX), py: py(peakY) };

    // Camera: idle → zoom to peak → ease back for dual-curve overview
    let camProgress = 0;
    if (peakP > 0 || zoomP > 0) {
      // ease in during peak/zoom
      camProgress = std.interpolate(
        Math.max(peakP * 0.35, zoomP),
        [0, 1],
        [0, 1],
        "easeInOutCubic",
      );
    }
    if (cosP > 0 || holdP > 0) {
      // Return to the authored full-graph view so both curves fit.
      const back = std.interpolate(Math.max(cosP, holdP), [0, 1], [1, 0], "easeInOutCubic");
      camProgress = back;
    }
    // Fit a 320 × 280 box around the peak with 18% margin on each side.
    const zoom = Math.min(4, width / (320 * 1.36), height / (280 * 1.36));
    const cam = {
      x: width / 2 + (peakPx.px - width / 2) * camProgress,
      y: height / 2 + (peakPx.py - height / 2) * camProgress,
      scale: 1 + (zoom - 1) * camProgress,
    };
    const axes = vector.group(
      { opacity: axesP },
      ...["−π", "−π/2", "0", "π/2", "π"].flatMap((label, i) => {
        const x = px((i - 2) * Math.PI / 2);
        return [
          vector.line({ x1: x, x2: x, y1: top, y2: bottom, stroke: i === 2 ? "#64748b" : "#1e293b" }),
          vector.text({ x, y: py(0) + 26, family, size: 17, fill: "#94a3b8", anchor: "middle" }, label),
        ];
      }),
      ...[-1, -0.5, 0, 0.5, 1].flatMap(value => [
        vector.line({ x1: left, x2: right, y1: py(value), y2: py(value), stroke: value === 0 ? "#64748b" : "#1e293b" }),
        vector.text({ x: left - 12, y: py(value) + 6, anchor: "end", family, size: 17, fill: "#94a3b8" }, String(value)),
      ]),
    );

    function curve(id: string, fn: (x: number) => number, progress: number, stroke: string, opacity: number) {
      if (progress <= 0) return null;
      const count = Math.ceil(progress * 320);
      const d = Array.from({ length: count + 1 }, (_, i) => {
        const x = -limit + 2 * limit * progress * i / count;
        return `${i === 0 ? "M" : "L"}${px(x).toFixed(2)} ${py(fn(x)).toFixed(2)}`;
      }).join(" ");
      return vector.path({ id, d, fill: "none", stroke, strokeWidth: 3.5, opacity });
    }
    const cosReveal = cosP;
    const peakShow = std.interpolate(curveP, [0.92, 1], [0, 1]);
    const tanP = std.interpolate(peakP, [0, 0.35], [0, 1], "easeOutCubic") * (1 - matchP);
    const ringP = std.interpolate(peakP, [0.15, 0.55], [0, 1], "easeOutCubic");
    const amber = "#fbbf24";
    const tip = { cx: peakPx.px, cy: peakPx.py };

    // Keep the mathematical labels outside the camera transform.
    const titleOp = std.interpolate(axesP, [0, 0.5], [0, 1], "easeOutCubic");
    const legendOp = std.interpolate(cosReveal, [0.3, 0.6], [0, 1], "easeOutCubic");
    const slopeOp = std.interpolate(peakP, [0.45, 0.7], [0, 1], "easeOutCubic") * (1 - matchP);
    const camera = { x: width / 2 - cam.x * cam.scale, y: height / 2 - cam.y * cam.scale, scale: cam.scale };
    const formula = { x: width / 2, y: height - 80, anchor: "middle" as const, size: 44, family, fill: "#f8fafc" };
    const legend = { x: width - 80, anchor: "end" as const, family, size: 16, opacity: legendOp };
    return Frame(
      { id: "sine-derivative", width, height, overflow: "hidden", fill: "#0b1020" },
      Vector(
        { width, height },
        vector.group(
          { transform: camera },
          axes,
          curve("sine", Math.sin, curveP, "#38bdf8", cosP > 0 ? 0.4 - 0.08 * cosP : 1),
          curve("cosine", Math.cos, cosReveal, "#f472b6", 1),
          vector.line({ x1: px(peakX - 0.85), x2: px(peakX - 0.85 + 1.7 * tanP), y1: tip.cy, y2: tip.cy, stroke: amber, strokeWidth: 3, opacity: 0.95 * tanP }),
          vector.circle({ ...tip, r: 8, fill: amber, opacity: peakShow }),
          vector.text({ x: tip.cx - 16, y: tip.cy - 14, anchor: "end", family, size: 16, fill: amber, opacity: peakShow }, "max"),
          vector.circle({ ...tip, r: 48 * ringP, stroke: amber, strokeWidth: 2.5, fill: "none", opacity: ringP * (1 - matchP) }),
        ),
        vector.text({
          x: camera.x + (peakPx.px + 28) * cam.scale,
          y: camera.y + (peakPx.py - 32) * cam.scale,
          size: 22, weight: 600, family, fill: "#fde68a", opacity: slopeOp,
        }, "slope = 0"),
        vector.text({ x: width / 2, y: 57, anchor: "middle", size: 17, family, weight: 600, letterSpacing: 2.38, opacity: titleOp, fill: "#94a3b8" }, ctx.data.title.toUpperCase()),
        vector.text({ ...legend, y: 114, fill: "#38bdf8" }, "—  f(x) = sin x"),
        vector.text({ ...legend, y: 142, fill: "#f472b6" }, "—  f′(x) = cos x"),
        vector.text({ ...formula, opacity: nameP * (1 - matchP) }, "f(x) = sin x"),
        vector.text({ ...formula, opacity: matchP }, "f′(x) = cos x"),
      ),
    );
  },
});
