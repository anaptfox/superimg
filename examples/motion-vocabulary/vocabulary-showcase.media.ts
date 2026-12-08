// Vocabulary Showcase — 2x2 Grid of Motion Primitives
// 5s · 1920x1080 · apple tone · materialize, reveal, float+composeMotion, arc+squashStretch+Apple spring

import {
  Fill,
  Frame,
  Safe,
  Stack,
  Text,
  Vector,
  googleFont,
  vector,
  video,
} from "@foxworth/superimg";
import {
  arc,
  composeMotion,
  easeOutUi,
  float,
  squashStretch,
} from "@foxworth/superimg/stdlib";

const BG = "#090D16";
const CARD_BG = "#111827";
const CARD_BORDER = "1px solid rgba(148, 163, 184, 0.2)";
const INK = "#F8FAFC";
const MUTED = "#94A3B8";
const CYAN = "#38BDF8";
const VIOLET = "#A78BFA";
const EMERALD = "#34D399";
const AMBER = "#FBBF24";

export default video({
  size: { width: 1920, height: 1080 },
  duration: "5s",
  fonts: [
    googleFont("Plus+Jakarta+Sans:wght@500;600;700;800"),
    googleFont("JetBrains+Mono:wght@500;600"),
  ],
  sample: {
    title: "Motion Vocabulary",
    subtitle: "Four distinct motion signatures from @foxworth/superimg/stdlib and ctx.director()",
  },

  render(ctx) {
    const { data, width, height, timeline } = ctx;
    const d = ctx.director(
      { enter: "0.9s", hold: "3.4s", exit: "0.7s" },
      { tone: "apple" },
    );

    const headerLead = d.cast("lead", { id: "showcase-title", y: 22 });
    const headerSub = d.after(headerLead, { id: "showcase-sub", overlap: "0.2s", y: 12 });

    // 1. Materialize (soft blur <= 20px + scale >= 0.9 + opacity)
    const materializeMotion = d.enter("materialize", {
      id: "demo-materialize",
      blur: 8,
      scale: 0.94,
    });

    // 2. Clip Reveal (directional inset wipe without layout shift)
    const revealMotion = d.enter("reveal", {
      id: "demo-reveal",
      clip: { from: "left" },
    });

    // 3. Ambient float composed onto director entrance
    const floatEnter = d.enter("rise", { id: "demo-float-enter", y: 20 });
    const bob = float(timeline.seconds, { amplitude: 8, period: "2.6s" });
    const floatMotion = composeMotion(floatEnter, bob);

    // 4. Arc + Squash & Stretch + Apple duration/bounce spring
    const arcP = easeOutUi(d.in("enter"));
    const arcStep = arc({ x: -48, y: 18 }, { x: 0, y: 0 }, arcP, { bend: -48 });
    const arcSpeed = Math.sin(arcP * Math.PI) * 600;
    const bounceDeform = squashStretch(arcSpeed, { maxAmount: 0.14, axis: "y" });
    const appleSpringBadge = d.enter("pop", {
      id: "demo-apple-spring",
      origin: "bottom center",
      scale: 0.92,
      easing: { duration: 0.65, bounce: 0.24 },
    });
    const arcMotion = composeMotion(arcStep, bounceDeform, {
      opacity: appleSpringBadge.opacity,
    });

    const fontSans = "'Plus Jakarta Sans', system-ui, sans-serif";
    const fontMono = "'JetBrains Mono', ui-monospace, monospace";
    const tileW = 736;
    const tileH = 336;

    return Frame(
      { id: "stage", width, height },
      Fill({ color: BG }),
      Fill({
        gradient: {
          kind: "radial",
          at: "50% 18%",
          size: "75% 60%",
          stops: ["rgba(167, 139, 250, 0.14)", "rgba(9, 13, 22, 0)"],
        },
      }),
      Safe(
        { id: "safe-area", preset: "broadcast" },
        Stack(
          {
            id: "showcase-root",
            width: "fill",
            height: "fill",
            gap: 28,
            pad: { x: 16, y: 12 },
          },
          // Header
          Stack(
            { id: "header", gap: 8 },
            Text(
              {
                id: "title",
                variant: "display",
                size: 56,
                weight: 800,
                letterSpacing: -1.5,
                color: INK,
                fontFamily: fontSans,
                motion: headerLead,
              },
              data.title,
            ),
            Text(
              {
                id: "subtitle",
                variant: "body",
                size: 22,
                weight: 500,
                color: MUTED,
                fontFamily: fontSans,
                motion: headerSub,
              },
              data.subtitle,
            ),
          ),

          // 2x2 Grid (static containers; inner demos own their motion)
          Stack(
            { id: "grid", gap: 28, width: "fill" },
            // Row 1
            Stack(
              { id: "grid-row-1", direction: "row", gap: 28, width: "fill" },
              // Tile 1: Materialize
              Frame(
                {
                  id: "tile-materialize",
                  width: tileW,
                  height: tileH,
                  pad: 28,
                  radius: 20,
                  fill: CARD_BG,
                  style: { border: CARD_BORDER },
                },
                Stack(
                  { id: "tile-1-stack", width: "fill", height: "fill", justify: "space-between" },
                  Stack(
                    { id: "tile-1-head", gap: 6 },
                    Text(
                      { id: "tile-1-tag", size: 14, weight: 600, letterSpacing: 1.8, color: CYAN, fontFamily: fontMono },
                      "01 · MATERIALIZE",
                    ),
                    Text(
                      { id: "tile-1-desc", size: 20, weight: 500, color: MUTED, fontFamily: fontSans },
                      'd.enter("materialize", { blur: 8, scale: 0.94 })',
                    ),
                  ),
                  Frame(
                    {
                      id: "tile-1-demo",
                      width: 320,
                      height: 88,
                      radius: 14,
                      fill: "rgba(56, 189, 248, 0.16)",
                      style: { border: "1px solid rgba(56, 189, 248, 0.5)" },
                      motion: materializeMotion,
                    },
                    Stack(
                      { id: "tile-1-pill", width: "fill", height: "fill", align: "center", justify: "center" },
                      Text(
                        { id: "tile-1-label", size: 24, weight: 700, color: INK, fontFamily: fontSans },
                        "Soft Blur Resolve",
                      ),
                    ),
                  ),
                ),
              ),

              // Tile 2: Clip Reveal
              Frame(
                {
                  id: "tile-reveal",
                  width: tileW,
                  height: tileH,
                  pad: 28,
                  radius: 20,
                  fill: CARD_BG,
                  style: { border: CARD_BORDER },
                },
                Stack(
                  { id: "tile-2-stack", width: "fill", height: "fill", justify: "space-between" },
                  Stack(
                    { id: "tile-2-head", gap: 6 },
                    Text(
                      { id: "tile-2-tag", size: 14, weight: 600, letterSpacing: 1.8, color: VIOLET, fontFamily: fontMono },
                      "02 · CLIP REVEAL",
                    ),
                    Text(
                      { id: "tile-2-desc", size: 20, weight: 500, color: MUTED, fontFamily: fontSans },
                      'd.enter("reveal", { clip: { from: "left" } })',
                    ),
                  ),
                  Frame(
                    {
                      id: "tile-2-demo",
                      width: 460,
                      height: 92,
                      radius: 12,
                      fill: "rgba(167, 139, 250, 0.12)",
                      motion: revealMotion,
                    },
                    Vector(
                      { id: "tile-2-vec", width: 460, height: 92, viewBox: { x: 0, y: 0, width: 460, height: 92 } },
                      vector.rect({ id: "bar-1", x: 24, y: 22, width: 120, height: 14, rx: 7, fill: VIOLET }),
                      vector.rect({ id: "bar-2", x: 24, y: 46, width: 310, height: 14, rx: 7, fill: "#C4B5FD" }),
                      vector.rect({ id: "bar-3", x: 24, y: 70, width: 220, height: 10, rx: 5, fill: "rgba(196, 181, 253, 0.5)" }),
                    ),
                  ),
                ),
              ),
            ),

            // Row 2
            Stack(
              { id: "grid-row-2", direction: "row", gap: 28, width: "fill" },
              // Tile 3: Float + composeMotion
              Frame(
                {
                  id: "tile-float",
                  width: tileW,
                  height: tileH,
                  pad: 28,
                  radius: 20,
                  fill: CARD_BG,
                  style: { border: CARD_BORDER },
                },
                Stack(
                  { id: "tile-3-stack", width: "fill", height: "fill", justify: "space-between" },
                  Stack(
                    { id: "tile-3-head", gap: 6 },
                    Text(
                      { id: "tile-3-tag", size: 14, weight: 600, letterSpacing: 1.8, color: EMERALD, fontFamily: fontMono },
                      "03 · FLOAT + COMPOSE",
                    ),
                    Text(
                      { id: "tile-3-desc", size: 20, weight: 500, color: MUTED, fontFamily: fontSans },
                      "composeMotion(enterRise, float(seconds))",
                    ),
                  ),
                  Frame(
                    {
                      id: "tile-3-demo",
                      width: 240,
                      height: 92,
                      radius: 16,
                      fill: "rgba(52, 211, 153, 0.16)",
                      style: { border: "1px solid rgba(52, 211, 153, 0.5)" },
                      motion: floatMotion,
                    },
                    Stack(
                      { id: "tile-3-inner", width: "fill", height: "fill", direction: "row", align: "center", justify: "center", gap: 12 },
                      Vector(
                        { id: "tile-3-orb", width: 28, height: 28, viewBox: { x: 0, y: 0, width: 28, height: 28 } },
                        vector.circle({ id: "orb-dot", cx: 14, cy: 14, r: 10, fill: EMERALD }),
                      ),
                      Text(
                        { id: "tile-3-label", size: 22, weight: 700, color: INK, fontFamily: fontSans },
                        "Ambient Hover",
                      ),
                    ),
                  ),
                ),
              ),

              // Tile 4: Arc + Squash & Stretch + Apple Spring
              Frame(
                {
                  id: "tile-arc-spring",
                  width: tileW,
                  height: tileH,
                  pad: 28,
                  radius: 20,
                  fill: CARD_BG,
                  style: { border: CARD_BORDER },
                },
                Stack(
                  { id: "tile-4-stack", width: "fill", height: "fill", justify: "space-between" },
                  Stack(
                    { id: "tile-4-head", gap: 6 },
                    Text(
                      { id: "tile-4-tag", size: 14, weight: 600, letterSpacing: 1.8, color: AMBER, fontFamily: fontMono },
                      "04 · ARC + APPLE SPRING",
                    ),
                    Text(
                      { id: "tile-4-desc", size: 20, weight: 500, color: MUTED, fontFamily: fontSans },
                      "arc() + squashStretch() + { duration: 0.65, bounce: 0.24 }",
                    ),
                  ),
                  Stack(
                    { id: "tile-4-row", direction: "row", gap: 20, align: "center" },
                    Frame(
                      {
                        id: "tile-4-puck",
                        width: 96,
                        height: 96,
                        radius: 24,
                        fill: "rgba(251, 191, 36, 0.2)",
                        style: { border: "1px solid rgba(251, 191, 36, 0.6)" },
                        motion: arcMotion,
                      },
                      Stack(
                        { id: "tile-4-puck-inner", width: "fill", height: "fill", align: "center", justify: "center" },
                        Vector(
                          { id: "tile-4-vec", width: 40, height: 40, viewBox: { x: 0, y: 0, width: 40, height: 40 } },
                          vector.circle({ id: "puck-core", cx: 20, cy: 20, r: 12, fill: AMBER }),
                        ),
                      ),
                    ),
                    Frame(
                      {
                        id: "tile-4-badge",
                        origin: "bottom center",
                        pad: { x: 20, y: 12 },
                        radius: 12,
                        fill: "rgba(251, 191, 36, 0.14)",
                        style: { border: "1px solid rgba(251, 191, 36, 0.4)" },
                        motion: appleSpringBadge,
                      },
                      Text(
                        { id: "tile-4-badge-text", size: 18, weight: 700, color: INK, fontFamily: fontMono },
                        "bounce: 0.24",
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  },
});
