// Before / After (UI) — a drafting sheet with two pinned specimens.
// Both specimens are data-driven native form drawings.
// Two transitions, both implemented: `wipe` overdraws one box, `split` pins two.

import { video, Frame, Fill, Stack, Text, Vector, vector, type RenderContext, googleFont } from "@foxworth/superimg";

export type TransitionStyle = "wipe" | "split";

export interface UIContent {
  design: "legacy" | "modern";
  heading?: string;
  email: string;
  plan: string;
  action: string;
  hint: string;
  label: string;
}

export interface BeforeAfterUIData extends Record<string, unknown> {
  before: UIContent;
  after: UIContent;
  title: string;
  transition: TransitionStyle;
  accentColor: string;
}

const PAPER = "#F4F1E8";
const PAPER_EDGE = "#E7E2D4";
const INK = "#1D2430";
const GRAPHITE = "#6C7480";
const GRID = "rgba(38,84,140,0.11)";
const GRID_FINE = "rgba(38,84,140,0.05)";

function specimen(content: UIContent, width: number, height: number, accent: string, focus: number) {
  const { design, email, plan, action, hint } = content;
  const modern = design === "modern";
  if (!modern && design !== "legacy") throw new Error("Use a typed legacy or modern form specimen");
  const scale = Math.min(width / 490, height / 395, 1.65);
  const u = (v: number) => v * scale;
  const fontFamily = modern ? "'Archivo', sans-serif" : "'Times New Roman', serif";
  const label = (x: number, y: number, w: number, value: string, size = 14, color = INK, weight = 400, center = false) =>
    Frame({ x: u(x), y: u(y), width: u(w), height: u(size * 1.4), overflow: "hidden" },
      Text({ size: u(size), fontFamily, color, weight, align: center ? "center" : "left" }, value));
  const field = (i: number, name: string, value: string) => {
    const top = modern ? 58 + i * 70 : 12 + i * 34;
    const x = modern ? 22 : 126;
    return Frame({ x: 0, y: u(top), width: u(350), height: u(modern ? 60 : 30) },
      label(modern ? 22 : 8, modern ? 0 : 4, 110, name, modern ? 12 : 15, modern ? GRAPHITE : INK, modern ? 600 : 400),
      Frame({ x: u(x), y: u(modern ? 20 : 0), width: u(modern ? 306 : 204), height: u(modern ? 36 : 26),
        fill: modern ? "#d6dbe2" : "#b4b1ab", radius: modern ? u(8) : 0 },
        Frame({ x: modern ? 1 : 2, y: modern ? 1 : 2, width: u(modern ? 306 : 204) - (modern ? 2 : 4),
          height: u(modern ? 36 : 26) - (modern ? 2 : 4), fill: modern ? "#fbfcfd" : "#fff", radius: modern ? u(7) : 0 }),
        label(modern ? 11 : 5, modern ? 9 : 4, modern ? 280 : 190, value)),
    );
  };
  const h = modern ? 290 : 150;
  return Frame({ width, height, fill: modern ? "#f8fafc" : "#ffffff", overflow: "hidden" },
    Frame({ x: (width - u(350)) / 2, y: (height - u(h)) / 2, width: u(350), height: u(h),
      ...(modern ? { fill: "#ffffff", radius: u(14),
        shadow: { offsetX: 0, offsetY: u(8), blur: u(18), color: "rgba(16,22,31,0.10)" } } : {}) },
      modern && label(22, 21, 306, content.heading ?? "", 17, INK, 700),
      field(0, modern ? "Email" : "Email address:", email),
      field(1, modern ? "Plan" : "Plan:", plan),
      Frame({ x: u(modern ? 22 : 126), y: u(modern ? 202 : 81), width: u(modern ? 306 : 112), height: u(modern ? 40 : 28),
        fill: modern ? INK : "#d6d3ce", radius: modern ? u(9) : 0 },
        label(0, modern ? 11 : 5, modern ? 306 : 112, action, 14, modern ? "#fff" : INK, modern ? 600 : 400, true)),
      label(modern ? 22 : 8, modern ? 254 : 122, 306, hint, 12, modern ? GRAPHITE : "#aa0000", 400, modern),
    ),
    Frame({ width, height, fill: PAPER, opacity: (1 - focus) * 0.52 }),
    ...[0, width - 22].flatMap(x => [0, height - 22].map(y =>
      Frame({ x, y, width: 22, height: 22, opacity: focus },
        Frame({ y: y ? 20 : 0, width: 22, height: 2, fill: accent }),
        Frame({ x: x ? 20 : 0, width: 2, height: 22, fill: accent })))),
  );
}

function graph(width: number, height: number) {
  const lines = (step: number) => {
    let d = "";
    for (let x = 0; x < width; x += step) d += `M${x} 0V${height}`;
    for (let y = 0; y < height; y += step) d += `M0 ${y}H${width}`;
    return d;
  };
  return Vector({ id: "graph", width, height, viewBox: { x: 0, y: 0, width, height } },
    vector.path({ d: lines(16), stroke: GRID_FINE, strokeWidth: 1, fill: "none" }),
    vector.path({ d: lines(96), stroke: GRID, strokeWidth: 1, fill: "none" }));
}

export default video<BeforeAfterUIData>({
  duration: "6s",
  poster: "4.6s",
  fonts: [googleFont("Archivo:wght@600;800"), googleFont("DM+Mono:wght@400;500")],
  sample: {
    title: "Sign-up form",
    before: { design: "legacy", email: "you@example.com", plan: "Standard", action: "Submit Form", hint: "* All fields are required.", label: "Rev A — 2011" },
    after: { design: "modern", heading: "Start your trial", email: "you@example.com", plan: "Standard — $19/mo", action: "Create account", hint: "No card required for 14 days.", label: "Rev B — today" },
    transition: "wipe",
    accentColor: "#C2382B",
  },
  variants: {
    split: { transition: "split" },
  },
  render(ctx: RenderContext<BeforeAfterUIData>) {
    const { std, width, height, data } = ctx;
    const { title, before, after, transition, accentColor } = data;

    const t = ctx.director({
      lay: "15%",
      read: "19%",
      pull: "28%",
      settle: "26%",
      out: "12%",
    });

    const layP = t.in("lay");
    const pullP = t.in("pull");
    const settleP = t.in("settle");
    const outP = t.in("out");

    const swap =
      settleP > 0 || outP > 0
        ? 1
        : std.interpolate(pullP, [0, 1], [0, 1], "easeInOutCubic");

    const sheetMotion = t.motion({
      id: "sheet",
      during: "lay",
      at: "0%",
      for: "80%",
      y: 30,
      scale: 0.985,
    });
    const titleMotion = t.motion({ id: "title", during: "lay", at: "8%", for: "62%", y: 14 });

    const fade = 1 - std.interpolate(outP, [0, 1], [0, 1], "easeInCubic");

    const pad = Math.round(width * 0.07);
    const headH = Math.round(height * 0.15);
    const footH = Math.round(height * 0.1);
    const stageW = width - pad * 2;
    const stageH = height - headH - footH - Math.round(height * 0.06);

    const split = transition === "split";
    const gap = Math.round(stageW * 0.05);
    const boxW = Math.round(split ? (stageW - gap) / 2 : Math.min(stageW, stageH * 1.5));
    const boxH = Math.round(Math.min(stageH, boxW * (split ? 0.72 : 0.6)));
    const left = split ? 0 : (stageW - boxW) / 2;
    const top = (stageH - boxH) / 2;
    const cut = Math.round(boxW * swap);
    const stage = Frame({ id: "stage", y: headH, width: stageW, height: stageH },
      Frame({ id: "before", x: left, y: top, width: boxW, height: boxH },
        specimen(before, boxW, boxH, accentColor, split ? 1 - swap : 1)),
      (split || cut > 0) && Frame({ id: "after", x: split ? boxW + gap : left, y: top,
        width: split ? boxW : cut, height: boxH, overflow: "hidden" },
        specimen(after, boxW, boxH, accentColor, split ? swap : 1)),
      split && Frame({ x: stageW / 2 - 1, y: top, width: 2, height: boxH, fill: "#1d243022" }),
      !split && cut > 0 && cut < boxW && Frame({ x: left + cut - 1, y: top - 14, width: 2, height: boxH + 28, fill: accentColor },
        Frame({ x: -5, y: -6, width: 12, height: 12, radius: 6, fill: accentColor })),
    );

    const penRule = Math.round(stageW * 0.22 * std.clamp01(layP * 1.4));
    const arrowFill = Math.round(140 * swap);

    return Frame(
      { id: "desk", width: "fill", height: "fill" },
      Fill({
        gradient: {
          kind: "linear",
          angle: 160,
          stops: [`${PAPER} 0%`, `${PAPER_EDGE} 100%`],
        },
      }),
      graph(width, height),
      Frame(
        {
          id: "sheet",
          x: pad,
          y: Math.round(height * 0.04),
          width: stageW,
          height: height - Math.round(height * 0.08),
          opacity: fade,
          motion: sheetMotion,
        },
        Stack(
          { direction: "column", width: stageW, height: headH, justify: "center", gap: 10 },
          Stack(
            { direction: "row", width: stageW, justify: "space-between", align: "center" },
            Text(
              {
                variant: "title",
                size: Math.round(height * 0.05),
                weight: 800,
                color: INK,
                fontFamily: "'Archivo', system-ui, sans-serif",
                letterSpacing: -1,
                motion: titleMotion,
              },
              title,
            ),
            Text(
              {
                variant: "label",
                size: 18,
                weight: 500,
                color: GRAPHITE,
                fontFamily: "'DM Mono', ui-monospace, monospace",
                letterSpacing: 4,
              },
              transition === "split" ? "SHEET 02 · PAIR" : "SHEET 01 · OVERDRAW",
            ),
          ),
          Frame({
            width: Math.max(1, penRule),
            height: 3,
            fill: accentColor,
            opacity: penRule > 1 ? 1 : 0,
          }),
        ),
        stage,
        Frame({ id: "footer", y: headH + stageH, width: stageW, height: footH },
        Stack(
          {
            direction: "row",
            width: stageW,
            height: footH,
            align: "center",
            gap: 18,
            opacity: 0.4 + layP * 0.6,
          },
          Text(
            {
              variant: "caption",
              size: 20,
              weight: 500,
              color: swap < 0.5 ? INK : GRAPHITE,
              fontFamily: "'DM Mono', ui-monospace, monospace",
              letterSpacing: 3,
            },
            before.label.toUpperCase(),
          ),
          Frame(
            { width: 140, height: 3, fill: `${GRAPHITE}44` },
            Frame({
              width: Math.max(1, arrowFill),
              height: 3,
              fill: accentColor,
              opacity: arrowFill > 1 ? 1 : 0,
            }),
          ),
          Text(
            {
              variant: "caption",
              size: 20,
              weight: 500,
              color: swap < 0.5 ? GRAPHITE : accentColor,
              fontFamily: "'DM Mono', ui-monospace, monospace",
              letterSpacing: 3,
            },
            after.label.toUpperCase(),
          ),
        ),
        ),
      ),
    );
  },
});
