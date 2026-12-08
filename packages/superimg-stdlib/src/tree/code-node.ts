//! Code primitive — lives outside primitives.ts so the browser player graph
//! can import Html/Image/Video without pulling the lazy `code` capability.

import type { MediaElement } from "./node-types.js";
import { h } from "./h.js";
import { ensureStructuredCodeLowerer } from "./lower-code.js";
import type { BoxProps } from "./primitives.js";
import { tokenize, type HighlightToken, type LangName, type ThemeName } from "../code.js";
import type {
  CodeGutter,
  CodeGutterCell,
  CodeLineRender,
  CodeRun,
  StructuredCodeProps,
} from "./structured-code.js";

const CODE_FONT_FAMILY = "ui-monospace, SFMono-Regular, Menlo, monospace";
const CODE_FONT_SIZE = 14;
const CODE_LINE_HEIGHT = 1.45;

export interface CodeProps extends BoxProps {
  /** Character reveal progress (0..1) for typewriter / progressive reveal. */
  reveal?: number;
  code?: string;
  lang?: LangName;
  theme?: ThemeName;
  lineNumbers?: boolean;
  fontFamily?: string;
  fontSize?: number;
  lineHeight?: number;
}

function sliceTokensByReveal(
  tokens: readonly HighlightToken[],
  totalChars: number,
  reveal: number,
): HighlightToken[] {
  let remaining = Math.round(reveal * totalChars);
  if (remaining <= 0) return [];
  if (remaining >= totalChars) return [...tokens];
  const out: HighlightToken[] = [];
  for (const token of tokens) {
    if (remaining <= 0) break;
    const chars = Array.from(token.text);
    const slice = chars.slice(0, remaining).join("");
    remaining -= Math.min(remaining, chars.length);
    if (slice.length > 0) {
      out.push({ text: slice, color: token.color });
    }
  }
  return out;
}

function splitTokenLines(tokens: readonly HighlightToken[]): HighlightToken[][] {
  const lines: HighlightToken[][] = [[]];
  for (const token of tokens) {
    const parts = token.text.split("\n");
    parts.forEach((part, index) => {
      if (index > 0) lines.push([]);
      if (part) lines[lines.length - 1]!.push({ text: part, color: token.color });
    });
  }
  return lines;
}

export function Code(
  props: CodeProps = {},
): MediaElement<"Code", CodeProps & StructuredCodeProps> {
  ensureStructuredCodeLowerer();
  const source = props.code ?? "";
  const lang = props.lang ?? "ts";
  const theme = props.theme ?? "dark-plus";
  const fontFamily = props.fontFamily ?? CODE_FONT_FAMILY;
  const fontSize =
    typeof props.fontSize === "number" && Number.isFinite(props.fontSize)
      ? props.fontSize
      : CODE_FONT_SIZE;
  const lineHeight =
    typeof props.lineHeight === "number" && Number.isFinite(props.lineHeight)
      ? props.lineHeight
      : CODE_LINE_HEIGHT;
  const cellWidth = fontSize * 0.6;
  const lineBox = fontSize * lineHeight;

  const colored = tokenize(source, theme, lang);
  const rawReveal =
    typeof props.reveal === "number" && Number.isFinite(props.reveal)
      ? Math.max(0, Math.min(1, props.reveal))
      : undefined;
  const tokens =
    rawReveal !== undefined && rawReveal < 1
      ? sliceTokensByReveal(colored.tokens, Array.from(source).length, rawReveal)
      : colored.tokens;

  const lineTokens = splitTokenLines(tokens);
  const lines: CodeLineRender[] = lineTokens.map((line, index) => {
    const runs: CodeRun[] = line.map((token) => ({
      text: token.text,
      ...(token.color ? { color: token.color } : {}),
    }));
    return {
      id: String(index + 1),
      lineNumber: index + 1,
      y: index * lineBox,
      runs,
    };
  });

  let gutter: CodeGutter | undefined;
  if (props.lineNumbers === true) {
    const width = String(lines.length).length;
    const cells: CodeGutterCell[] = lines.map((_, index) => ({
      line: index + 1,
      y: index * lineBox,
      text: String(index + 1).padStart(width, " "),
    }));
    gutter = {
      width: (width + 1) * cellWidth,
      color: colored.foreground,
      opacity: 0.5,
      cells,
    };
  }

  const {
    code: _c,
    lang: _l,
    theme: _t,
    lineNumbers: _n,
    reveal: _r,
    fontFamily: _ff,
    fontSize: _fs,
    lineHeight: _lh,
    ...rest
  } = props;

  return h("Code", {
    ...rest,
    fontFamily,
    fontSize,
    lineHeight,
    cellWidth,
    background: colored.background,
    foreground: colored.foreground,
    ...(gutter ? { gutter } : {}),
    lines,
    code: source,
    lang,
    theme,
    ...(props.lineNumbers !== undefined ? { lineNumbers: props.lineNumbers } : {}),
    pad: rest.pad ?? 16,
  });
}
