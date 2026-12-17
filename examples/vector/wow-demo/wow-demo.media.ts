import { define, Frame, Fill, Vector, vector, svgFragment, googleFont } from "@foxworth/superimg";

/**
 * Fourier Series — a chain of rotating circles (epicycles) whose tip traces
 * out a square wave. The classic 3Blue1Brown "wow" moment.
 *
 * Phases (tracker windows):
 *   intro  — title + equation fade in
 *   grid   — coordinate grid + axes draw on
 *   circles— epicycle chain appears, growing from center
 *   spin   — circles rotate, pen drops, wave begins tracing
 *   reveal — wave fully drawn, equation pulses
 *   hold   — everything settles, glow
 */

const ACCENT = "#4a9eff"; // the one accent color: electric blue
const TRACE = "#ffd24a"; // warm gold for the traced wave (high contrast on blue)
const DIM = "#2a3550";

// Number of harmonics in the square-wave Fourier sum.
const HARMONICS = 6;
// How many full rotations the system performs during the spin phase.
const REVOLUTIONS = 2;

// Square wave Fourier coefficients: only odd harmonics, amplitude 4/(nπ).
function harmonics() {
  const list: { n: number; amp: number }[] = [];
  for (let k = 0; k < HARMONICS; k++) {
    const n = 2 * k + 1; // 1, 3, 5, ...
    list.push({ n, amp: 4 / (n * Math.PI) });
  }
  return list;
}

export default define({
  poster: "10s",
  config: {
    width: 1920,
    height: 1080,
    fps: 30,
    duration: "11s",
    fonts: [googleFont("Inter:wght@400;600;800")],
  },

  render(ctx) {
    const { std, width, height, timeline } = ctx;

    const beat = (start: number, end: number) =>
      std.interpolate(timeline.progress, [start, end], [0, 1], "easeInOutCubic");
    const t = {
      intro: beat(0, 0.18), grid: beat(0.08, 0.3), circles: beat(0.22, 0.42),
      spin: beat(0.38, 0.86), reveal: beat(0.72, 0.92), hold: beat(0.9, 1),
    };

    // --- Layout: epicycle drawing on the left, wave trace on the right ---
    // Circles are anchored around (cx, cy) in pixel space.
    const cx = width * 0.27;
    const cy = height / 2;
    const unit = height * (150 / 1080); // pixels per amplitude unit

    // Coordinate system for the wave on the right half.
    const left = width * 0.45;
    const right = width * 0.953;
    const top = cy - unit * 1.6;
    const bottom = cy + unit * 1.6;
    const toPixel = (x: number, y: number) => ({
      px: left + (right - left) * x / (4 * Math.PI), py: cy - y * unit,
    });

    const hs = harmonics();

    // Rotation angle of the fundamental circle.
    const theta = t.spin * REVOLUTIONS * 2 * Math.PI;

    // --- Build the epicycle chain (pixel space) ---
    let px = cx;
    let py = cy;
    const circleEls: string[] = [];
    const radiusEls: string[] = [];

    // Stagger circle appearance so the chain "grows" outward.
    const growth = std.stagger(hs.length, t.circles, { duration: 0.4, easing: "easeOutCubic" });

    hs.forEach((h, i) => {
      const r = h.amp * unit;
      // Each circle fades/scales in slightly after the previous one.
      const eased = growth[i] ?? 0;

      const nextX = px + Math.cos(h.n * theta) * r * eased;
      const nextY = py - Math.sin(h.n * theta) * r * eased;

      // Circle outline
      const cOpacity = 0.18 + 0.22 * eased;
      circleEls.push(
        `<circle cx="${px.toFixed(2)}" cy="${py.toFixed(2)}" r="${(r * eased).toFixed(2)}" ` +
          `fill="none" stroke="${ACCENT}" stroke-width="1.5" opacity="${cOpacity.toFixed(3)}"/>`
      );
      // Radius arm
      radiusEls.push(
        `<line x1="${px.toFixed(2)}" y1="${py.toFixed(2)}" x2="${nextX.toFixed(2)}" y2="${nextY.toFixed(2)}" ` +
          `stroke="${ACCENT}" stroke-width="2" opacity="${(0.5 * eased).toFixed(3)}"/>` +
          `<circle cx="${px.toFixed(2)}" cy="${py.toFixed(2)}" r="3.5" fill="${ACCENT}" opacity="${(0.7 * eased).toFixed(3)}"/>`
      );

      px = nextX;
      py = nextY;
    });

    // The pen tip after the full chain.
    const tipX = px;
    const tipY = py;
    // The math y-value the tip represents (in coords units).
    const tipMathY = (cy - tipY) / unit;

    // --- The traced wave (gold) ---
    // x-position in math coords corresponds to elapsed angle.
    // We trace from x=0 up to the current angle so the pen "writes" the curve.
    // The math x-value (angle) up to which the wave is drawn.
    const tMax = theta;
    const waveColor = TRACE;

    let waveEl = "";
    let connectorEl = "";
    let penEl = "";
    if (t.spin > 0.001) {
      // Partial Fourier square wave as a function of phase a (radians).
      const fourier = (a: number) => {
        let s = 0;
        for (const [i, h] of hs.entries()) s += h.amp * (growth[i] ?? 0) * Math.sin(h.n * a);
        return s;
      };
      // Build path from x=0 to current tMax. The wave is drawn at the
      // current rotation's far edge so it appears to scroll out of the gears.
      const samples = 260;
      const parts: string[] = [];
      for (let i = 0; i <= samples; i++) {
        const a = (i / samples) * tMax;
        const y = fourier(a);
        const { px: wx, py: wy } = toPixel(a, y);
        parts.push(`${i === 0 ? "M" : "L"} ${wx.toFixed(2)} ${wy.toFixed(2)}`);
      }
      waveEl = `<path d="${parts.join(" ")}" fill="none" stroke="${waveColor}" stroke-width="3.5" stroke-linecap="round" opacity="0.95"/>`;

      // Connector line from the spinning tip to the current end of the wave.
      const { px: startX, py: startY } = toPixel(tMax, tipMathY);
      connectorEl =
        `<line x1="${tipX.toFixed(2)}" y1="${tipY.toFixed(2)}" x2="${startX.toFixed(2)}" y2="${startY.toFixed(2)}" ` +
        `stroke="${std.color.alpha(waveColor, 0.4)}" stroke-width="1.5" stroke-dasharray="4 5"/>`;
      // Glowing pen heads at both ends.
      penEl =
        `<circle cx="${tipX.toFixed(2)}" cy="${tipY.toFixed(2)}" r="6" fill="${waveColor}"/>` +
        `<circle cx="${tipX.toFixed(2)}" cy="${tipY.toFixed(2)}" r="13" fill="none" stroke="${waveColor}" stroke-width="1" opacity="0.4"/>` +
        `<circle cx="${startX.toFixed(2)}" cy="${startY.toFixed(2)}" r="5.5" fill="${waveColor}"/>`;
    }

    // --- Grid + axes (subtle, behind everything on the wave side) ---
    const axis = "#46506a";
    const label = { family: "monospace", size: 12, fill: axis, opacity: t.grid };
    const guide = { stroke: DIM, strokeWidth: 0.5, opacity: t.grid };
    const grid = [
      vector.line({ x1: left, y1: cy, x2: left + (right - left) * t.grid, y2: cy, stroke: axis, strokeWidth: 1.5 }),
      vector.line({ x1: left, y1: top, x2: left, y2: top + (bottom - top) * t.grid, stroke: axis, strokeWidth: 1.5 }),
      ...[1, 2, 3, 4].flatMap(k => {
        const x = toPixel(k * Math.PI, 0).px;
        return [
          vector.line({ x1: x, x2: x, y1: top, y2: bottom, ...guide }),
          vector.line({ x1: x, x2: x, y1: cy - 5, y2: cy + 5, stroke: axis, strokeWidth: 1.2 }),
          vector.text({ x, y: cy + 19, anchor: "middle", ...label }, k === 1 ? "π" : `${k}π`),
        ];
      }),
      ...[-1.5, -1, -0.5, 0.5, 1, 1.5].flatMap(v => {
        const y = toPixel(0, v).py;
        return [
          vector.line({ x1: left, x2: right, y1: y, y2: y, ...guide }),
          vector.line({ x1: left - 5, x2: left + 5, y1: y, y2: y, stroke: axis, strokeWidth: 1.2 }),
          vector.text({ x: left - 9, y: y + 4, anchor: "end", ...label }, v.toFixed(1)),
        ];
      }),
    ];

    // Faint target square-wave outline (where the trace is heading).
    const ghostParts: string[] = [];
    {
      const samples = 200;
      let pen = false;
      for (let i = 0; i <= samples; i++) {
        const a = (i / samples) * (4 * Math.PI);
        const y = a % (2 * Math.PI) < Math.PI ? 1 : -1;
        const { px: gx, py: gy } = toPixel(a, y);
        ghostParts.push(`${pen ? "L" : "M"} ${gx.toFixed(2)} ${gy.toFixed(2)}`);
        pen = true;
      }
    }
    const ghostEl = `<path d="${ghostParts.join(" ")}" fill="none" stroke="${std.color.alpha(
      "#ffffff",
      0.08
    )}" stroke-width="2" opacity="${(0.6 * t.spin).toFixed(3)}"/>`;

    // --- Text + equation ---
    const titleOpacity = t.intro;
    const titleY = std.interpolate(t.intro, [0, 1], [30, 0], "easeOutCubic");

    const eqPulse = 1 + 0.05 * Math.sin(timeline.progress * Math.PI * 2) * t.reveal;
    const glow = 0.15 + 0.25 * t.hold;
    const center = width / 2;
    const baseline = height - 120;
    const math = (value: string, dx: number, dy: number, size = 40) =>
      vector.text({ x: center + dx, y: baseline + dy, family: "serif", size, fill: "#eef2ff", anchor: "middle" }, value);
    const title = { family: "Inter", weight: 800, fill: "#f5f7ff", size: 54, x: 90 };

    return Frame(
      { id: "fourier-epicycles", width, height, overflow: "hidden" },
      Fill({ gradient: { kind: "radial", at: "50% 45%", stops: ["#12182a 0%", "#0a0a0f 70%"] } }),
      Fill({ gradient: { kind: "radial", at: "27% 52%", stops: [`${std.color.alpha(ACCENT, glow)} 0%`, "rgba(74,158,255,0) 38%"] } }),
      Vector(
        { width, height },
        ...grid,
        ...svgFragment([ghostEl, waveEl, connectorEl, ...circleEls, ...radiusEls, penEl].join("")),
        vector.group(
          { opacity: titleOpacity },
          vector.text({ ...title, y: 89 + titleY, size: 26, weight: 600, letterSpacing: 6, fill: ACCENT }, "FOURIER SERIES"),
          vector.text({ ...title, y: 145 + titleY }, "Circles that"),
          vector.text({ ...title, y: 202 + titleY }, "draw a square wave"),
        ),
        // Lay out the fixed Fourier expression as two fractions and a bounded sum.
        vector.group(
          { opacity: std.clamp01(t.intro * 1.4), transform: { scale: eqPulse, originX: center, originY: baseline } },
          math("f(x) =", -191, 12),
          math("4", -106, -10), math("π", -106, 35),
          vector.rect({ x: center - 124, y: baseline, width: 36, height: 2, fill: "#eef2ff" }),
          math("∞", -47, -31, 25), math("∑", -47, 16, 53), math("k=0", -47, 49, 22),
          math("sin((2k+1)x)", 115, -10), math("2k+1", 115, 37),
          vector.rect({ x: center - 6, y: baseline, width: 242, height: 2, fill: "#eef2ff" }),
        ),
        vector.text(
          { family: "Inter", x: center, y: height - 40, anchor: "middle", size: 18, fill: "#6b7795", letterSpacing: 2, opacity: 0.8 * t.reveal },
          `${HARMONICS} rotating terms · tip traces the partial sum`,
        ),
      ),
    );
  },
});
