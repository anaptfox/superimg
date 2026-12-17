// Aperture — the original 90-frame Lottie mark, expressed as seekable vector
// geometry. The keyframes and their Bezier handles are authored in mark time.
import { Frame, Vector, vector, video, googleFont } from "@foxworth/superimg";
import { cubicBezier } from "@foxworth/superimg/stdlib";

const CHARCOAL = "#141210";
const BONE = "#F2EDE4";
const VERMILION = "#D8542F";
const travel = cubicBezier(0.6, 0, 0.32, 1);
const fire = cubicBezier(0.6, 0, 0.25, 1);
const settle = cubicBezier(0.5, 0, 0.4, 1);

export default video({
  duration: "6s",
  poster: "5s",
  fonts: [googleFont("Fraunces:wght@600"), googleFont("Inter:wght@400;600")],
  sample: {
    wordmark: "APERTURE",
    tagline: "Six blades, one opening",
    meta: "Vector · seek-driven, never played",
  },
  render(ctx) {
    const { std, width, height, data } = ctx;
    const t = ctx.director({ mark: "51%", lockup: "14%", hold: "35%" });
    const frame = 90 * t.in("mark");
    const key = (start: number, end: number, ease = travel) =>
      std.interpolate(frame, [start, end], [0, 1], ease);

    const blades = Array.from({ length: 6 }, (_, i) => {
      const start = 6 + i * 4;
      const p = key(start, start + 26);
      const radius = 208 - 104 * p;
      return vector.rect({
        id: `blade-${i}`, x: -71, y: -radius - 15, width: 142, height: 30,
        rx: 15, ry: 15, fill: BONE, opacity: key(start, start + 10),
        transform: { rotate: i * 60 - 34 * (1 - p) },
      });
    });
    const pulse = 1.18 * key(52, 66, fire) - 0.18 * key(66, 80, settle);
    const rim = 0.76 + 0.24 * key(0, 30);
    const lockupP = std.interpolate(t.in("lockup"), [0, 0.7], [0, 1], "easeOutCubic");
    const taglineP = std.interpolate(t.in("lockup"), [0.4, 1], [0, 1], "easeOutCubic");
    const metaP = std.interpolate(t.in("hold"), [0, 0.6], [0, 1], "easeOutCubic");
    const x = width / 2;
    const y = height / 2 - 80;
    const centered = { x, family: "Inter", fill: BONE, anchor: "middle" as const };
    return Frame(
      { id: "aperture-lockup", width, height, fill: CHARCOAL },
      Vector(
        { width, height },
        vector.group(
          { transform: { x, y, scale: 520 / 512 } },
          vector.circle({ id: "rim", cx: 0, cy: 0, r: 178 * rim, fill: "none", stroke: BONE, strokeWidth: 2.5 * rim, opacity: 0.34 * key(0, 16) }),
          ...blades,
          vector.circle({ id: "core", cx: 0, cy: 0, r: 46 * pulse, fill: VERMILION, opacity: key(52, 62) }),
        ),
        vector.rect({ x: x - 60 * lockupP, y: y + 280, width: 120 * lockupP, height: 1, fill: VERMILION, opacity: lockupP }),
        vector.text({ ...centered, y: y + 363 + 18 * (1 - lockupP), family: "Fraunces", size: 58, weight: 600, letterSpacing: 14, opacity: lockupP }, data.wordmark),
        vector.text({ ...centered, y: y + 407, size: 22, opacity: 0.55 * taglineP }, data.tagline),
        vector.text({ ...centered, y: height - 48, size: 16, letterSpacing: 4, opacity: 0.3 * metaP }, data.meta),
      ),
    );
  },
});
