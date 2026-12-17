// Thread — a post thread as full-bleed typographic slides with a segmented
// progress rail (one segment per post) and a summary end-card.
// Demonstrates: overlapping slide transitions, resolve() + layoutTimeline
// (duration scales with post count AND reading time), string-shorthand
// entries and responsive editions (16:9 / 1:1 / 9:16).

import { define, Fill, Frame, Image, Stack, Text, Vector, vector, svgFragment, layoutTimeline, type RenderContext } from "@foxworth/superimg";
import {
  canvasBackground,
  clamp,
  FONT_FAMILY,
  METRIC_ICONS,
  METRIC_ORDER,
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
  type SocialTheme,
  type TweetStats,
} from "../_shared/social";

export type TransitionStyle = "slide" | "stack" | "flip";
export type PositionStyle = "counter" | "dots" | "none";

/** A thread entry. A plain string is shorthand for { text }. */
export type ThreadEntry = string | { text: string; media?: Media[]; stats?: TweetStats };

export interface ThreadData extends Record<string, unknown> {
  author: Author;
  /** Plain strings or objects; position is derived from array index. */
  tweets: ThreadEntry[];

  // ---- presentation (all optional, smart defaults) ----
  /** default "dark" */
  theme?: SocialTheme;
  /** hex accent; themed default when omitted */
  accent?: string;
  /** card transition; default "slide" */
  transition?: TransitionStyle;
  /** progress indicator; default "dots" (segmented rail). */
  position?: PositionStyle;
  /** optional watermark / CTA */
  brand?: Brand;
}

function entries(data: ThreadData): Array<{ text: string; media?: Media[]; stats?: TweetStats }> {
  return (data.tweets ?? []).map((t) => (typeof t === "string" ? { text: t } : t));
}

/**
 * Seconds per beat → percent phases. Uniform carousel slots sized so the
 * longest post can be read during its settled hold (excluding enter/exit). Called from both resolve() and render().
 */
function estimate(data: ThreadData) {
  const tweets = entries(data);
  const count = tweets.length;
  const slotSec = Math.max(
    ...tweets.map((tw) => Math.max(1.3, wordCount(tw.text) / 3) / (1 - 0.26 - 0.2)),
    1.65,
  );

  const segments: Record<string, number> = { intro: 0.8, tweets: slotSec * Math.max(1, count) };
  if (count > 1) segments.count = 1.4;
  segments.outro = 0.6;

  return { ...layoutTimeline(segments), count, slotSec, hasCount: count > 1 };
}

export default define<ThreadData>({
  editions: {
    landscape: { size: { width: 1920, height: 1080 } },
    square: { size: { width: 1080, height: 1080 } },
    story: { size: { width: 1080, height: 1920 } },
  },
  sample: {
    author: { name: "Maya Chen", handle: "mayabuilds", verified: "blue" },
    tweets: [
      "I stopped opening a video editor. Three things replaced it:",
      "1. The video is a program. Data goes in, frames come out — no timeline to scrub.",
      "2. Motion is a director: phases, springs, staggers. Nothing to nudge by hand.",
      "3. One source exports to video, images, and social sizes. Same input, same authored frame.",
    ],
    theme: "dark",
    transition: "slide",
    brand: { handle: "@superimg", label: "Made with SuperImg" },
  },
  config: {
    width: 1920,
    height: 1080,
    fps: 30,
    duration: "9s", // AST fallback; resolve() overrides from content
    fonts: SOCIAL_FONTS,
  },
  resolve({ data }) {
    const { totalSeconds, phases } = estimate(data);
    return { duration: `${totalSeconds}s`, phases };
  },
  render(ctx: RenderContext<ThreadData>) {
    const { std, width, height, data, isPortrait } = ctx;
    const {
      author,
      theme = "dark",
      accent,
      transition = "slide",
      position = "dots",
      brand,
    } = data;

    const tweets = entries(data);
    const est = estimate(data);
    const t = ctx.director(est.phases);
    const tk = socialTokens(theme, accent);
    const s = isPortrait ? 0.72 : ctx.isSquare ? 0.8 : 1;
    const marginX = Math.round(width * (isPortrait ? 0.085 : 0.073));
    const colWidth = width - marginX * 2;

    const tweetsP = t.in("tweets");

    // ---- persistent header (enters once, holds for the whole video) ----
    const headerIn = t.motion({ id: "header", during: "intro", at: "0s", for: "0.5s", y: -15, easing: "easeOutCubic" });
    const labelIn = t.motion({ id: "label", during: "intro", at: "0.12s", for: "0.45s", y: -10, easing: "easeOutCubic" });
    const ghostOpacity = std.interpolate(t.in("intro"), [0, 1], [0, 1], "easeOutCubic");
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
    const badgeSize = Math.round(24 * s);
    const header = Stack(
      { ...row, width: colWidth, justify: "space-between" },
      Stack({ ...row, gap: 20 * s, motion: headerIn },
        avatar(author, Math.round(64 * s)),
        Stack({ gap: 4 * s },
          Stack({ ...row, height: 36 * s, gap: 10 },
            Text({ ...face, size: 30 * s, weight: 700 }, author.name),
            icon(verifiedBadge(author.verified ?? "none", badgeSize, tk.accent), badgeSize)),
          Text({ ...face, size: 22 * s, weight: 500, color: tk.muted }, "@" + stripAt(author.handle)))),
      Stack({ ...row, gap: 12 * s, motion: labelIn },
        Frame({ width: 9 * s, height: 9 * s, radius: 5 * s, fill: tk.accent }),
        Text({ ...face, color: tk.accent, size: 20 * s, weight: 700, letterSpacing: 4.4 * s }, `THREAD · ${est.count}`)),
    );

    const top = isPortrait ? height * 0.14 : 90 * s;
    const bottom = isPortrait ? height * 0.2 : 90 * s;
    const railTop = top + 94 * s;
    const slideTop = railTop + 26 * s;
    const available = height - bottom - slideTop;
    const segment = colWidth / Math.max(1, tweets.length);
    const rail = position === "dots" && Frame(
      { id: "progress", x: marginX, y: railTop, width: colWidth, height: 6, opacity: headerIn.enter },
      ...tweets.map((_, i) => {
        const width = segment - Math.min(segment * 0.25, 10 * s);
        const fill = clamp(tweetsP * est.count - i, 0, 1);
        return Frame({ x: i * segment, width, height: 6, radius: 3, fill: std.color.alpha(tk.muted, 0.2) },
          width * fill >= 1 && Frame({ width: width * fill, height: 6, fill: tk.accent, radius: 3 }));
      }),
    );

    // Flip uses the projected scale of a turning card on a flat native canvas.
    function slideMotion(phase: string, enter: number, exit: number) {
      const offset = phase === "entering" ? 1 - enter : phase === "exiting" ? -exit : 0;
      const opacity = 1 - Math.abs(offset);
      const x = transition === "slide" ? offset * 0.06 * colWidth : 0;
      const y = transition === "stack" ? offset * (offset < 0 ? 16 : 28) : 0;
      const scale = transition === "flip" ? Math.cos(offset * 70 * Math.PI / 180)
        : transition === "stack" ? 1 - Math.abs(offset) * (offset < 0 ? 0.02 : 0.04) : 1;
      return { x, y, scale, opacity, style: `opacity:${opacity};transform:translate(${x}px,${y}px) scale(${scale})` };
    }

    // Keep unstyled words in one shaping run so spaces and kerning stay intact.
    function linked(line: string) {
      const runs: { text: string; color: string }[] = [];
      for (const word of line.split(/(\s+)/)) {
        const color = /^(?:[@#][a-zA-Z0-9_]+|https?:\/\/\S+)$/.test(word) ? tk.accent : tk.text;
        const prev = runs[runs.length - 1];
        if (prev && prev.color === color) prev.text += word;
        else runs.push({ text: word, color });
      }
      return runs;
    }

    // Reserve 5% at either end and overlap adjacent slides by the exit window.
    const slot = 0.9 / Math.max(1, tweets.length);
    const exitFraction = 0.2;
    const enterFraction = 0.26;
    // ---- slides ----
    const slides = [];
    for (let i = 0; i < tweets.length; i++) {
      const local = (tweetsP - 0.05) / slot - i * (1 - exitFraction);
      const last = i === tweets.length - 1;
      if (local < 0 || (!last && local >= 1)) continue;
      const phase = local < enterFraction ? "entering" :
        !last && local >= 1 - exitFraction ? "exiting" : "hold";
      const enter = std.interpolate(local, [0, enterFraction], [0, 1], "easeOutCubic");
      const exit = std.interpolate(local, [1 - exitFraction, 1], [0, 1], "easeInCubic");
      const tw = tweets[i]!;
      const motion = slideMotion(phase, enter, exit);
      const isHook = i === 0;
      const media = tw.media ?? [];
      const stats = tw.stats ?? {};
      const keys = METRIC_ORDER.filter(key => typeof stats[key] === "number");
      const mediaWidth = Math.min(colWidth, 1240 * s);
      const mediaHeight = Math.min(Math.round(340 * s), available * 0.4);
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
      const bodyWidth = colWidth * (isHook ? 0.92 : 1);
      const textHeight = available - (media.length ? mediaHeight + 40 * s : 0) - (keys.length ? 76 * s : 0);
      const leading = isHook ? 1.06 : 1.2;
      let bodySize = Math.round(Math.min(heroFontSize(tw.text.length), isHook ? 108 : 80) * s);
      const wrap = () => wrapText(tw.text, Math.max(8, Math.floor(bodyWidth / (bodySize * 0.55))));
      let lines = wrap();
      while (bodySize > 18 && lines.length * leading * bodySize > textHeight) {
        bodySize -= 2;
        lines = wrap();
      }
      const count = { ...face, color: tk.muted, size: 26 * s, weight: 600, tabularNums: true };
      slides.push(Frame({ id: "post-" + i, width: colWidth, height: available, motion },
        position === "counter" && Text({ ...count, align: "right", color: tk.accent }, `${i + 1} / ${est.count}`),
        Stack({ width: colWidth, height: available, justify: "center", gap: 40 * s },
          Stack({ width: bodyWidth }, ...lines.map(line => Text({
            ...face, size: bodySize, weight: isHook ? 800 : 600, lineHeight: leading,
            letterSpacing: bodySize * (isHook ? -0.035 : -0.018),
            runs: linked(line),
          }))),
          cells.length > 0 && Frame({ width: mediaWidth, height: mediaHeight }, ...cells),
          keys.length > 0 && Stack({ ...row, gap: 44 * s }, ...keys.map(key => Stack({ ...row, gap: 12 },
            Vector({ width: count.size, height: count.size, viewBox: { x: 0, y: 0, width: 24, height: 24 } },
              vector.path({ d: METRIC_ICONS[key]!, fill: tk.metricIcon })),
            Text(count, std.text.formatCompact(stats[key]!))))),
        ),
      ));
    }

    // ---- summary end-card (the payoff beat) ----
    let summary = null;
    if (est.hasCount && t.in("count") > 0) {
      const shown = Math.max(
        1,
        Math.floor(t.tween(0, est.count, { id: "count.roll", during: "count", at: "0s", for: "0.5s", easing: "easeOutBack" })),
      );
      const numberIn = t.motion({ id: "count.number", during: "count", at: "0s", for: "0.45s", scale: 0.92, easing: "easeOutCubic" });
      const caption = t.motion({ id: "count.caption", during: "count", at: "0.15s", for: "0.4s", y: 12, easing: "easeOutCubic" });
      const watermark = [brand?.handle ? "@" + stripAt(brand.handle) : "", brand?.label].filter(Boolean).join(" · ");
      summary = Stack(
        { id: "summary", width: colWidth, height: available, align: "center", justify: "center", gap: 26 * s },
        Text({ ...face, size: 220 * s, lineHeight: 1, letterSpacing: -8 * s, weight: 900, motion: numberIn }, String(shown)),
        Frame({ width: 120 * s, height: 6, radius: 3, fill: tk.accent, motion: caption }),
        Text({ ...face, size: 32 * s, weight: 600, color: tk.muted, motion: caption },
          "posts in this thread by @" + stripAt(author.handle)),
        watermark && Text({ ...face, size: 24 * s, weight: 500, color: tk.muted, motion: caption }, watermark),
      );
    }
    // Held last slide crossfades out under the incoming summary (no pop-out).
    const slidesFade =
      est.hasCount && t.in("count") > 0
        ? 1 - std.interpolate(t.in("count"), [0, 0.3], [0, 1], "easeInCubic")
        : 1;

    // ---- outro: exits accelerate out ----
    const globalOpacity = 1 - std.interpolate(t.in("outro"), [0, 1], [0, 1], "easeInCubic");

    const size = Math.round(Math.max(width, height) * 1.05);
    return Frame({ id: "post-thread", width, height, overflow: "hidden", fill: canvasBackground(tk, std, 0), opacity: globalOpacity },
      Vector({ x: width - size * 0.78, y: height - size * 0.7, width: size, height: size, style: { opacity: ghostOpacity } },
        ...svgFragment(platformGlyph("x", size, tk.ghost).replace(' style="flex-shrink:0"', ""))),
      Frame({ x: marginX, y: top, width: colWidth, height: 80 * s }, header),
      rail,
      Frame({ x: marginX, y: slideTop, width: colWidth, height: available },
        slidesFade > 0 && Frame({ width: colWidth, height: available, opacity: slidesFade }, ...slides),
        summary),
    );
  },
});
