// Choreographed Hero — Cast & Relate, Stagger Wave, Origin-Aware Pop & Tabular Ticker
// 4s · 1920x1080 · editorial tone

import {
  Fill,
  Frame,
  Safe,
  Stack,
  Text,
  googleFont,
  video,
} from "@foxworth/superimg";
import {
  composeMotion,
  easeInCubic,
  numberTicker,
  stagger,
} from "@foxworth/superimg/stdlib";

interface MetricCard {
  readonly id: string;
  readonly label: string;
  readonly target: number;
  readonly suffix: string;
  readonly detail: string;
}

const METRICS: readonly MetricCard[] = [
  { id: "latency", label: "FIRST FRAME", target: 14, suffix: "ms", detail: "easeOutUi deceleration" },
  { id: "cascade", label: "WAVE CAP", target: 320, suffix: "ms", detail: "non-uniform stagger.wave" },
  { id: "settle", label: "HOLD RATIO", target: 55, suffix: "%", detail: "settled reading floor" },
];

const BG = "#0B1020";
const SURFACE = "#121A30";
const BORDER = "1px solid rgba(148, 163, 184, 0.22)";
const INK = "#F8FAFC";
const MUTED = "#94A3B8";
const ACCENT = "#38BDF8";

export default video({
  size: { width: 1920, height: 1080 },
  duration: "4.2s",
  fonts: [
    googleFont("Plus+Jakarta+Sans:wght@500;600;700;800"),
    googleFont("JetBrains+Mono:wght@500;600"),
  ],
  sample: {
    eyebrow: "MOTION VOCABULARY · CAST & RELATE",
    headline: "One Lead. Quiet Support.",
    subtitle: "Wave stagger, origin-aware pop, and locked tabular counters.",
    badge: "ORIGIN: BOTTOM LEFT",
  },

  render(ctx) {
    const { data, width, height } = ctx;
    const d = ctx.director(
      { enter: "0.9s", hold: "2.7s", exit: "0.6s" },
      { tone: "editorial" },
    );

    // 1. Cast: Lead -> Support -> Decoration
    const lead = d.cast("lead", { id: "hero-title", y: 30 });
    const eyebrow = d.cast("decoration", { id: "hero-eyebrow" });
    const subtitle = d.after(lead, { id: "hero-subtitle", overlap: "0.25s", y: 16 });
    const originBadge = d.landWith(lead, {
      id: "hero-origin-badge",
      origin: "bottom left",
      scale: 0.92,
    });

    // 2. Stagger wave for supporting metric cards (container stays Static)
    const enterP = d.in("enter");
    const exitP = easeInCubic(d.in("exit"));
    const exitOpacity = 1 - exitP;
    const wave = stagger.wave([...METRICS], enterP, {
      windowSeconds: 0.9,
      eachMs: 55,
      capMs: 320,
      from: "start",
      maxStaggered: 3,
    });

    const fontSans = "'Plus Jakarta Sans', system-ui, sans-serif";
    const fontMono = "'JetBrains Mono', ui-monospace, monospace";

    return Frame(
      { id: "stage", width, height },
      Fill({ color: BG }),
      Fill({
        gradient: {
          kind: "radial",
          at: "24% 28%",
          size: "65% 65%",
          stops: ["rgba(56, 189, 248, 0.16)", "rgba(11, 16, 32, 0)"],
        },
      }),
      Safe(
        { id: "safe-area", preset: "broadcast" },
        Stack(
          {
            id: "hero-stack",
            width: "fill",
            height: "fill",
            justify: "space-between",
            pad: { x: 24, y: 20 },
          },
          // Top row: Decoration eyebrow + Origin-aware landing badge
          Stack(
            { id: "top-bar", direction: "row", width: "fill", align: "center", justify: "space-between" },
            Text(
              {
                id: "eyebrow",
                size: 18,
                weight: 600,
                letterSpacing: 2.2,
                color: ACCENT,
                fontFamily: fontMono,
                motion: eyebrow,
              },
              data.eyebrow,
            ),
            Frame(
              {
                id: "origin-pill",
                origin: "bottom left",
                pad: { x: 18, y: 10 },
                radius: 999,
                fill: "rgba(56, 189, 248, 0.14)",
                style: { border: "1px solid rgba(56, 189, 248, 0.45)" },
                motion: originBadge,
              },
              Text(
                {
                  id: "origin-pill-text",
                  size: 15,
                  weight: 600,
                  letterSpacing: 1.4,
                  color: INK,
                  fontFamily: fontMono,
                },
                data.badge,
              ),
            ),
          ),

          // Center hero block: Lead headline + Overlapping Support subtitle
          Stack(
            { id: "focal-block", gap: 20, width: "fill" },
            Text(
              {
                id: "headline",
                variant: "display",
                size: 104,
                weight: 800,
                lineHeight: 1.04,
                letterSpacing: -3,
                color: INK,
                maxWidth: 1320,
                fontFamily: fontSans,
                motion: lead,
              },
              data.headline,
            ),
            Text(
              {
                id: "subtitle",
                variant: "body",
                size: 30,
                weight: 500,
                lineHeight: 1.38,
                color: MUTED,
                maxWidth: 1040,
                fontFamily: fontSans,
                motion: subtitle,
              },
              data.subtitle,
            ),
          ),

          // Bottom row: Static container, staggered wave cards with tabular numerals
          Stack(
            { id: "metrics-row", direction: "row", gap: 24, width: "fill" },
            ...wave.map((slot) => {
              const card = slot.item;
              const p = slot.progress;
              const enterMotion = {
                y: (1 - p) * 18,
                scale: 0.94 + 0.06 * p,
                opacity: p,
              };
              const exitMotion = exitP > 0 ? { y: -exitP * 12, opacity: exitOpacity } : {};
              const cardMotion = composeMotion(enterMotion, exitMotion);
              const tick = numberTicker(0, card.target, p, { decimals: 0 });

              return Frame(
                {
                  id: `metric-card-${card.id}`,
                  width: 472,
                  height: 176,
                  pad: { x: 28, y: 24 },
                  radius: 18,
                  fill: SURFACE,
                  origin: "bottom left",
                  style: { border: BORDER },
                  motion: cardMotion,
                },
                Stack(
                  { id: `metric-inner-${card.id}`, gap: 10 },
                  Text(
                    {
                      id: `metric-label-${card.id}`,
                      size: 15,
                      weight: 600,
                      letterSpacing: 1.8,
                      color: ACCENT,
                      fontFamily: fontMono,
                    },
                    card.label,
                  ),
                  Text(
                    {
                      id: `metric-value-${card.id}`,
                      size: 52,
                      weight: 800,
                      color: INK,
                      tabularNums: true,
                      fontFamily: fontSans,
                    },
                    `${tick.formatted}${card.suffix}`,
                  ),
                  Text(
                    {
                      id: `metric-detail-${card.id}`,
                      size: 18,
                      weight: 500,
                      color: MUTED,
                      fontFamily: fontSans,
                    },
                    card.detail,
                  ),
                ),
              );
            }),
          ),
        ),
      ),
    );
  },
});
