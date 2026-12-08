//! Portable code imports shared by the Node and browser compilers.
import {
  normalizeLang,
  parseDirectives,
  resolveTheme,
  tokenColor,
  tokenizeCode,
  type HighlightedCode,
  type ThemeName,
} from "@superimg/stdlib/code-studio";

export const CODE_QUERY_SUFFIX = "?superimg-code";
export const TWOSLASH_QUERY_SUFFIX = "?twoslash";

const CODE_QUERY = /\?(?:superimg-code|twoslash)(?=&|$)/;

export interface CodeImportQuery {
  /** The import specifier without its query. */
  readonly path: string;
  readonly theme?: string;
  readonly lang?: string;
  readonly twoslash: boolean;
}

export function isCodeImportQuery(id: string): boolean {
  return CODE_QUERY.test(id);
}

/** Returns null for other imports. Throws on a code query with unusable parameters. */
export function parseCodeQuery(id: string): CodeImportQuery | null {
  const match = CODE_QUERY.exec(id);
  if (!match) return null;
  const [marker, ...params] = id.slice(match.index + 1).split("&");
  let twoslash = marker === "twoslash";
  const values: { theme?: string; lang?: string } = {};
  for (const param of params) {
    const equals = param.indexOf("=");
    const key = equals < 0 ? param : param.slice(0, equals);
    const value = equals < 0 ? "" : decodeURIComponent(param.slice(equals + 1));
    if (key === "twoslash" && equals < 0) twoslash = true;
    else if ((key === "theme" || key === "lang") && value !== "") values[key] = value;
    else {
      throw new TypeError(
        `Unsupported code import parameter ${JSON.stringify(param)} in ${JSON.stringify(id)}; use theme=<name>, lang=<name>, or twoslash.`,
      );
    }
  }
  return { path: id.slice(0, match.index), ...values, twoslash };
}

export function codeProjectionOptions(file: string, opts: { lang?: string; theme?: string }) {
  const base = file.split(/[\\/]/).at(-1)!;
  const dot = base.lastIndexOf(".");
  const rawLang = (opts.lang ?? (dot > 0 ? base.slice(dot + 1) : "")).toLowerCase() || "text";
  const lang = normalizeLang(rawLang);
  const theme = (opts.theme ?? "tokyo-night") as ThemeName;
  return { rawLang, lang, theme, palette: resolveTheme(theme) };
}

/** A final newline ends the last line; it does not add an empty line to render. */
export function normalizeCodeSource(source: string): string {
  return source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/\n$/, "");
}

export function projectCode(source: string, options: ReturnType<typeof codeProjectionOptions>) {
  const { lang, theme, palette } = options;
  const { code, annotations, ...directives } = parseDirectives(source, lang);
  const tokens = tokenizeCode(code, lang);
  const hasDirectives = directives.focusLines.length > 0 || directives.diffLines.length > 0 ||
    directives.folds.length > 0 || directives.anchors.length > 0 || directives.concepts.length > 0 ||
    Object.keys(directives.entities).length > 0;
  const highlighted: HighlightedCode = {
    kind: "highlighted-code",
    lang,
    theme,
    lines: tokens.map((line) => ({
      tokens: line.tokens.map((token) => ({ ...token, color: tokenColor(palette, token.kind) })),
    })),
    ...(annotations.length > 0 ? { annotations } : {}),
    ...(hasDirectives ? { directives } : {}),
  };
  return { code, tokens, highlighted };
}

export function serializeHighlightedCode(highlighted: HighlightedCode): string {
  return JSON.stringify(highlighted, (_key, value: unknown) => value instanceof RegExp
    ? { $superimgRegExp: [value.source, value.flags] }
    : value);
}

export function reviveCodeSelector(_key: string, value: unknown): unknown {
  if (value && typeof value === "object" && "$superimgRegExp" in value) {
    const fields = value.$superimgRegExp;
    if (Array.isArray(fields) && fields.length === 2) {
      const [source, flags] = fields;
      if (typeof source === "string" && typeof flags === "string") return new RegExp(source, flags);
    }
  }
  return value;
}

/** A dependency-free ES module for one pre-tokenized file. */
export function codeModuleSource(highlighted: HighlightedCode): string {
  const json = serializeHighlightedCode(highlighted);
  // Ordinary imports emit plain data. Recreate selectors only if a directive uses one.
  return json.includes('"$superimgRegExp":')
    ? `export default JSON.parse(${JSON.stringify(json)}, ${reviveCodeSelector.toString()});\n`
    : `export default ${json};\n`;
}
