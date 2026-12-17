import { video, Frame, Fill, Text, Vector, Video, vector } from "@foxworth/superimg";

const cardStateMachine = {
  kind: "@foxworth/superimg/state-machine",
  id: "launch-card-state",
  initial: "idle",
  states: {
    idle: {
      ctaX: 48,
      ctaScale: 1,
      ringGlow: 0.35,
      ctaFill: "#38bdf8",
      badgeScale: 1,
    },
    celebrate: {
      ctaX: 64,
      ctaScale: 1.04,
      ringGlow: 0.95,
      ctaFill: "#22c55e",
      badgeScale: 1.15,
    },
  },
  transitions: [
    { from: "idle", to: "celebrate", trigger: "tap:cta", duration: 0.35, easing: "easeOutCubic" },
    { from: "celebrate", to: "idle", trigger: "tap:cta", duration: 0.35, easing: "easeOutCubic" },
    { from: "idle", to: "celebrate", trigger: "celebrate", duration: 0.35, easing: "easeOutCubic" },
    { from: "celebrate", to: "idle", trigger: "celebrate", duration: 0.35, easing: "easeOutCubic" },
  ],
};

export default video({
  size: { width: 960, height: 540 },
  fps: 60,
  duration: 3,
  inputs: {
    headline: { kind: "string", default: "SuperImg Native" },
    subtitle: { kind: "string", default: "120 Hz Metal · Interactive · On-Device MP4" },
    accent: { kind: "color", default: "#38bdf8" },
    theme: { kind: "enum", values: ["midnight", "slate", "sunset"] as const, default: "midnight" },
    speed: { kind: "number", default: 1, min: 0.25, max: 2.5 },
    showVideo: { kind: "boolean", default: true },
    celebrate: { kind: "trigger" },
  },
  stateMachine: cardStateMachine,
  sample: {
    headline: "SuperImg Native",
    subtitle: "120 Hz Metal · Interactive · On-Device MP4",
    accent: "#38bdf8",
    theme: "midnight",
    speed: 1,
    showVideo: true,
  },
  render(ctx) {
    const rawInputs = (ctx as unknown as { inputs?: Record<string, unknown> }).inputs ?? {};
    const data = { ...(ctx.data as Record<string, unknown>), ...rawInputs };
    const st = (ctx as unknown as { state?: { state?: string; values?: Record<string, unknown> } }).state;
    const sv = st?.values ?? { ctaX: 48, ringGlow: 0.35, ctaFill: "#38bdf8" };
    const isCelebrating = st?.state === "celebrate";

    const headline = String(data.headline ?? "SuperImg Native");
    const subtitle = String(data.subtitle ?? "120 Hz Metal · Interactive · On-Device MP4");
    const accent = String(data.accent ?? "#38bdf8");
    const theme = String(data.theme ?? "midnight");
    const speed = Number(data.speed ?? 1);
    const showVideo = data.showVideo !== false;

    const p = (ctx.timeline.progress * Math.max(0.25, speed)) % 1;
    const ringTrim = 0.2 + 0.8 * (0.5 - 0.5 * Math.cos(p * Math.PI * 2));
    const ctaX = typeof sv.ctaX === "number" ? sv.ctaX : 48;
    const ctaFill = isCelebrating ? "#22c55e" : accent;
    const ringGlow = typeof sv.ringGlow === "number" ? sv.ringGlow : 0.35;

    const bgStops =
      theme === "sunset"
        ? ["#1e1b4b 0%", "#4c1d95 55%", "#831843 100%"]
        : theme === "slate"
          ? ["#0f172a 0%", "#1e293b 100%"]
          : ["#020617 0%", "#0f172a 55%", "#172554 100%"];

    const children = [
      Fill({
        id: "bg",
        gradient: { kind: "linear", angle: 135, stops: bgStops },
      }),
      // Decorative animated vector trim ring + soft feathered glow
      Vector(
        { id: "rings", width: 960, height: 540, viewBox: { x: 0, y: 0, width: 960, height: 540 } },
        vector.circle({
          id: "orb-glow",
          cx: 760,
          cy: 150,
          r: 110,
          fill: ctaFill,
          opacity: ringGlow * 0.45,
          feather: 28,
        }),
        vector.path({
          id: "orbit-ring",
          d: "M 760 64 A 86 86 0 1 1 759.9 64 Z",
          fill: "none",
          stroke: ctaFill,
          strokeWidth: 7,
          strokeLinecap: "round",
          trimStart: 0,
          trimEnd: ringTrim,
        }),
      ),
      // Diamond path-masked emblem
      Frame({
        id: "emblem",
        entity: "emblem",
        x: 48,
        y: 44,
        width: 56,
        height: 56,
        fill: ctaFill,
        mask: { kind: "path", d: "M 28 0 L 56 28 L 28 56 L 0 28 Z" },
      }),
      // Headline & subtitle
      Frame(
        { x: 48, y: 124, width: 540, height: 64 },
        Text(
          {
            id: "headline",
            entity: "headline",
            size: 52,
            weight: 700,
            color: "#f8fafc",
            fontFamily: "Helvetica, Arial, sans-serif",
          },
          headline,
        ),
      ),
      Frame(
        { x: 48, y: 196, width: 568, height: 48 },
        Text({
          id: "runs-caption",
          size: 20,
          color: "#cbd5e1",
          fontFamily: "Helvetica, Arial, sans-serif",
          runs: [
            { text: isCelebrating ? "ACTIVE · " : "LIVE · ", color: ctaFill, weight: 700 },
            subtitle,
          ],
        }),
      ),
      // Interactive CTA button (tap entity "cta" to toggle state machine)
      Frame(
        {
          id: "cta-card",
          entity: "cta",
          x: Math.round(ctaX),
          y: 268,
          width: 320,
          height: 82,
          fill: ctaFill,
          radius: 18,
          shadow: { color: "rgba(0, 0, 0, 0.42)", offsetX: 0, offsetY: 14, blur: 24 },
        },
        Frame(
          { x: 24, y: 24, width: 272, height: 34 },
          Text(
            {
              id: "cta-label",
              size: 24,
              weight: 700,
              align: "center",
              color: "#020617",
              fontFamily: "Helvetica, Arial, sans-serif",
            },
            isCelebrating ? "State: Celebrate!" : "Tap Card to Animate",
          ),
        ),
      ),
      // Live B-roll video slot (composited frame-accurately by SuperImgVideoFrameProvider)
      ...(showVideo
        ? [
            Frame(
              {
                id: "video-chrome",
                entity: "broll",
                x: 616,
                y: 230,
                width: 296,
                height: 224,
                fill: "#0f172a",
                radius: 20,
                border: "2px solid #334155",
                shadow: { color: "rgba(0, 0, 0, 0.45)", offsetX: 0, offsetY: 16, blur: 28 },
              },
              Video({
                id: "broll-video",
                entity: "broll",
                x: 10,
                y: 10,
                width: 272,
                height: 164,
                src: "clips/broll.mp4",
                fit: "cover",
                radius: 12,
                at: ctx.timeline.seconds % 2.0,
              }),
              Frame(
                { x: 16, y: 184, width: 260, height: 24 },
                Text(
                  {
                    id: "broll-tag",
                    size: 14,
                    weight: 700,
                    color: "#94a3b8",
                    fontFamily: "Helvetica, Arial, sans-serif",
                  },
                  "NATIVE VIDEO TEXTURE SLOT",
                ),
              ),
            ),
          ]
        : []),
      // Bottom progress rail
      Frame({
        id: "rail-bg",
        x: 48,
        y: 472,
        width: 520,
        height: 10,
        fill: "#1e293b",
        radius: 5,
      }),
      Frame({
        id: "rail-fill",
        x: 48,
        y: 472,
        width: Math.max(12, Math.round(520 * p)),
        height: 10,
        fill: ctaFill,
        radius: 5,
      }),
    ];

    return Frame({ id: "root", width: 960, height: 540 }, ...children);
  },
});
