// FAQ — myth busting, one claim at a time. The myth is set large, a coral rule strikes
// through it at the measured line width, and the truth rises underneath.

import { itemTiming } from "../../_item-timing.js";
import { video, layoutTimeline, Frame, Stack, Text, Fill, googleFont } from "@foxworth/superimg";

export interface FaqItem {
  question: string;
  answer: string;
}

export interface FaqVideoData extends Record<string, unknown> {
  topic: string;
  items: FaqItem[];
  theme: "dark" | "light" | "neon";
  accentColor: string;
}

const DISPLAY = "'Archivo', 'Inter', system-ui, sans-serif";
const MONO = "'IBM Plex Mono', ui-monospace, monospace";

const THEMES: Record<string, { bg: string; wash: string; ink: string; faint: string }> = {
  dark: { bg: "#1B0E1E", wash: "#3A1730", ink: "#F2E9E4", faint: "rgba(242,233,228,0.42)" },
  light: { bg: "#F6F0EA", wash: "#E4D3C8", ink: "#1B0E1E", faint: "rgba(27,14,30,0.46)" },
  neon: { bg: "#0C0018", wash: "#2B0A55", ink: "#F4ECFF", faint: "rgba(244,236,255,0.46)" },
};



function itemWeight(item: FaqItem): number {
  return Math.max(1, (item.question.length + item.answer.length) / 48);
}

function estimateFaqTimeline(data: FaqVideoData) {
  const weights = data.items.map(itemWeight);
  const itemsS = Math.max(3, weights.reduce((a, w) => a + w, 0) * 3.6);
  return layoutTimeline({ intro: 0.9, items: itemsS, outro: 0.8 });
}

export default video<FaqVideoData>({
  duration: "12.5s", // AST fallback; resolve() owns the real clock
  fonts: [googleFont("Archivo:wght@500;700;800"), googleFont("Inter:wght@400;500"), googleFont("IBM+Plex+Mono:wght@500;600")],

  sample: {
    topic: "TypeScript Myths",
    items: [
      { question: "TypeScript is slow?", answer: "Types vanish at compile time." },
      { question: "Only for big teams?", answer: "Solo devs gain the most." },
      { question: "Too hard to learn?", answer: "Start loose, add types later." },
    ],
    theme: "dark",
    accentColor: "#FF6B5A",
  },

  resolve({ data }) {
    const { totalSeconds, phases } = estimateFaqTimeline(data);
    return { duration: `${totalSeconds}s`, phases };
  },

  render(ctx) {
    const { std, width, height, data } = ctx;
    const { topic, items, theme, accentColor } = data;

    const skin = THEMES[theme] ?? THEMES.dark!;

    if (items.length === 0) {
      return Frame(
        { id: "empty-state", width, height, fill: skin.bg },
        Stack(
          { width: "fill", height: "fill", align: "center", justify: "center", gap: 24, pad: 96 },
          Text({ variant: "title", size: 52, color: skin.ink }, topic),
          Text({ variant: "body", size: 30, color: skin.ink }, "No questions yet"),
        ),
      );
    }
    const { phases } = estimateFaqTimeline(data);
    const t = ctx.director(phases);

    // ── Which myth is on screen, and how far into its beat are we ───────────
    const slots = itemTiming(items.map(itemWeight), t.in("items"), { lead: 0, trail: 0 });
    const pending = items.findIndex((_item, i) => slots[i]!.slot < 1);
    const index = pending < 0 ? items.length - 1 : pending;
    const local = slots[index]!.slot;
    const item = items[index]!;

    // ── Beat choreography (fractions of one myth's slot) ────────────────────
    const seg = (a: number, b: number, easing: Parameters<typeof std.interpolate>[3] = "easeOutCubic") =>
      std.interpolate(local, [a, b], [0, 1], easing);

    const labelIn = seg(0.0, 0.1);
    const mythIn = seg(0.04, 0.18, "easeOutQuint");
    const strike = seg(0.26, 0.4, "easeInOutCubic");
    const truthIn = seg(0.34, 0.46, "easeOutQuint");
    const leave = seg(0.9, 1.0, "easeInCubic");

    const beatOp = (1 - leave) * std.clamp01(t.in("items") > 0 ? 1 : 0);
    const beatY = -leave * 26;

    // ── Page geometry ───────────────────────────────────────────────────────
    const colW = 1240;
    const colX = Math.round((width - colW) / 2);
    const mythSize = 68;
    const mythBoxH = 188;

    const intro = t.in("intro");
    const chromeOp = std.interpolate(intro, [0, 0.6], [0, 1], "easeOutCubic");
    const outro = t.in("outro");
    const pageOp = 1 - std.interpolate(outro, [0, 1], [0, 1], "easeInCubic");

    // Use the same line wrapping and metrics as the typed text layout.
    const mythLines = std.svg.wrapText(item.question, colW, {
      fontFamily: DISPLAY, fontSize: mythSize, fontWeight: 800, lineHeight: 1.16,
      letterSpacing: -2.2, ...(ctx.measureText ? { measurer: ctx.measureText } : {}),
    }).lines;

    // ── Beat ticks along the bottom ─────────────────────────────────────────
    const tickW = 46;
    const tickGap = 12;
    const ticksW = items.length * tickW + (items.length - 1) * tickGap;
    const ticks = items.map((_it, i) => {
      const done = i < index ? 1 : i === index ? local : 0;
      return Frame(
        { x: i * (tickW + tickGap), width: tickW, height: 6 },
        Frame({ y: 2, width: tickW, height: 2, radius: 1, fill: skin.faint, opacity: 0.4 }),
        done > 0 && Frame({ id: `tick-${i}`, y: 1, width: tickW * done, height: 4, radius: 2, fill: accentColor }),
      );
    });

    return Frame(
      { id: "stage", width, height },
      Fill({ color: skin.bg }),
      Fill({ gradient: { kind: "radial", at: "18% 8%", stops: [`${std.color.alpha(skin.wash, 0.85)} 0%`, `${std.color.alpha(skin.wash, 0)} 57%`] } }),
      Fill({ gradient: { kind: "radial", at: "86% 92%", stops: [`${std.color.alpha(accentColor, 0.14)} 0%`, `${std.color.alpha(accentColor, 0)} 46%`] } }),

      Frame(
        { x: 0, y: 0, width, height, opacity: pageOp },

        // ── Persistent chrome ───────────────────────────────────────────
        Frame(
          { x: colX, y: 108, width: colW, height: 82, opacity: chromeOp },
          Stack(
            { width: colW, gap: 16 },
            Stack(
              { direction: "row", height: 26, gap: 14, align: "center" },
              Frame({ width: 30, height: 3, fill: accentColor }),
              Text({ variant: "label", color: accentColor, size: 14, weight: 600, fontFamily: MONO, letterSpacing: 4.5 }, "MYTH BUSTING"),
            ),
            Text({ variant: "title", color: skin.faint, size: 27, weight: 500, fontFamily: DISPLAY }, topic),
          ),
        ),

        // ── The beat ────────────────────────────────────────────────────
        Frame(
          {
            id: "beat",
            x: colX,
            y: 322 + beatY,
            width: colW,
            height: 460,
            opacity: beatOp,
          },

          // Index counter
          Frame(
            { x: 0, y: 0, width: colW, height: 26, opacity: labelIn },
            Stack(
              { direction: "row", height: 26, gap: 14, align: "center" },
              Text({ variant: "label", color: accentColor, size: 15, weight: 600, fontFamily: MONO, letterSpacing: 3 }, String(index + 1).padStart(2, "0")),
              Frame({ width: 18, height: 1, fill: skin.faint }),
              Text({ variant: "label", color: skin.faint, size: 15, weight: 500, fontFamily: MONO, letterSpacing: 3 }, "CLAIM"),
            ),
          ),

          // The myth, struck one line at a time
          Frame(
            {
              x: 0,
              y: 58 + (1 - mythIn) * 20,
              width: colW,
              height: mythBoxH,
              id: "myth",
              opacity: mythIn * (1 - strike * 0.56),
            },
            ...mythLines.map((line, i) => Frame(
              { y: line.height * i, width: colW, height: line.height },
              Text({
                fontFamily: DISPLAY, size: mythSize, weight: 800, lineHeight: 1.16,
                letterSpacing: -2.2, color: skin.ink,
              }, line.text),
              strike > 0 && Frame({
                id: `strike-${i}`, y: (line.height - 8) * 0.58,
                width: line.width * strike, height: 8, fill: accentColor,
              }),
            )),
          ),

          // The truth rises underneath
          Frame(
            {
              x: 0,
              y: 268 + (1 - truthIn) * 26,
              width: colW,
              height: 130,
              opacity: truthIn,
            },
            Frame({
              x: 0,
              y: 4,
              width: 5,
              height: 96 * truthIn,
              radius: 3,
              fill: accentColor,
            }),
            Frame(
              { x: 34, y: 0, width: colW - 34, height: 130 },
              Stack(
                { width: colW - 34, gap: 12 },
                Text({ variant: "label", color: accentColor, size: 14, weight: 600, fontFamily: MONO, letterSpacing: 4 }, "ACTUALLY"),
                Text(
                  {
                    variant: "title",
                    color: skin.ink,
                    size: 42,
                    weight: 500,
                    fontFamily: DISPLAY,
                    maxWidth: colW - 60,
                    lineHeight: 1.28,
                  },
                  item.answer,
                ),
              ),
            ),
          ),
        ),

        // ── Beat ticks ──────────────────────────────────────────────────
        Frame(
          { id: "ticks", x: colX, y: 902, width: ticksW, height: 6, opacity: chromeOp },
          ...ticks,
        ),
      ),
    );
  },
});
