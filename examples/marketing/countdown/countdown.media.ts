import { radial } from "../../radial.js";
// Countdown — a mechanical split-flap board counting down to a moment.
// Film: night station wall, bone flaps on ink cards, one vermillion signal.

import { video, Frame, Fill, Stack, Text, Vector, vector, googleFont } from "@foxworth/superimg";

export interface CountdownData extends Record<string, unknown> {
  /** Small line above the board — what we are counting toward. */
  eyebrow: string;
  /** How many flaps fall before the moment lands. */
  steps: number;
  /** The word the last flap settles on. */
  moment: string;
}

const WALL = "#141210";
const WALL_LOW = "#0B0A09";
const CARD = "#211E1A";
const CARD_LIP = "#2C2823";
const BONE = "#EFE7D6";
const DUST = "#8A8073";
const SIGNAL = "#D2472B";

/** Fraction of each countdown slot held before the flap starts falling. */
const FLIP_START = 0.34;

interface FaceOpts {
  width: number;
  height: number;
  text: string;
}

function glyphSize(text: string, width: number, height: number): number {
  if (text.length <= 1) return height * 0.74;
  return Math.min(height * 0.42, (width * 0.84) / (text.length * 0.66));
}

/** One half of a flap card. `half` picks which slice of the glyph shows. */
function face(opts: FaceOpts, half: "top" | "bottom", scaleY = 1, shade = 0) {
  const { width, height, text } = opts;
  const isTop = half === "top";
  const size = glyphSize(text, width, height);
  const h = height / 2 * scaleY;
  if (h <= 0) return null;
  const hinge = isTop ? h : 0;
  return Frame(
    {
      width, y: height / 2 - hinge, height: h, overflow: "hidden", fill: CARD,
      ...(isTop && scaleY < 1 ? { shadow: { offsetY: 12, blur: 24, color: `rgba(0,0,0,${0.35 * (1 - scaleY)})` } } : {}),
    },
    Frame({ width, height: 1, y: isTop ? 0 : h - 1, fill: CARD_LIP }),
    Vector(
      { width, height: h },
      vector.text({
        x: width / 2, y: hinge, anchor: "middle", dominantBaseline: "central",
        family: "Archivo", weight: 800, size, fill: BONE,
        letterSpacing: size * (text.length > 1 ? 0.02 : -0.03),
        transform: { scaleY, originY: hinge },
      }, text),
    ),
    Fill({ color: "#000", style: { opacity: Math.max(0, shade) } }),
  );
}

interface FlapOpts {
  width: number;
  height: number;
  current: string;
  next: string;
  /** 0 = current fully shown, 1 = next fully shown. */
  topFall: number;
  bottomRise: number;
}

function flapCard(o: FlapOpts, knock: number) {
  const { width, height, topFall, bottomRise } = o;
  const cur = { width, height, text: o.current };
  const nxt = { width, height, text: o.next };
  return Frame(
    {
      id: "flap", x: 28, y: 28, width, height, overflow: "hidden", radius: Math.round(width * 0.055),
      motion: { scale: knock, style: `transform:scale(${knock})` },
    },
    face(nxt, "top"),
    face(cur, "bottom"),
    face(cur, "top", 1 - topFall, 0.55 * topFall),
    face(nxt, "bottom", bottomRise, 0.5 * (1 - bottomRise)),
    Frame({ y: height / 2 - 2, width, height: 4, fill: WALL_LOW, style: { opacity: 0.9 } }),
    Frame({ x: width / 2 - 9, y: height / 2 - 9, width: 18, height: 18, radius: 9, fill: WALL_LOW }),
  );
}

export default video<CountdownData>({
  duration: "6s",
  size: { width: 1080, height: 1920 },
  poster: "5.2s",
  fonts: [googleFont("Archivo:wght@600;800"), googleFont("DM+Mono:wght@400;500")],
  sample: {
    eyebrow: "Doors open in",
    steps: 4,
    moment: "LIVE",
  },
  render(ctx) {
    const { std, width, height, data } = ctx;
    const steps = Math.max(1, Math.min(9, Math.round(Number.isFinite(data.steps) ? data.steps : 4)));
    const faces = [
      ...Array.from({ length: steps }, (_, i) => String(steps - i)),
      data.moment.toUpperCase(),
    ];

    const t = ctx.director({ count: "64%", land: "12%", hold: "24%" });

    const countP = t.in("count");
    const landP = t.in("land");
    const holdP = t.in("hold");
    const landed = landP > 0 || holdP > 0;

    const slot = countP * steps;
    const index = Math.min(steps - 1, Math.floor(slot));
    const local = slot - index;
    const rawFlip = local > FLIP_START ? (local - FLIP_START) / (1 - FLIP_START) : 0;
    const flip = countP >= 1 ? 1 : rawFlip;

    const current = landed ? faces[steps]! : faces[index]!;
    const next = landed ? faces[steps]! : faces[index + 1]!;
    const topFall = landed
      ? 1
      : std.interpolate(std.clamp01(flip / 0.5), [0, 1], [0, 1], "easeInQuad");
    const bottomRise = landed ? 1 : std.spring(0, 1, std.clamp01((flip - 0.5) / 0.5), "snappy");

    const cardW = Math.round(width * 0.62);
    const cardH = Math.round(cardW * 1.18);

    // The board takes a small mechanical knock when a flap lands.
    const knock = landed
      ? std.spring(0.965, 1, std.clamp01(landP / 0.6), "snappy")
      : 1 - 0.008 * std.clamp01((flip - 0.55) / 0.45) * (1 - flip);

    const boardMotion = t.motion({
      id: "board",
      during: "count",
      at: "0%",
      for: "14%",
      y: 34,
      scale: 0.97,
    });
    const eyebrowMotion = t.motion({
      id: "caption",
      during: "count",
      at: "4%",
      for: "12%",
      y: 14,
    });

    const tickW = Math.round((cardW - (steps - 1) * 14) / steps);
    const railProgress = landed ? steps : Math.min(steps, Math.floor(slot) + (flip > 0.5 ? 1 : 0));

    const underline = Math.round(
      cardW * std.interpolate(std.clamp01(landP / 0.75), [0, 1], [0, 1], "easeOutExpo"),
    );

    const signalGlow = landed
      ? 0.35 + 0.25 * Math.sin(std.clamp01(landP + holdP) * Math.PI * 2.2)
      : 0;

    return Frame(
      { id: "wall", width: "fill", height: "fill" },
      Fill({ color: WALL_LOW }),
      radial(width, height, 0.5, 0.34, 1.2, 0.9, [WALL, WALL_LOW]),
      Vector(
        { id: "grain", width, height },
        ...Array.from({ length: Math.ceil(width / 7) }, (_, i) =>
          vector.rect({ x: i * 7, y: 0, width: 1, height, fill: "rgba(255,255,255,0.020)" }),
        ),
      ),
      Stack(
        {
          id: "board",
          width: "fill",
          height: "fill",
          direction: "column",
          align: "center",
          justify: "center",
          gap: 46,
        },
        Stack(
          { id: "caption", width: cardW, height: 54, direction: "column", align: "center", gap: 14, motion: landed ? undefined : eyebrowMotion },
          Text(
            {
              variant: "label",
              size: 30,
              weight: 500,
              color: DUST,
              letterSpacing: 9,
              fontFamily: "'DM Mono', ui-monospace, monospace",
            },
            data.eyebrow.toUpperCase(),
          ),
          Frame({ width: 120, height: 2, fill: `${DUST}55` }),
        ),
        Frame(
          {
            id: "case",
            width: cardW + 56,
            height: cardH + 56,
            radius: 34,
            fill: "rgba(255,255,255,0.028)",
            style: {
              border: `1px solid rgba(239,231,214,0.10)`,
            },
            shadow: { offsetY: 40, blur: 90, color: "rgba(0,0,0,0.55)" },
            motion: landed ? undefined : boardMotion,
          },
          flapCard({ width: cardW, height: cardH, current, next, topFall, bottomRise }, knock),
        ),
        Frame(
          { width: cardW, height: 6 },
          Frame({
            x: Math.round((cardW - underline) / 2),
            y: 0,
            width: Math.max(1, underline),
            height: 6,
            radius: 3,
            fill: SIGNAL,
            style: {
              opacity: underline > 0 ? 1 : 0,
            },
            shadow: { blur: 26, color: `rgba(210,71,43,${signalGlow.toFixed(3)})` },
          }),
        ),
        Stack(
          { id: "rail", width: cardW, height: 6, direction: "row", gap: 14, align: "center" },
          ...Array.from({ length: steps }, (_, i) =>
            Frame({
              key: i,
              width: tickW,
              height: 6,
              radius: 3,
              fill: i < railProgress ? SIGNAL : "rgba(239,231,214,0.14)",
            }),
          ),
        ),
      ),
    );
  },
});
