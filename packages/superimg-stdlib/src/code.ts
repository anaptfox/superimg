//! Deterministic, synchronous syntax highlighting backed by the multi-language
//! lexer and 16-theme registry in `./code/`.

import { escapeHtml } from "./escape-html.js";
import { getThemes, resolveTheme, tokenColor } from "./code/themes.js";
import { getLangs, tokenizeCode } from "./code/tokenize.js";
import type { LangName, ThemeInput, ThemeName } from "./code/types.js";

export type { LangName, ThemeInput, ThemeName };

export interface HighlightOptions {
  lang: LangName;
  theme?: ThemeInput;
  lineNumbers?: boolean;
}

export interface HighlightToken {
  text: string;
  /** Theme color. Null uses the palette foreground. */
  color: string | null;
}

export interface TokenizeResult {
  background: string;
  foreground: string;
  tokens: HighlightToken[];
}

/** Language-aware synchronous tokenization as flat tokens (with `\n` separators). */
export function tokenize(
  code: string,
  theme: ThemeInput = "dark-plus",
  lang: LangName = "ts",
): TokenizeResult {
  const palette = resolveTheme(theme);
  const lines = tokenizeCode(code, lang);
  const tokens: HighlightToken[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (i > 0) tokens.push({ text: "\n", color: null });
    for (const tok of lines[i]!.tokens) {
      const color = tok.color ?? (tok.kind === "plain" ? null : tokenColor(palette, tok.kind));
      tokens.push({
        text: tok.text,
        color: color === palette.foreground ? null : color,
      });
    }
  }
  return { background: palette.background, foreground: palette.foreground, tokens };
}

function span(color: string, value: string): string {
  return `<span style="color:${color}">${escapeHtml(value)}</span>`;
}

export function highlight(code: string, options: HighlightOptions): string {
  const theme = resolveTheme(options.theme ?? "dark-plus");
  const { tokens } = tokenize(code, theme, options.lang);
  const content = tokens
    .map((token) => (token.color ? span(token.color, token.text) : escapeHtml(token.text)))
    .join("");
  const html = `<pre class="shiki ${theme.name}" style="background-color:${theme.background};color:${theme.foreground}" tabindex="0"><code>${content}</code></pre>`;
  return options.lineNumbers ? addLineNumbers(html) : html;
}

function addLineNumbers(html: string): string {
  return html.replace(
    /(<code[^>]*>)([\s\S]*?)(<\/code>)/,
    (_, open: string, content: string, close: string) => {
      const lines = content.split("\n");
      const padding = String(lines.length).length;
      const numbered = lines
        .map((line, index) => {
          const lineNumber = String(index + 1).padStart(padding, " ");
          return `<span class="line"><span class="line-number" style="user-select:none;opacity:0.5;margin-right:1em;">${lineNumber}</span>${line}</span>`;
        })
        .join("\n");
      return `${open}${numbered}${close}`;
    },
  );
}

export { getThemes, getLangs };
