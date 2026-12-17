// Tweet — one post, typeset full-bleed like X's own brand campaigns.
// Demonstrates: resolve() + layoutTimeline (content-scaled duration),
// director beats with a designed exit, std.text.type/cursor (pure typewriter),
// responsive editions (16:9 / 1:1 / 9:16), zero-network sample data.

import { define, Fill, Frame, Image, Stack, Text, Vector, vector, svgFragment, layoutTimeline, type RenderContext } from "@foxworth/superimg";
import {
  canvasBackground,
  clamp,
  FONT_FAMILY,
  METRIC_ICONS,
  METRIC_ORDER,
  formatDate,
  heroCharsPerLine,
  heroFontSize,
  platformGlyph,
  SOCIAL_FONTS,
  socialTokens,
  stripAt,
  verifiedBadge,
  wordCount,
  wrapText,
  type Author,
  type Brand,
  type Media,
  type MetricsDisplay,
  type SocialPlatform,
  type SocialTheme,
  type TweetStats,
} from "../_shared/social";

export interface TweetVideoData extends Record<string, unknown> {
  // ---- content ----
  author: Author;
  text: string;
  /** ISO date or any Date-parseable string. Optional. */
  createdAt?: string;
  /** All counts optional; the metrics row renders what's present. */
  stats?: TweetStats;
  /** Optional. 0–4 attachments; grid layout derived from count. */
  media?: Media[];
  /** Optional quoted post. */
  quote?: { author: Author; text: string };

  // ---- presentation (all optional, smart defaults) ----
  /** default "dark" */
  theme?: SocialTheme;
  /** hex accent; themed default when omitted */
  accent?: string;
  /** header glyph; default "x" */
  platform?: SocialPlatform;
  /** metrics row style; default "full" */
  metrics?: MetricsDisplay;
  /** text animation; default "lines" (line-by-line fade-up), "type" = typewriter */
  reveal?: "lines" | "type";
  /** optional watermark / CTA */
  brand?: Brand;
}

/**
 * Seconds per beat → percent phases. Called from both resolve() and render()
 * so job duration and director phases always match.
 */
function estimate(data: TweetVideoData) {
  const text = (data.text ?? "").trim();
  const reveal = data.reveal ?? "lines";
  const hasText = text.length > 0;
  const hasMedia = (data.media?.length ?? 0) > 0 || !!data.quote;
  const stats = data.stats ?? {};
  const hasMetrics =
    (data.metrics ?? "full") !== "none" &&
    Object.values(stats).some((v) => typeof v === "number");

  const lineCount = hasText ? wrapText(text, heroCharsPerLine(text.length)).length : 0;
  const textSec = !hasText
    ? 0
    : reveal === "type"
      ? clamp(text.length / 32, 1.4, 5.5)
      : clamp(0.5 + 0.12 * lineCount, 0.6, 1.4);
  // Typewriter is read while it types; line reveal needs reading time after it.
  // The text is settled (readable) through the media + metrics beats too, so
  // only the remainder of max(0.8s, words÷3) lands in the hold.
  const readSec = 0.8 + wordCount(text + " " + (data.quote?.text ?? "")) / 3;
  const settledBeforeHold = (hasMedia ? 0.55 : 0) + (hasMetrics ? 1.1 : 0);
  const holdSec =
    Math.max(1.7, readSec - settledBeforeHold - (reveal === "type" ? textSec : 0));

  const segments: Record<string, number> = { author: 0.7 };
  if (hasText) segments.text = textSec;
  if (hasMedia) segments.media = 0.55;
  if (hasMetrics) segments.metrics = 1.1;
  segments.hold = holdSec;
  segments.exit = 0.5;

  return {
    ...layoutTimeline(segments),
    hasText,
    hasMedia,
    hasMetrics,
    textSec,
    lineCount,
  };
}

export default define<TweetVideoData>({
  editions: {
    landscape: { size: { width: 1920, height: 1080 } },
    square: { size: { width: 1080, height: 1080 } },
    story: { size: { width: 1080, height: 1920 } },
  },
  sample: {
    author: { name: "Maya Chen", handle: "mayabuilds", verified: "blue" },
    text: "Shipped my first video that's just a program. No timeline, no keyframes — the same authored frame on every run.",
    createdAt: "2026-07-12T15:30:00.000Z",
    stats: { replies: 1200, reposts: 340, likes: 8400, views: 210000 },
    theme: "dark",
    platform: "x",
    metrics: "full",
    reveal: "lines",
    brand: { handle: "@superimg", label: "Made with SuperImg" },
  },
  config: {
    width: 1920,
    height: 1080,
    fps: 30,
    duration: "6s", // AST fallback; resolve() overrides from content
    fonts: SOCIAL_FONTS,
  },
  resolve({ data }) {
    const { totalSeconds, phases } = estimate(data);
    return { duration: `${totalSeconds}s`, phases };
  },
  render(ctx: RenderContext<TweetVideoData>) {
    const { std, width, height, timeline, data, isPortrait } = ctx;
    const {
      author,
      createdAt,
      stats = {},
      media = [],
      quote,
      theme = "dark",
      accent,
      platform = "x",
      metrics = "full",
      reveal = "lines",
      brand,
    } = data;
    const text = (data.text ?? "").trim();

    const est = estimate(data);
    const t = ctx.director(est.phases);
    const tk = socialTokens(theme, accent);

    // ---- scale & frame ----
    const s = isPortrait ? 0.72 : ctx.isSquare ? 0.8 : 1;
    const marginX = Math.round(width * (isPortrait ? 0.085 : 0.073));
    const colWidth = width - marginX * 2;
    const heroSize = Math.round(heroFontSize(text.length) * s);
    const charsPerLine = Math.max(14, Math.floor(colWidth / (heroSize * 0.53)));

    // ---- beats ----
    const enterP = t.in("author");
    const headerP = std.stagger.ms(2, enterP, { windowSeconds: 0.7, eachMs: 60, capMs: 120 });
    const textP = est.hasText ? t.in("text") : 1;
    const mediaP = est.hasMedia
      ? std.interpolate(t.in("media"), [0, 0.85], [0, 1], "easeOutCubic")
      : 1;
    const metricsOpacity = est.hasMetrics
      ? std.interpolate(t.in("metrics"), [0, 0.25], [0, 1], "easeOutCubic")
      : 1;
    const exitP = std.interpolate(t.in("exit"), [0, 1], [0, 1], "easeInCubic");
    const ghostOpacity = std.interpolate(enterP, [0, 1], [0, 1], "easeOutCubic");

    // ---- metrics rail (count-up settles ~0.2s before the beat ends) ----
    const countUp = (key: string, v: number | undefined) =>
      typeof v === "number" && est.hasMetrics
        ? Math.floor(
            t.tween(0, v, {
              id: `metric.${key}`,
              during: "metrics",
              at: "0.1s",
              for: "0.9s",
              easing: "easeOutQuart",
            }),
          )
        : (v ?? 0);
    const values = {
      replies: countUp("replies", stats.replies),
      reposts: countUp("reposts", stats.reposts),
      likes: countUp("likes", stats.likes),
      views: countUp("views", stats.views),
    };
    const face = { fontFamily: FONT_FAMILY, color: tk.text };
    const row = { direction: "row", align: "center" } as const;
    const icon = (svg: string, size: number) =>
      svg ? Vector({ width: size, height: size }, ...svgFragment(svg.replace(' style="flex-shrink:0"', ""))) : null;
    const avatar = (person: Author, size: number) => {
      const box = { width: size, height: size, radius: size / 2, overflow: "hidden" } as const;
      if (person.avatar) return Image({ ...box, src: person.avatar, alt: person.name, fit: "cover" });
      const initials = person.name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase();
      const hash = [...person.name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
      const light = 50 + hash % 10;
      return Frame(
        box,
        Fill({ gradient: { kind: "linear", angle: 135, stops: [
          `hsl(203,82%,${light}%) 0%`, `hsl(206,74%,${light - 16}%) 100%`,
        ] } }),
        Text({ ...face, size: size * 0.4, weight: 700, lineHeight: 2.5, align: "center", color: "#fff" }, initials),
      );
    };
    const name = (person: Author, small = false) => Stack(
      { ...row, gap: 10 },
      Text({ ...face, size: (small ? 26 : 34) * s, weight: 700 }, person.name),
      icon(verifiedBadge(person.verified ?? "none", (small ? 22 : 27) * s, tk.accent), (small ? 22 : 27) * s),
    );
    const headerItem = (i: number) => {
      const opacity = headerP[i] ?? 1;
      const y = std.interpolate(opacity, [0, 1], [-14, 0], "easeOutCubic");
      return { opacity, y, style: `opacity:${opacity};transform:translateY(${y}px)` };
    };
    const header = Stack(
      { ...row, width: colWidth, justify: "space-between" },
      Stack(
        { ...row, gap: 22 * s },
        Frame({ width: 72 * s, height: 72 * s, motion: headerItem(0) }, avatar(author, 72 * s)),
        Stack(
          { gap: 2, motion: headerItem(1) },
          name(author),
          Text({ ...face, size: 24 * s, weight: 500, color: tk.muted },
            `@${stripAt(author.handle)}${createdAt ? " · " + formatDate(createdAt) : ""}`),
        ),
      ),
      Frame({ width: 34 * s, height: 34 * s, motion: headerItem(1) },
        icon(platformGlyph(platform, 34 * s, tk.metricIcon), 34 * s)),
    );

    const linked = (line: string) => line.split(/(\s+)/).map(word =>
      /^(?:[@#][a-zA-Z0-9_]+|https?:\/\/\S+)$/.test(word) ? { text: word, color: tk.accent } : { text: word });
    const typed = reveal === "type" ? std.text.type(text, textP, { by: "char", variance: 0.4 }) : null;
    const cursor = typed && t.active === "text" && (typed.typing || std.text.cursor(timeline.seconds, 2));
    const lines = est.hasText ? wrapText(typed?.visible ?? text, charsPerLine) : [];
    const lineP = std.stagger.ms(Math.max(1, lines.length), textP, { windowSeconds: est.textSec, eachMs: 60, capMs: 300 });
    const hero = lines.map((line, i) => {
      const opacity = typed ? 1 : lineP[i] ?? 1;
      const y = std.interpolate(opacity, [0, 1], [16, 0], "easeOutCubic");
      const runs = linked(line || " ");
      if (cursor && i === lines.length - 1) runs.push({ text: "▍", color: tk.accent });
      return Frame(
        { width: colWidth, height: heroSize * 1.16, motion: { opacity, y, style: `opacity:${opacity};transform:translateY(${y}px)` } },
        Text({ ...face, runs, size: heroSize, weight: 700, letterSpacing: -0.025 * heroSize, lineHeight: 1.16 }),
      );
    });
    const mediaWidth = Math.min(colWidth, 1240 * s);
    const mediaHeight = Math.round((media.length === 1 ? 460 : 380) * s);
    const mediaY = (1 - mediaP) * 16;
    const mediaMotion = { opacity: mediaP, y: mediaY, style: `opacity:${mediaP};transform:translateY(${mediaY}px)` };
    const quoted = quote && Stack(
      { width: mediaWidth, direction: "row", gap: 32 * s, motion: mediaMotion },
      Frame({ width: 3, height: "fill", fill: tk.border }),
      Stack(
        { width: mediaWidth - 3 - 32 * s, gap: 14 * s },
        Stack(
          { ...row, gap: 12 }, avatar(quote.author, 40 * s), name(quote.author, true),
          Text({ ...face, size: 24 * s, weight: 500, color: tk.muted }, `@${stripAt(quote.author.handle)}`),
        ),
        Text({ ...face, size: 34 * s, weight: 500, lineHeight: 1.35, color: tk.muted, runs: linked(quote.text) }),
      ),
    );
    const cells = media.slice(0, 4).map((item, i, all) => {
      const gap = 14;
      const three = all.length === 3;
      const w = (mediaWidth - gap) / (three ? 3 : 2);
      const h = (mediaHeight - gap) / 2;
      const x = three ? (i ? 2 * w + gap : 0) : (i % 2) * (w + gap);
      const y = (three ? i === 2 : i >= 2) ? h + gap : 0;
      const width = all.length === 1 ? mediaWidth : three && i === 0 ? 2 * w : w;
      const height = all.length === 4 || (three && i > 0) ? h : mediaHeight;
      const video = item.kind === "video";
      return Frame(
        { x, y, width, height, radius: 20, overflow: "hidden", style: { border: `1px solid ${tk.border}` } },
        Image({ width, height, fit: "cover", src: video ? item.poster ?? item.src : item.src, alt: item.alt }),
        video && Vector({ x: width / 2 - 28, y: height / 2 - 28, width: 56, height: 56 },
          vector.circle({ cx: 28, cy: 28, r: 28, fill: "rgba(0,0,0,0.55)" }),
          vector.path({ d: "M21 16L41 28L21 40Z", fill: "#fff" })),
      );
    });

    const keys = METRIC_ORDER.filter(k => metrics !== "none" && typeof stats[k] === "number");
    const value = (key: typeof keys[number]) => std.text.formatCompact(values[key]);
    const count = { ...face, color: tk.muted, size: 28 * s, weight: 600, tabularNums: true };
    const rail = metrics === "compact"
      ? Text(count, keys.map(value).join(" · "))
      : Stack({ ...row, gap: 56 * s }, ...keys.map(key => Stack(
          { ...row, gap: 12 },
          Vector({ width: count.size, height: count.size, viewBox: { x: 0, y: 0, width: 24, height: 24 } },
            vector.path({ d: METRIC_ICONS[key]!, fill: tk.metricIcon })),
          Text(count, value(key)),
        )));
    const watermark = [brand?.handle ? "@" + stripAt(brand.handle) : "", brand?.label].filter(Boolean).join(" · ");
    const footer = keys.length || watermark ? Stack(
      { width: colWidth, gap: 36 * s, style: { opacity: metricsOpacity } },
      Frame({ width: colWidth, height: 1, fill: tk.divider }),
      Stack(
        { ...row, width: colWidth, justify: "space-between" },
        rail,
        watermark ? Stack(
          { ...row, gap: 10 },
          Frame({ width: 8, height: 8, radius: 4, fill: tk.accent }),
          Text({ ...face, color: tk.muted, size: 24 * s, weight: 500 }, watermark),
        ) : null,
      ),
    ) : null;

    const size = Math.round(Math.max(width, height) * 1.05);
    const top = isPortrait ? height * 0.14 : 100 * s;
    const available = height - top - (isPortrait ? height * 0.2 : 100 * s);
    return Frame(
      { id: "single-post", width, height, overflow: "hidden", fill: canvasBackground(tk, std, 0) },
      Vector(
        { x: width - size * 0.78, y: height - size * 0.7, width: size, height: size, style: { opacity: ghostOpacity } },
        ...svgFragment(platformGlyph("x", size, tk.ghost).replace(' style="flex-shrink:0"', "")),
      ),
      Frame(
        { x: marginX, y: top + exitP * 10, width: colWidth, height: available, style: { opacity: 1 - exitP } },
        Stack(
          { width: colWidth, height: available, justify: "space-between" },
          header,
          Stack(
            { width: colWidth, gap: 44 * s },
            hero.length ? Stack({ width: colWidth }, ...hero) : null,
            quoted,
            cells.length ? Frame({ width: mediaWidth, height: mediaHeight, motion: mediaMotion }, ...cells) : null,
          ),
          footer ?? Frame({ height: 0, width: colWidth }),
        ),
      ),
    );
  },
});
