// Testimonial Split — a magazine spread: oat panel, forest field, coral pull.
// The portrait is drawn, not photographed, so this runs with no network at all.

import { video, Frame, Text, Image, Vector, vector, type RenderContext, googleFont } from "@foxworth/superimg";
import { radial } from "../../radial.js";
import { portrait } from "./portrait";

export interface QuoteChunk {
  text: string;
  highlights: string[];
}

export interface TestimonialData extends Record<string, unknown> {
  question: string;
  quoteChunks: QuoteChunk[];
  closingQuote: string;
  name: string;
  title: string;
  /** Inline data URI for the drawn portrait. */
  photoUrl: string;
  orgName: string;
  brandColor: string;
}

const FOREST = "#122019";
const FOREST_DEEP = "#0A130E";
const OAT = "#EDE4D3";

export default video<TestimonialData>({
  duration: "18s",
  poster: "9s",
  fonts: [googleFont("Fraunces:wght@600;700"), googleFont("Archivo:wght@500;700"), googleFont("DM+Mono:wght@400;500")],
  editions: {
    square: { size: { width: 1080, height: 1080 } },
    story: { size: { width: 1080, height: 1920 } },
  },
  audio: {
    id: "bed",
    src: "../../_assets/lofi-bg.mp3",
    role: "music",
    volume: 0.4,
    fadeIn: "0.6s",
    fadeOut: "2.4s",
    loop: true,
  },
  sample: {
    question: "Why do you build in the open?",
    quoteChunks: [
      {
        text: "Working in public made the project a CRAFT.",
        highlights: ["CRAFT"],
      },
      {
        text: "Every PR brings a REVIEW I could never afford.",
        highlights: ["REVIEW"],
      },
      {
        text: "The work outlives the job. Nobody TELLS YOU that.",
        highlights: ["TELLS YOU"],
      },
    ],
    closingQuote: "Build where people can see it.",
    name: "Leslie Ward",
    title: "Staff Engineer",
    photoUrl: portrait({ paper: "#EDE4D3", ink: "#122019", accent: "#E2705A" }),
    orgName: "Northwind Collective",
    brandColor: "#E2705A",
  },
  render(ctx: RenderContext<TestimonialData>) {
    const { std, width, height, data } = ctx;
    const stacked = ctx.isPortrait || ctx.isSquare;
    const { question, quoteChunks, closingQuote, name, title, photoUrl, orgName, brandColor } =
      data;

    const t = ctx.director({
      intro: "1s",
      content: "13.4s",
      close: "2.6s",
      exit: "1s",
    });

    const introP = t.in("intro");
    const contentP = t.in("content");
    const outroP = t.in("close");
    const exitP = t.in("exit");
    const opened = contentP > 0 || outroP > 0;

    // The spread lifts and dims as a single object rather than piece by piece.
    const spreadOut = std.interpolate(exitP, [0, 1], [0, 1], "easeInCubic");

    const wipeP = std.clamp01(introP / 0.55);
    const edge = width * std.interpolate(1 - wipeP, [0, 1], [-0.5, 1], "easeInOutCubic");

    // Panel geometry: a column beside the quote, or a band above it.
    const panelW = stacked ? width : Math.round(width * 0.37);
    const panelH = stacked ? Math.round(height * 0.42) : height;
    const panelSlide = std.interpolate(
      opened ? 1 : std.clamp01((introP - 0.35) / 0.65),
      [0, 1],
      [1, 0],
      "easeOutExpo",
    );
    const panelOffset = stacked ? -panelH * panelSlide : -panelW * panelSlide;

    const faceSize = Math.round(Math.min(panelW * 0.56, panelH * 0.42));
    const faceX = Math.round((panelW - faceSize) / 2);
    const faceY = Math.round(stacked ? panelH * 0.14 : height * 0.19);
    const faceIn = std.spring(0.86, 1, std.clamp01((opened ? 1 : introP / 0.9 - 0.4) * 1.6), "gentle");

    const colX = stacked ? Math.round(width * 0.08) : panelW + Math.round(width * 0.055);
    const colW = stacked
      ? width - colX * 2
      : width - colX - Math.round(width * 0.055);
    const colY = stacked ? panelH + Math.round(height * 0.06) : Math.round(height * 0.17);

    const quoteSize = ctx.isSquare ? 46 : stacked
      ? Math.round(height * 0.028)
      : Math.round(Math.min(height * 0.048, colW * 0.042));
    const quoteBoxH = stacked ? Math.round(height * 0.30) : Math.round(height * 0.44);

    // Three chunks share the content phase; each gets a rise, a hold, a fall.
    const chunks = quoteChunks.length ? quoteChunks : [{ text: closingQuote, highlights: [] }];
    const chunkCount = chunks.length;
    const cursor = contentP * chunkCount;
    const index = Math.min(chunkCount - 1, Math.floor(cursor));
    const local = cursor - index;
    const chunk = chunks[index]!;

    const rise = std.interpolate(std.clamp01(local * 5), [0, 1], [0, 1], "easeOutCubic");
    const fall = std.interpolate(std.clamp01((local - 0.86) / 0.14), [0, 1], [0, 1], "easeInCubic");
    const chunkOp = opened && outroP === 0 ? rise * (1 - fall) : 0;
    const chunkY = std.interpolate(rise, [0, 1], [22, 0], "easeOutCubic") + fall * 14;
    const markDraw = std.clamp01((local - 0.22) / 0.3);

    const closeOp = std.interpolate(std.clamp01(outroP * 2.2), [0, 1], [0, 1], "easeOutCubic");
    const closeY = std.interpolate(closeOp, [0, 1], [26, 0], "easeOutCubic");

    const eyebrowOp = std.clamp01((opened ? 1 : (introP - 0.5) * 3)) * (1 - closeOp);
    const ruleW = Math.round(colW * 0.18 * eyebrowOp);

    // Keep multi-word highlights on a single line. The same measured offsets
    // position each colored text run and its animated underline.
    const closing = outroP > 0;
    const fontSize = closing ? Math.round(quoteSize * 1.32) : quoteSize;
    const fontWeight = closing ? 700 : 600;
    const letterSpacing = closing ? 0 : -0.01 * fontSize;
    const lineHeight = closing ? 1.24 : 1.42;
    const fontFamily = "Fraunces, Georgia, serif";
    const metrics = {
      fontSize, fontWeight, lineHeight, letterSpacing, fontFamily,
      measurer: {
        measure(text: string) {
          const measured = ctx.measureText?.measure(text, { fontFamily, fontSize, fontWeight, letterSpacing });
          if (measured?.exact) return measured;
          // A host without Fraunces metrics still needs room for wide capitals.
          const em = Array.from(text).reduce((total, c) => total +
            (/\s/.test(c) ? 0.29 : /[il.,:;!']/.test(c) ? 0.3 : /[MW]/.test(c) ? 1 : /[A-Zmw]/.test(c) ? 0.76 : 0.56), 0);
          return { width: em * fontSize + text.length * letterSpacing,
            ascent: fontSize * 0.8, descent: fontSize * 0.2, exact: false };
        },
      },
    };
    const marks = (closing ? [] : chunk.highlights)
      .filter(Boolean).map(text => text.replaceAll(" ", "\u00a0"));
    const copy = closing ? closingQuote : chunk.highlights.reduce(
      (text, mark) => mark ? text.replace(mark, () => mark.replaceAll(" ", "\u00a0")) : text,
      chunk.text,
    );
    const quoteLines = std.svg.wrapText(copy, colW, metrics).lines.map((line, row) => {
      const spans = [];
      let start = 0;
      while (start < line.text.length) {
        const next = marks
          .map(mark => ({ mark, index: line.text.indexOf(mark, start) }))
          .filter(hit => hit.index >= 0).sort((a, b) => a.index - b.index)[0];
        const accented = next?.index === start;
        const end = accented ? start + next.mark.length : next?.index ?? line.text.length;
        const run = line.text.slice(start, end);
        const x = std.svg.measureText(line.text.slice(0, start), metrics).width;
        const runWidth = std.svg.measureText(run, metrics).width;
        spans.push(Frame(
          { x, width: Math.max(runWidth, colW - x), height: line.height },
          Text({ fontFamily, size: fontSize, weight: fontWeight, lineHeight, letterSpacing,
            color: accented ? brandColor : OAT }, run),
          accented && markDraw > 0 && Frame({
            id: `underline-${row}-${start}`, width: runWidth * markDraw,
            y: line.height - fontSize * 0.1, height: fontSize * 0.09, fill: brandColor, opacity: 0.75,
          }),
        ));
        start = end;
      }
      return Frame({ y: row * line.height, width: colW, height: line.height }, ...spans);
    });

    const tickWidth = Math.max(1, Math.min(Math.round(colW * 0.06), colW / chunkCount - 10));
    const ticks = Array.from({ length: chunkCount }, (_, i) => Frame({
      x: i * (tickWidth + 10), width: tickWidth, height: 4,
      fill: i === index && !closing ? brandColor : OAT,
      opacity: i === index ? 1 : closing || i < index ? 0.3 : 0.12,
    }));

    const footH = Math.round(height * (stacked ? 0.085 : 0.1));

    return Frame(
      {
        id: "spread",
        width: "fill",
        height: "fill",
        motion: {
          opacity: 1 - spreadOut, scale: 1 - spreadOut * 0.02, phase: "steady",
          style: `opacity:${1 - spreadOut};transform:scale(${1 - spreadOut * 0.02})`,
        },
      },
      radial(width, height, stacked ? 0.5 : 0.72, stacked ? 0.78 : 0.4, 1.2, 1.2, [FOREST, FOREST_DEEP]),

      Frame(
        {
          id: "panel",
          x: stacked ? 0 : Math.round(panelOffset),
          y: stacked ? Math.round(panelOffset) : 0,
          width: panelW,
          height: panelH,
          fill: OAT,
        },
        Image({
          id: "portrait", src: photoUrl, fit: "contain",
          x: faceX + faceSize * (1 - faceIn) / 2, y: faceY + faceSize * (1 - faceIn) / 2,
          width: faceSize * faceIn, height: faceSize * faceIn,
        }),
        Frame(
          {
            x: Math.round(panelW * 0.1),
            y: faceY + faceSize + Math.round(height * 0.045),
            width: Math.round(panelW * 0.8),
            height: Math.round(height * 0.06),
          },
          Text(
            {
              variant: "title",
              size: Math.round(Math.min(panelW * 0.085, height * 0.042)),
              weight: 700,
              color: FOREST,
              fontFamily: "'Archivo', system-ui, sans-serif",
              align: "center",
              letterSpacing: -0.5,
            },
            name,
          ),
        ),
        Frame(
          {
            x: Math.round(panelW * 0.1),
            y: faceY + faceSize + Math.round(height * 0.105),
            width: Math.round(panelW * 0.8),
            height: Math.round(height * 0.04),
          },
          Text(
            {
              variant: "caption",
              size: Math.round(Math.min(panelW * 0.038, height * 0.019)),
              weight: 500,
              color: `${FOREST}B0`,
              fontFamily: "'DM Mono', ui-monospace, monospace",
              align: "center",
              letterSpacing: 3,
            },
            title.toUpperCase(),
          ),
        ),
        Frame({
          x: Math.round(panelW * 0.42),
          y: faceY + faceSize + Math.round(height * 0.026),
          width: Math.round(panelW * 0.16),
          height: 3,
          fill: brandColor,
        }),
      ),

      Frame(
        { id: "eyebrow", x: colX, y: colY, width: colW, height: Math.round(height * 0.05) },
        Text(
          {
            variant: "label",
            size: Math.round(Math.min(colW * 0.028, height * 0.024)),
            weight: 500,
            color: brandColor,
            fontFamily: "'DM Mono', ui-monospace, monospace",
            letterSpacing: 4,
            maxWidth: colW,
            style: { opacity: eyebrowOp },
          },
          question.toUpperCase(),
        ),
      ),
      Frame({
        x: colX,
        y: colY + Math.round(height * 0.055),
        width: Math.max(1, ruleW),
        height: 2,
        fill: `${OAT}55`,
        style: { opacity: ruleW > 1 ? 1 : 0 },
      }),

      Frame({
        id: "quote",
        x: colX,
        y: colY + Math.round(height * 0.1) + (closing ? closeY : chunkY),
        width: colW,
        height: quoteBoxH,
        opacity: closing ? closeOp : chunkOp,
      }, ...quoteLines),

      Frame({
        id: "ticks",
        x: colX,
        y: colY + Math.round(height * 0.1) + quoteBoxH,
        width: colW,
        height: 20,
      }, ...ticks),

      Frame(
        {
          id: "footer",
          x: 0,
          y: height - footH,
          width,
          height: footH,
          fill: brandColor,
        },
        Frame(
          {
            x: Math.round(width * 0.055),
            y: Math.round(footH * 0.34),
            width: Math.round(width * 0.5),
            height: Math.round(footH * 0.4),
          },
          Text(
            {
              variant: "caption",
              size: Math.round(Math.min(width * 0.016, footH * 0.3)),
              weight: 700,
              color: FOREST,
              fontFamily: "'Archivo', system-ui, sans-serif",
              letterSpacing: 5,
            },
            orgName.toUpperCase(),
          ),
        ),
        Frame(
          {
            x: Math.round(width * 0.445),
            y: Math.round(footH * 0.34),
            width: Math.round(width * 0.5),
            height: Math.round(footH * 0.4),
          },
          Text(
            {
              variant: "caption",
              size: Math.round(Math.min(width * 0.016, footH * 0.3)),
              weight: 500,
              color: `${FOREST}CC`,
              fontFamily: "'DM Mono', ui-monospace, monospace",
              align: "right",
              letterSpacing: 3,
            },
            `${name} · ${title}`.toUpperCase(),
          ),
        ),
      ),

      wipeP < 1
        ? Vector(
            { id: "wipe", width, height, viewBox: { x: 0, y: 0, width, height } },
            vector.path({ d: `M0 0 H${edge + width / 2} L${edge} ${height} H0 Z`, fill: brandColor }),
          )
        : null,
    );
  },
});
