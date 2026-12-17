// Changelog — a release note as printed matter: paper stock, crop marks, riso inks.
// The version presses in like a rubber stamp, a rule draws, then the sections set themselves.

import { itemTiming } from "../../_item-timing.js";
import { video, Frame, Stack, Text, Fill, Vector, vector, Spacer, type MediaElement, googleFont } from "@foxworth/superimg";

export type ChangelogKind = "added" | "changed" | "fixed" | "removed" | "security" | "deprecated";

export interface ChangelogSection {
  type: ChangelogKind;
  items: string[];
}

export interface ChangelogVideoData extends Record<string, unknown> {
  version: string;
  date: string;
  title: string;
  sections: ChangelogSection[];
  theme: "dark" | "light";
  accentColor: string;
}

const SERIF = "'Fraunces', Georgia, serif";
const SANS = "'Inter', system-ui, sans-serif";
const MONO = "'IBM Plex Mono', ui-monospace, monospace";

/** Riso ink pairs — one for paper stock, one for the ink-negative press run. */
const INKS: Record<ChangelogKind, { light: string; dark: string; mark: string; label: string }> = {
  added: { light: "#2C7A4B", dark: "#5FCB8B", mark: "+", label: "Added" },
  changed: { light: "#1F5FA8", dark: "#6BA8E8", mark: "~", label: "Changed" },
  fixed: { light: "#C0670F", dark: "#F0A868", mark: "*", label: "Fixed" },
  removed: { light: "#B4302C", dark: "#F07A70", mark: "–", label: "Removed" },
  security: { light: "#6C3FA0", dark: "#B08CE0", mark: "!", label: "Security" },
  deprecated: { light: "#6E6A60", dark: "#A5A196", mark: "·", label: "Deprecated" },
};

// A fixed path of small ink flecks gives the stock a subtle grain on every host.
const PAPER_TOOTH = Array.from({ length: 1800 }, (_, i) => {
  const x = Math.floor(((i * 0.754877666) % 1) * 1920);
  const y = Math.floor(((i * 0.569840291) % 1) * 1080);
  return `M${x} ${y}h${i % 2 + 1}`;
}).join("");

export default video<ChangelogVideoData>({
  duration: "7.5s",
  poster: "5.2s",
  fonts: [googleFont("Fraunces:opsz,wght@9..144,600;9..144,700"), googleFont("Inter:wght@400;500;600"), googleFont("IBM+Plex+Mono:wght@400;500")],

  sample: {
    version: "2.0.0",
    date: "2025-01-15",
    title: "Major Release",
    sections: [
      { type: "added", items: ["Real-time analytics dashboard", "System-wide dark mode"] },
      { type: "changed", items: ["Cold start cut by 50%"] },
      { type: "fixed", items: ["Safari login redirect loop"] },
    ],
    theme: "light",
    accentColor: "#B4302C",
  },

  render(ctx) {
    const { std, width, height, data } = ctx;
    const { version, date, title, sections, theme, accentColor } = data;

    const press = theme === "dark";
    const paper = press ? "#14120E" : "#F2EDE1";
    const ink = press ? "#F2EDE1" : "#17150F";
    const faint = press ? "rgba(242,237,225,0.42)" : "rgba(23,21,15,0.46)";
    const hair = press ? "rgba(242,237,225,0.20)" : "rgba(23,21,15,0.20)";
    const inkOf = (k: ChangelogKind) => (press ? INKS[k].dark : INKS[k].light);

    const t = ctx.director({
      stamp: "11%",
      rule: "7%",
      set: "42%",
      hold: "30%",
      lift: "10%",
    });

    const margin = 96;
    const railW = 400;
    const bodyX = margin + railW + 64;
    const bodyW = width - bodyX - margin;

    // ── Stamp: the version presses down and settles ─────────────────────────
    const stampP = t.in("stamp");
    const stampScale = std.spring(1.09, 1, stampP, "snappy");
    const stampTilt = std.interpolate(stampP, [0, 1], [-2.2, 0], "easeOutQuint");
    const stampOp = std.interpolate(stampP, [0, 0.28], [0, 1], "easeOutCubic");

    // Rule draws left→right beneath the masthead.
    const ruleP = t.in("rule");

    // ── Flatten sections into typeset rows so the cascade reads top-to-bottom ─
    type Row =
      | { kind: "head"; section: ChangelogSection; index: number }
      | { kind: "item"; section: ChangelogSection; text: string };
    const rows: Row[] = [];
    sections.forEach((section, index) => {
      rows.push({ kind: "head", section, index });
      for (const text of section.items) rows.push({ kind: "item", section, text });
    });

    // A weighted stack gives section heads a longer beat and guarantees that
    // every row lands, even when the release has more items than the sample.
    const typesetting = itemTiming(rows.map((row) => row.kind === "head" ? 1.7 : 1), t.in("set"), { lead: 0, trail: 0.05, enter: 0.8 });
    const rowP = (i: number) => typesetting[i]!.enter;

    const lift = t.in("lift");
    const pageOp = 1 - std.interpolate(lift, [0, 1], [0, 1], "easeInCubic");
    const pageY = std.interpolate(lift, [0, 1], [0, -22], "easeInCubic");

    // ── Paper: crop marks, tooth, and a soft press shadow ───────────────────
    const m = 44;
    const arm = 34;
    const crop = Vector(
      { id: "crop", width, height },
      vector.path({ d: PAPER_TOOTH, transform: `scale(${width / 1920} ${height / 1080})`, stroke: ink, strokeWidth: 1, fill: "none", opacity: press ? 0.05 : 0.07 }),
      ...[m, width - m].flatMap(x => [m, height - m].map(y => {
        const dx = x === m ? 1 : -1;
        const dy = y === m ? 1 : -1;
        return vector.path({
          d: `M${x - 14 * dx} ${y}h${dx * (arm + 14)} M${x} ${y - 14 * dy}v${dy * (arm + 14)}`,
          stroke: hair, strokeWidth: 1.5, fill: "none",
        });
      })),
    );

    // ── Rows ────────────────────────────────────────────────────────────────
    function headRow(row: Extract<Row, { kind: "head" }>, i: number) {
      const p = rowP(i);
      const color = inkOf(row.section.type);
      const count = row.section.items.length;
      const ruleLen = std.interpolate(p, [0, 1], [0, 1], "easeOutQuart");
      return Stack(
        {
          direction: "row",
          width: "fill",
          height: 46,
          gap: 18,
          align: "center",
          opacity: p,
          motion: { x: (1 - p) * 14, style: `transform:translateX(${(1 - p) * 14}px)` },
        },
        Frame(
          { width: 34, height: 34, radius: 3, fill: color },
          Stack(
            { width: 34, height: 34, align: "center", justify: "center" },
            Text({ variant: "label", color: paper, size: 20, weight: 600, fontFamily: MONO }, INKS[row.section.type].mark),
          ),
        ),
        Text({ variant: "title", color: ink, size: 34, weight: 600, fontFamily: SERIF, letterSpacing: -0.3 }, INKS[row.section.type].label),
        Vector(
          { width: "fill", height: 1, viewBox: { x: 0, y: 0, width: 100, height: 1 }, fit: "fill" },
          vector.rect({ x: 0, y: 0, width: 100 * ruleLen, height: 1, fill: hair }),
        ),
        Text({ variant: "label", color: faint, size: 17, fontFamily: MONO }, String(count).padStart(2, "0")),
      );
    }

    function itemRow(row: Extract<Row, { kind: "item" }>, i: number) {
      const p = rowP(i);
      const color = inkOf(row.section.type);
      return Stack(
        {
          direction: "row",
          width: "fill",
          height: 44,
          gap: 18,
          align: "center",
          opacity: p,
          motion: { x: (1 - p) * 18, style: `transform:translateX(${(1 - p) * 18}px)` },
        },
        Frame({ width: 34, height: 44 }, Frame({ x: 14, y: 20, width: 7, height: 3, fill: color })),
        Text({ variant: "body", color: ink, size: 27, fontFamily: SANS, lineHeight: 1.3 }, row.text),
      );
    }

    const bodyRows = rows.map((row, i) =>
      row.kind === "head" ? headRow(row, i) : itemRow(row, i),
    );
    // Breathe between groups without inventing a nested container per section.
    const spaced: MediaElement[] = [];
    rows.forEach((row, i) => {
      if (row.kind === "head" && i > 0) spaced.push(Spacer({ height: 30 }));
      spaced.push(bodyRows[i]!);
    });

    return Frame(
      { id: "sheet", width, height },
      Fill({ color: paper }),
      Fill({ gradient: { kind: "radial", at: "22% 12%", stops: [press ? "rgba(255,255,255,0.05) 0%" : "rgba(255,255,255,0.7) 0%", "rgba(255,255,255,0) 66%"] } }),
      crop,

      Frame(
        { x: 0, y: pageY, width, height, opacity: pageOp },

        // ── Masthead rail ─────────────────────────────────────────────────
        Frame(
          { x: margin, y: 168, width: railW, height: 460 },
          Stack(
            { width: railW, gap: 0 },
            Text({ variant: "label", color: faint, size: 14, weight: 600, fontFamily: MONO, letterSpacing: 4 }, "RELEASE NOTE"),
            Spacer({ height: 20 }),
            Frame(
              {
                width: railW,
                height: 132,
                opacity: stampOp,
                motion: {
                  scale: stampScale, rotate: stampTilt,
                  style: `transform:scale(${stampScale}) rotate(${stampTilt}deg)`,
                },
              },
              Text(
                {
                  id: "version",
                  variant: "display",
                  color: accentColor,
                  size: 118,
                  weight: 700,
                  fontFamily: SERIF,
                  letterSpacing: -4,
                  lineHeight: 1,
                },
                `v${version}`,
              ),
            ),
            Spacer({ height: 14 }),
            Frame({ width: railW, height: 4 }, Frame({ id: "rule", width: railW * ruleP, height: 4, fill: accentColor })),
            Spacer({ height: 26 }),
            Text(
              {
                variant: "title",
                color: ink,
                size: 36,
                weight: 600,
                fontFamily: SERIF,
                maxWidth: railW,
                opacity: std.clamp01(ruleP * 1.4),
              },
              title,
            ),
            Spacer({ height: 12 }),
            Text(
              {
                variant: "caption",
                color: faint,
                size: 19,
                fontFamily: MONO,
                opacity: std.clamp01(ruleP * 1.4),
              },
              date,
            ),
          ),
        ),

        // Gutter hairline between rail and body.
        Frame({
          x: bodyX - 34,
          y: 168,
          width: 1,
          height: 744 * std.interpolate(ruleP, [0, 1], [0, 1], "easeOutCubic"),
          fill: hair,
        }),

        // ── Typeset body ──────────────────────────────────────────────────
        Frame(
          { x: bodyX, y: 172, width: bodyW, height: 736 },
          Stack({ width: bodyW, gap: 6 }, ...spaced),
        ),
      ),
    );
  },
});
