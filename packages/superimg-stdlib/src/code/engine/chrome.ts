//! Native `Frame`/`Text` decoration around the code node: window chrome and
//! annotation badges (with their collision-avoiding placement). No raw HTML.

import { Frame, inkFor, Text } from "../../tree/primitives.js";
import type { MediaElement } from "../../tree/node-types.js";
import type { CodeChromeInput, CodeChromeOptions, CodeTheme, VimMode } from "../types.js";
import type { CodeEngineDeps } from "./deps.js";
import type { BadgeRequest, Rect } from "./geometry.js";
import { round4 } from "./render.js";

export interface ChromeSpec extends CodeChromeOptions {
  readonly style: "minimal" | "window" | "nvim";
  readonly top: number;
  readonly bottom: number;
  readonly fontSize: number;
}

/** Chrome size follows the frame width only, so it never moves between steps. */
export function resolveChrome(input: CodeChromeInput | undefined, width: number, liveVim = false): ChromeSpec | null {
  if (!input) return null;
  const options: CodeChromeOptions = typeof input === "string" ? { style: input } : input;
  const style = options.style ?? "window";
  const fontSize = Math.round(Math.min(20, Math.max(15, width / 60)));
  return {
    ...options,
    style,
    fontSize,
    top: style === "window" ? Math.round(fontSize * 2.6) : style === "minimal" ? Math.round(fontSize * 2.2) : 0,
    bottom: style === "nvim" ? Math.round(fontSize * 2.1) * (liveVim ? 2 : 1) : 0,
  };
}

interface LabelOptions {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly size: number;
  readonly color: string;
  readonly fontFamily: string;
  readonly align?: "left" | "center" | "right";
  readonly weight?: number;
}

export function label(text: string, options: LabelOptions): MediaElement {
  const { x, y, width, height, size, ...rest } = options;
  const lineHeight = 1.35;
  return Frame(
    { x: round4(x), y: round4(y + (height - size * lineHeight) / 2), width: round4(width), height: round4(size * lineHeight) },
    Text(
      {
        size,
        lineHeight,
        color: rest.color,
        fontFamily: rest.fontFamily,
        align: rest.align ?? "left",
        ...(rest.weight !== undefined ? { weight: rest.weight } : {}),
      },
      text,
    ),
  );
}

export function fitLabel(text: string, cells: number, deps: CodeEngineDeps): string {
  const line = text.replace(/\s+/g, " ").trim();
  if (deps.stringCellWidth(line) <= cells) return line;
  let prefix = "";
  for (const character of line) {
    if (deps.stringCellWidth(prefix + character + "…") > cells) break;
    prefix += character;
  }
  return cells >= 1 ? prefix + "…" : "";
}

export interface ChromeContext {
  readonly width: number;
  readonly height: number;
  readonly theme: CodeTheme;
  readonly fontFamily: string;
  readonly title: string | undefined;
  readonly lang: string;
  readonly line: number;
  readonly column: number;
  readonly vimMode?: VimMode;
  readonly commandBar?: string;
  readonly deps: CodeEngineDeps;
}

export function chromeNodes(chrome: ChromeSpec, ctx: ChromeContext): MediaElement[] {
  const { theme, fontFamily, width } = ctx;
  const size = chrome.fontSize;
  const title = [chrome.title ?? ctx.title, chrome.subtitle].filter(Boolean).join("  ·  ");
  const cell = size * 0.6;
  const measure = (text: string) => ctx.deps.stringCellWidth(text) * cell + 2;
  const stats = chrome.diffStats;

  const statNodes = (right: number, y: number, height: number): MediaElement[] => {
    if (!stats) return [];
    const removed = `−${stats.removed}`;
    const added = `+${stats.added}`;
    const removedX = right - measure(removed);
    const addedX = removedX - measure(added) - cell;
    return [
      label(added, { x: addedX, y, width: measure(added), height, size, color: theme.diffAddBorder, fontFamily }),
      label(removed, { x: removedX, y, width: measure(removed), height, size, color: theme.diffDelBorder, fontFamily }),
    ];
  };

  if (chrome.style !== "nvim") {
    const height = chrome.top;
    const nodes: MediaElement[] = [Frame({ x: 0, y: 0, width, height, fill: theme.surface })];
    const dot = Math.round(size * 0.75);
    let start = size;
    if (chrome.style === "window") {
      [theme.error, theme.warning, theme.diffAddBorder].forEach((color, i) => {
        nodes.push(
          Frame({ x: size + i * (dot + dot * 0.65), y: round4((height - dot) / 2), width: dot, height: dot, radius: dot / 2, fill: color }),
        );
      });
      start = size + dot * 5;
    }
    if (title) {
      const centered = chrome.style === "window";
      nodes.push(
        label(title, {
          x: start,
          y: 0,
          width: Math.max(1, width - (centered ? start * 2 : start + size)),
          height,
          size,
          color: theme.foreground,
          fontFamily,
          align: centered ? "center" : "left",
        }),
      );
    }
    nodes.push(...statNodes(width - size, 0, height));
    nodes.push(Frame({ x: 0, y: height - 1, width, height: 1, fill: theme.border }));
    return nodes;
  }

  const height = ctx.vimMode ? chrome.bottom / 2 : chrome.bottom;
  const y = ctx.height - chrome.bottom;
  const mode = ctx.vimMode ?? chrome.mode ?? "NORMAL";
  const modeColor = {
    NORMAL: theme.accent,
    INSERT: theme.diffAddBorder,
    VISUAL: theme.warning,
    COMMAND: theme.cursor,
  }[mode];
  const modeWidth = measure(` ${mode} `) + size;
  const position = `${ctx.lang}  ${ctx.line}:${ctx.column}`;
  const positionX = width - measure(position) - size;
  const middleX = modeWidth + cell * 2;
  const statsWidth = stats ? measure(`+${stats.added} −${stats.removed}`) + cell * 2 : 0;
  const middleWidth = Math.max(0, positionX - statsWidth - middleX);
  const middle = fitLabel(
    [chrome.branch ? `⎇ ${chrome.branch}` : "", title].filter(Boolean).join("  "),
    Math.floor((middleWidth - 2) / cell),
    ctx.deps,
  );
  const command = ctx.commandBar && fitLabel(ctx.commandBar, Math.floor((width - size * 2 - 2) / cell), ctx.deps);
  return [
    Frame({ x: 0, y, width, height, fill: theme.surface }),
    Frame({ x: 0, y, width: round4(modeWidth), height, fill: modeColor }),
    label(mode, {
      x: 0,
      y,
      width: modeWidth,
      height,
      size,
      color: inkFor(modeColor, { light: theme.foreground, dark: theme.background }),
      fontFamily,
      align: "center",
      weight: 700,
    }),
    ...(middle
      ? [label(middle, { x: middleX, y, width: middleWidth, height, size, color: theme.foreground, fontFamily })]
      : []),
    ...statNodes(positionX - cell * 2, y, height),
    label(position, { x: positionX, y, width: measure(position), height, size, color: theme.foreground, fontFamily }),
    ...(ctx.vimMode
      ? [Frame({ x: 0, y: y + height, width, height, fill: theme.background })]
      : []),
    ...(command && ctx.vimMode
      ? [label(command, {
          x: size,
          y: y + height,
          width: width - size * 2,
          height,
          size,
          color: ctx.vimMode === "COMMAND" ? theme.foreground : theme.gutterActive,
          fontFamily,
        })]
      : []),
  ];
}

// ---------------------------------------------------------------------------
// Annotation badges
// ---------------------------------------------------------------------------

export interface PlacedBadge extends Rect {
  readonly key: string;
  readonly opacity: number;
  readonly lines: readonly string[];
  readonly accent: string;
  readonly fontSize: number;
  readonly lineHeightPx: number;
  readonly padX: number;
  readonly padY: number;
}

const overlap = (a: Rect, b: Rect): number =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

export interface BadgeSpace {
  /** Region a badge must stay inside. `bottom` is Infinity for auto height. */
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/**
 * Places badges in viewport coordinates. Each tries its preferred side, then
 * the other side, the end of the line and farther offsets, taking the first
 * spot that covers no code and no earlier badge (else the least covered one).
 */
export function placeBadges(
  requests: readonly (BadgeRequest & { readonly lineEndX: number })[],
  codeRects: readonly Rect[],
  space: BadgeSpace,
  codeFontSize: number,
  deps: CodeEngineDeps,
): PlacedBadge[] {
  const fontSize = round4(Math.max(11, codeFontSize * 0.8));
  const lineHeightPx = Math.round(fontSize * 1.35);
  const padX = Math.round(fontSize * 0.6);
  const padY = Math.round(fontSize * 0.2);
  const gap = 3;
  const placed: PlacedBadge[] = [];

  for (const request of requests) {
    const lines = request.text.split("\n");
    const textWidth = Math.max(...lines.map((line) => deps.stringCellWidth(line))) * fontSize * 0.62;
    const width = Math.min(space.right - space.left, Math.ceil(textWidth + padX * 2 + 6));
    const height = lines.length * lineHeightPx + padY * 2;
    const { anchor } = request;
    const x = Math.min(Math.max(anchor.x, space.left), space.right - width);
    const above = (k: number) => ({ x, y: anchor.y - gap - height * k - gap * (k - 1), width, height });
    const below = (k: number) => ({ x, y: anchor.y + anchor.height + gap + (height + gap) * (k - 1), width, height });
    const right = {
      x: Math.min(request.lineEndX + fontSize, space.right - width),
      y: anchor.y + (anchor.height - height) / 2,
      width,
      height,
    };
    const preference =
      request.placement === "auto" ? (request.kind === "type" ? "above" : "below") : request.placement;
    const [first, second] = preference === "above" ? [above, below] : [below, above];
    // Past any badge already sharing the anchor's row.
    const beyond = {
      ...right,
      x: Math.min(
        placed.reduce(
          (edge, other) =>
            other.y < right.y + height && right.y < other.y + other.height
              ? Math.max(edge, other.x + other.width + gap * 2)
              : edge,
          right.x,
        ),
        space.right - width,
      ),
    };
    const belowPlaced: Rect[] = placed.map((other) => ({
      x,
      y: other.y + other.height + gap * 2,
      width,
      height,
    }));
    const candidates: Rect[] = [
      ...(preference === "right" ? [right, first(1), second(1)] : [first(1), second(1), right]),
      beyond,
      first(2),
      second(2),
      first(3),
      second(3),
      first(4),
      second(4),
      first(5),
      second(5),
      first(6),
      second(6),
      ...belowPlaced,
    ];

    let best: Rect | undefined;
    let bestCost = Number.POSITIVE_INFINITY;
    for (const candidate of candidates) {
      const y = Math.min(Math.max(candidate.y, space.top), space.bottom - height);
      // Clamping moved it, so it no longer sits where the candidate intended.
      const moved = Math.abs(y - candidate.y);
      const spot = { ...candidate, y };
      const codeCost = codeRects.reduce((sum, other) => sum + overlap(spot, other), 0);
      const badgeCost = placed.reduce((sum, other) => sum + overlap(spot, other), 0) * 4;
      const cost = codeCost + badgeCost + moved * width * 0.01;
      if (cost < bestCost - 1e-6) {
        best = spot;
        bestCost = cost;
      }
      if (cost === 0) break;
    }
    placed.push({ ...best!, key: request.key, opacity: 1, lines, accent: request.accent, fontSize, lineHeightPx, padX, padY });
  }
  return placed;
}

export function badgeNode(
  badge: PlacedBadge,
  id: string,
  origin: { x: number; y: number },
  theme: CodeTheme,
  fontFamily: string,
): MediaElement {
  const width = round4(badge.width);
  const height = round4(badge.height);
  return Frame(
    {
      id,
      x: round4(origin.x + badge.x),
      y: round4(origin.y + badge.y),
      width,
      height,
      radius: 6,
      overflow: "hidden",
      fill: theme.surface,
      style: { border: `1px solid ${theme.border}`, opacity: round4(badge.opacity) },
    },
    Frame({ x: 0, y: 0, width: 3, height, fill: badge.accent }),
    ...badge.lines.map((line, i) =>
      Frame(
        { x: badge.padX + 3, y: badge.padY + i * badge.lineHeightPx, width: Math.max(1, width - badge.padX - 3), height: badge.lineHeightPx },
        Text(
          { size: badge.fontSize, lineHeight: badge.lineHeightPx / badge.fontSize, color: theme.foreground, fontFamily },
          line,
        ),
      ),
    ),
  );
}
