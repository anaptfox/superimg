// Markdown — prose that sets itself. Blocks are wiped in one at a time with the
// source marker in the gutter; emphasis and code land a beat after the line does.

import { video, Frame, Stack, Text, type TextRun, type RenderContext, googleFont } from "@foxworth/superimg";

export interface MarkdownVideoData extends Record<string, unknown> {
  raw: string;
  wordCount: number;
  theme: "light" | "dark";
  fontSize: "small" | "medium" | "large";
  showWordCount: boolean;
}

interface Palette {
  ground: string;
  ink: string;
  muted: string;
  accent: string;
  hair: string;
}

const PALETTES: Record<"light" | "dark", Palette> = {
  dark: {
    ground: "#15110F",
    ink: "#F4EEE5",
    muted: "#8E8578",
    accent: "#E8A33D",
    hair: "rgba(244,238,229,0.14)",
  },
  light: {
    ground: "#FAF7F1",
    ink: "#1A1714",
    muted: "#807769",
    accent: "#B4671A",
    hair: "rgba(26,23,20,0.14)",
  },
};

const SCALE: Record<string, number> = { small: 0.82, medium: 1, large: 1.22 };
const MONO = "'JetBrains Mono', ui-monospace, monospace";

interface Block {
  tag: string;
  marker: string;
  inner: string;
}

/** A small Markdown vocabulary. Unknown syntax stays literal text. */
function blocksOf(raw: string): Block[] {
  const blocks: Block[] = [];
  let code = false;
  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith("```")) {
      code = !code;
      continue;
    }
    if (code) {
      blocks.push({ tag: "pre", marker: "```", inner: line });
      continue;
    }
    if (!line.trim()) continue;
    const prefix = /^(#{1,3}|-|\*|>|\d+\.)\s+/.exec(line);
    const marker = prefix?.[1] ?? "¶";
    const tag = marker.startsWith("#") ? `h${marker.length}` : marker === ">" ? "blockquote" : "p";
    blocks.push({ tag, marker, inner: line.slice(prefix?.[0].length ?? 0) });
  }
  return blocks;
}

// Wrap explicitly so native renderers can style each individual line of runs.
function linesOf(block: Block, limit: number, accent: string, ink: string): TextRun[][] {
  if (block.tag === "pre") return [[{ text: block.inner.trimStart() || " ", color: accent }]];
  const lines: TextRun[][] = [[]];
  let length = 0;
  for (const token of block.inner.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g)) {
    if (!token) continue;
    const strong = token.startsWith("**") && token.endsWith("**") && token.length > 4;
    const italic = !strong && token.startsWith("*") && token.endsWith("*") && token.length > 2;
    const code = token.startsWith("`") && token.endsWith("`") && token.length > 2;
    const link = /^\[([^\]]+)\]\([^)]+\)$/.exec(token);
    const value = link?.[1] ?? (strong ? token.slice(2, -2) : italic || code ? token.slice(1, -1) : token);
    for (const part of value.match(/\S+|\s+/g) ?? []) {
      if (length && length + part.length > limit) {
        lines.push([]);
        length = 0;
      }
      if (!length && !part.trim()) continue;
      const line = lines[lines.length - 1]!;
      const last = line.at(-1);
      const color = code || strong || link ? accent : ink;
      const slanted = italic || block.tag === "blockquote";
      if (last && last.color === color && Boolean(last.italic) === slanted && Boolean(last.weight) === strong) {
        last.text += part;
      } else {
        line.push({ text: part, color, ...(strong ? { weight: 600 } : {}), ...(slanted ? { italic: true } : {}) });
      }
      length += part.length;
    }
  }
  return lines.filter(line => line.length);
}

export default video<MarkdownVideoData>({
  duration: "4.8s",
  fonts: [googleFont("Newsreader:wght@400;500;600"), googleFont("Inter:wght@400;500;600;700"), googleFont("JetBrains+Mono:wght@400;500")],
  sample: {
    raw: "# 🚀 Version 2.0 Released\n\nWe've completely redesigned the dashboard with new features including **real-time analytics**, `API v2` support, and improved performance.",
    wordCount: 24,
    theme: "dark",
    fontSize: "medium",
    showWordCount: true,
  },

  render(ctx: RenderContext<MarkdownVideoData>) {
    const { std, width, height, timeline, data } = ctx;
    const ease = (v: number, fn: Parameters<typeof std.interpolate>[3]) =>
      std.interpolate(v, [0, 1], [0, 1], fn);
    const p = PALETTES[data.theme === "light" ? "light" : "dark"] ?? PALETTES.dark;
    const scale = SCALE[String(data.fontSize)] ?? 1;
    const blocks = blocksOf(String(data.raw ?? ""));

    const t = ctx.director({
      open: "0.5s",
      set: "2.6s",
      read: "1.2s",
      out: "0.5s",
    });
    const openP = ease(t.in("open"), "easeOutCubic");
    const setP = ease(t.in("set"), "easeInOutCubic");
    const readP = t.in("read");
    const outP = ease(t.in("out"), "easeInCubic");

    const px = (v: number) => Math.round(Math.min(width, height * 1.78) * v);
    const padX = Math.round(width * 0.09);
    const gutterW = px(0.038);
    const colW = Math.round(width * 0.6);
    const bodyPx = Math.round(px(0.026) * scale);

    const sizeOf = (tag: string) =>
      tag === "h1"
        ? Math.round(bodyPx * 1.85)
        : tag === "h2"
          ? Math.round(bodyPx * 1.45)
          : tag === "h3"
            ? Math.round(bodyPx * 1.2)
            : bodyPx;

    const proseH = Math.round(height * 0.55);
    const indent = gutterW + px(0.018);
    const measure = colW - indent;
    const landed = std.stagger.ms(blocks, setP, {
      windowSeconds: 2.6,
      eachMs: 260,
      capMs: 900,
      from: "start",
    });
    let y = 0;
    const rows = landed.map((entry, i) => {
      const block = blocks[i]!;
      const enter = entry.progress;
      const heading = block.tag.startsWith("h");
      const size = sizeOf(block.tag);
      const leading = heading ? 1.15 : 1.4;
      const lineH = Math.ceil(size * leading);
      const lines = linesOf(block, Math.max(1, Math.floor(measure / (size * 0.56))),
        enter > 0.65 ? p.accent : p.ink, p.ink);
      // Native wrapping strips leading whitespace. Position code at its source column.
      const padding = block.tag === "pre"
        ? (block.inner.match(/^\s*/)?.[0] ?? "").replace(/\t/g, "    ").length * size * 0.6
        : 0;
      const h = Math.max(1, lines.length) * lineH;
      const top = y;
      y += h + (block.tag === "pre" ? 0 : px(0.014));
      return Frame({ id: `block-${i}`, y: top + (1 - enter) * 12, width: Math.max(1, colW * enter),
        height: h, overflow: "hidden", opacity: enter },
        Frame({ width: gutterW, height: lineH, y: size * 0.24 },
          Text({ fontFamily: MONO, size: Math.round(bodyPx * 0.46), color: p.muted, align: "right" }, block.marker)),
        ...lines.map((runs, j) => Frame({ x: indent + padding, y: j * lineH, width: Math.max(1, measure - padding), height: lineH },
          Text({ id: `line-${i}-${j}`, runs, fontFamily: block.tag === "pre" ? MONO : "Newsreader, Georgia, serif",
            size, weight: heading ? 600 : 400, color: p.ink, lineHeight: leading }))),
      );
    });
    const caretOn = readP > 0 ? (Math.floor(timeline.seconds * 2) % 2 === 0 ? 1 : 0) : 1;
    const prose = Frame({ id: "prose", width: colW, height: proseH, overflow: "hidden" },
      ...rows, Frame({ x: indent, y, height: Math.round(bodyPx * 1.1), width: 3,
        fill: p.accent, opacity: caretOn * std.math.clamp(setP * 2, 0, 1) * (1 - readP * 0.2) }));

    const readMinutes = Math.max(1, Math.round(Number(data.wordCount ?? 0) / 200));
    const railH = Math.round(height * 0.5);

    return Frame(
      { id: "page", width, height, fill: p.ground, opacity: 1 - outP },

      // Margin rule the reading rides down.
      Frame({
        x: padX - px(0.03),
        y: Math.round((height - railH) / 2),
        width: 1,
        height: railH,
        fill: p.hair,
        opacity: openP,
      }),
      Frame({
        x: padX - px(0.03) - 1,
        y: Math.round((height - railH) / 2),
        width: 3,
        height: Math.max(2, Math.round(railH * std.math.clamp(setP, 0, 1))),
        fill: p.accent,
        opacity: std.interpolate(openP, [0.4, 1], [0, 1], "easeOutCubic") * Math.min(1, setP * 6),
      }),

      Stack(
        {
          id: "sheet",
          width: "fill",
          height: "fill",
          justify: "space-between",
          pad: { x: padX, y: Math.round(height * 0.085) },
        },

        Stack(
          {
            direction: "row",
            width: "fill",
            height: px(0.026),
            align: "center",
            justify: "space-between",
            motion: t.motion({ id: "kicker", during: "open", y: 10 }),
          },
          Text(
            { variant: "label", color: p.accent, size: px(0.0135), weight: 700, letterSpacing: 5 },
            "MARKDOWN",
          ),
          Text(
            { variant: "label", color: p.muted, size: px(0.0135), fontFamily: MONO },
            `${blocks.length} blocks · ${readMinutes} min read`,
          ),
        ),

        prose,

        Stack(
          {
            width: "fill",
            height: px(0.05),
            gap: px(0.012),
            opacity: std.interpolate(setP, [0.5, 1], [0, 1], "easeOutCubic"),
          },
          Frame({ width: "fill", height: 1, fill: p.hair }),
          Stack(
            {
              direction: "row",
              width: "fill",
              height: px(0.028),
              align: "center",
              justify: "space-between",
            },
            Text(
              { variant: "label", color: p.muted, size: px(0.0145), fontFamily: MONO },
              data.showWordCount ? `${Number(data.wordCount ?? 0)} words` : "rendered from Markdown",
            ),
            Text(
              { variant: "label", color: p.muted, size: px(0.0145), fontFamily: MONO },
              String(data.raw ?? "").split("\n")[0]?.slice(0, 48) ?? "",
            ),
          ),
        ),
      ),
    );
  },
});
