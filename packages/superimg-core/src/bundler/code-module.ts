//! Build-time pre-tokenization for `?superimg-code` and `?twoslash` imports.
//!
//! A source file becomes a `HighlightedCode` value while the template is
//! bundled, so no highlighter ships to the frame. Shiki and Twoslash are used
//! only when the consumer project installs them. Without them the built-in
//! SuperImg lexers produce the same shape with no extra packages.
//!
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  resolveTheme,
  tokenColor,
  type CodeAnnotation,
  type HighlightedCode,
  type LangName,
  type LexLine,
  type LexToken,
  type ThemeName,
} from "@superimg/stdlib/code-studio";
import {
  codeProjectionOptions,
  normalizeCodeSource,
  projectCode,
  reviveCodeSelector,
  serializeHighlightedCode,
  type CodeImportQuery,
} from "./code-module.shared.js";
export { CODE_QUERY_SUFFIX, TWOSLASH_QUERY_SUFFIX, isCodeImportQuery, parseCodeQuery, codeModuleSource } from "./code-module.shared.js";


/** Bump whenever the same inputs must produce different output. */
const ABI_VERSION = 2;

// ---------------------------------------------------------------------------
// Optional consumer packages
// ---------------------------------------------------------------------------

interface OptionalPackage {
  readonly entry: string;
  /** `name@version`, part of the cache key. */
  readonly identity: string;
}

function packageIdentity(name: string, entry: string): string {
  let directory = dirname(entry);
  while (true) {
    const manifest = join(directory, "package.json");
    if (existsSync(manifest)) {
      try {
        const json = JSON.parse(readFileSync(manifest, "utf8")) as { name?: string; version?: string };
        if (json.name === name) return `${name}@${json.version ?? "unknown"}`;
      } catch {
        // Keep walking: an unreadable manifest does not identify the package.
      }
    }
    const parent = dirname(directory);
    if (parent === directory) return `${name}@unknown`;
    directory = parent;
  }
}

/**
 * Find a package installed in a `node_modules` above `from`. Nothing is loaded.
 * `NODE_PATH` and global folders are ignored: package runners set them, and the
 * output must not change with the command that started the build.
 */
function findPackage(name: string, from: string): OptionalPackage | null {
  let directory = dirname(from);
  while (!existsSync(join(directory, "node_modules", name, "package.json"))) {
    const parent = dirname(directory);
    if (parent === directory) return null;
    directory = parent;
  }
  try {
    const entry = createRequire(join(directory, "package.json")).resolve(name);
    return { entry, identity: packageIdentity(name, entry) };
  } catch {
    return null;
  }
}

function findTwoslash(from: string): OptionalPackage | null {
  const direct = findPackage("twoslash", from);
  if (direct) return direct;
  // Strict package managers expose Twoslash only to the Shiki integration.
  const integration = findPackage("@shikijs/twoslash", from);
  return integration ? findPackage("twoslash", integration.entry) : null;
}

async function loadPackage<T>(found: OptionalPackage): Promise<T> {
  return await import(/* @vite-ignore */ pathToFileURL(found.entry).href) as T;
}

// ---------------------------------------------------------------------------
// Annotation helpers
// ---------------------------------------------------------------------------

const IDENTIFIER_CHAR = /[\p{L}\p{N}_$]/u;

/** Start columns the code engine counts for a string `match`, in `nth` order. */
function matchStarts(line: string, match: string): number[] {
  const starts: number[] = [];
  const guardStart = IDENTIFIER_CHAR.test(match[0]!);
  const guardEnd = IDENTIFIER_CHAR.test(match[match.length - 1]!);
  for (let at = line.indexOf(match); at >= 0; at = line.indexOf(match, at + 1)) {
    if (guardStart && IDENTIFIER_CHAR.test(line[at - 1] ?? "")) continue;
    if (guardEnd && IDENTIFIER_CHAR.test(line[at + match.length] ?? "")) continue;
    starts.push(at);
  }
  return starts;
}

/** A string `match` and `nth` that select the text at `start`. */
function matchAt(line: string, start: number, length: number): { match?: string; nth?: number } {
  const match = line.slice(start, start + length);
  if (match === "") return {};
  const nth = matchStarts(line, match).indexOf(start);
  return { match, ...(nth > 0 ? { nth } : {}) };
}

// ---------------------------------------------------------------------------
// Twoslash
// ---------------------------------------------------------------------------

interface TwoslashNode {
  readonly type: string;
  /** 0-based position in the transformed code. */
  readonly line: number;
  readonly character: number;
  readonly length: number;
  readonly text?: string;
}

interface TwoslashModule {
  twoslasher(code: string, extension: string, options?: object): { code: string; nodes: readonly TwoslashNode[] };
}

const TWOSLASH_EXTENSIONS: Partial<Record<LangName, string>> = {
  typescript: "ts", tsx: "tsx", javascript: "js", jsx: "jsx",
};

/** Null means external TypeScript inputs can change without a local graph edit. */
export function codeImportCacheIdentity(file: string, query: CodeImportQuery): string | null {
  const { lang } = codeProjectionOptions(file, query);
  if (query.twoslash && TWOSLASH_EXTENSIONS[lang] && findTwoslash(file)) return null;
  return JSON.stringify([ABI_VERSION, findPackage("shiki", file)?.identity ?? null]);
}

/**
 * Explicit `^?` queries become type annotations and compiler errors become
 * error annotations. Twoslash also reports a hover for every identifier; those
 * would cover the code, so only queried ones are kept.
 */
async function runTwoslash(
  found: OptionalPackage,
  code: string,
  extension: string,
  filePath: string,
): Promise<{ code: string; annotations: CodeAnnotation[] }> {
  const { twoslasher } = await loadPackage<TwoslashModule>(found);
  let result: ReturnType<TwoslashModule["twoslasher"]>;
  try {
    result = twoslasher(code, extension, { vfsRoot: dirname(filePath), cache: false, fsCache: false, handbookOptions: { noErrorValidation: true } });
  } catch (cause) {
    throw new Error(`Twoslash failed for ${filePath}: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
  }
  const output = result.code.replace(/\n$/, "");
  const lines = output.split("\n");
  const annotations: CodeAnnotation[] = [];
  for (const node of result.nodes) {
    const kind = node.type === "query" ? "type" : node.type === "error" ? "error" : undefined;
    const line = lines[node.line];
    if (!kind || line === undefined || !node.text) continue;
    annotations.push({ kind, line: node.line + 1, ...matchAt(line, node.character, node.length), text: node.text });
  }
  return { code: output, annotations };
}

/** Map 1-based lines of `before` to lines of `after`, which only has lines removed. */
function survivingLines(before: string, after: string): Map<number, number> {
  const kept = after.split("\n");
  const map = new Map<number, number>();
  let next = 0;
  before.split("\n").forEach((line, index) => {
    if (next < kept.length && line === kept[next]) map.set(index + 1, ++next);
  });
  return map;
}

// ---------------------------------------------------------------------------
// Shiki
// ---------------------------------------------------------------------------

interface ShikiToken {
  readonly content: string;
  readonly color?: string;
  /** TextMate bit set: 1 italic, 2 bold, 4 underline. */
  readonly fontStyle?: number;
}

interface ShikiModule {
  codeToTokens(code: string, options: { lang: string; theme: string }): Promise<{ tokens: readonly (readonly ShikiToken[])[] }>;
  readonly bundledLanguages?: object;
  readonly bundledThemes?: object;
}

/** SuperImg theme names that Shiki publishes under another name. */
const SHIKI_THEMES: Partial<Record<ThemeName, string>> = {
  "gruvbox-dark": "gruvbox-dark-medium",
  kanagawa: "kanagawa-wave",
};

/**
 * Shiki supplies color and style. Token kinds drive token identity in code
 * transitions, so each Shiki token is cut at the SuperImg lexer's boundaries
 * and takes that lexer's kind.
 */
function mergeTokens(shiki: readonly ShikiToken[], lexed: readonly LexToken[], fallbackColor: (token: LexToken) => string): LexToken[] {
  const result: LexToken[] = [];
  let index = 0;
  let end = lexed[0]?.text.length ?? 0;
  let column = 0;
  for (const token of shiki) {
    let rest = token.content;
    while (rest !== "") {
      while (index < lexed.length - 1 && column >= end) end += lexed[++index]!.text.length;
      const text = end > column ? rest.slice(0, end - column) : rest;
      const kind = lexed[index]?.kind ?? "plain";
      const style = token.fontStyle !== undefined && token.fontStyle > 0 ? token.fontStyle : 0;
      result.push({
        text,
        kind,
        color: token.color ?? fallbackColor({ text, kind }),
        ...(style & 1 ? { italic: true } : {}),
        ...(style & 2 ? { bold: true } : {}),
        ...(style & 4 ? { underline: true } : {}),
      });
      column += text.length;
      rest = rest.slice(text.length);
    }
  }
  return result;
}

/** Null when Shiki does not publish the theme. */
async function shikiLines(
  found: OptionalPackage,
  code: string,
  rawLang: string,
  lang: LangName,
  themeName: ThemeName,
  lexed: readonly LexLine[],
): Promise<LexLine[] | null> {
  const shiki = await loadPackage<ShikiModule>(found);
  const theme = SHIKI_THEMES[themeName] ?? themeName;
  if (shiki.bundledThemes && !Object.hasOwn(shiki.bundledThemes, theme)) return null;
  const languages = shiki.bundledLanguages;
  const shikiLang = !languages || Object.hasOwn(languages, rawLang)
    ? rawLang
    : Object.hasOwn(languages, lang) ? lang : "text";
  const { tokens } = await shiki.codeToTokens(code, { lang: shikiLang, theme });
  const palette = resolveTheme(themeName);
  return lexed.map((line, index) => ({
    tokens: mergeTokens(tokens[index] ?? [], line.tokens, (token) => tokenColor(palette, token.kind)),
  }));
}

// ---------------------------------------------------------------------------
// Cache
// ---------------------------------------------------------------------------

async function readCache(file: string): Promise<HighlightedCode | null> {
  try {
    const value = JSON.parse(await readFile(file, "utf8"), reviveCodeSelector) as HighlightedCode;
    return value?.kind === "highlighted-code" && Array.isArray(value.lines) &&
      value.lines.every((line) => Array.isArray(line?.tokens)) ? value : null;
  } catch {
    return null;
  }
}

/** Best effort: a read-only or full filesystem only costs the next build a cache hit. */
async function writeCache(file: string, value: HighlightedCode): Promise<void> {
  const partial = `${file}.${randomUUID()}.partial`;
  try {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(partial, serializeHighlightedCode(value));
    await rename(partial, file);
  } catch {
    await rm(partial, { force: true }).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Pre-tokenization
// ---------------------------------------------------------------------------

export interface PretokenizeCodeOptions {
  theme?: string;
  lang?: string;
  twoslash?: boolean;
  /** Directory that holds `<sha256>.json` entries. Omit to skip caching. */
  cacheDir?: string;
  /** Use this text instead of reading `filePath` (a host's source snapshot). */
  source?: string;
}

export async function pretokenizeCodeFile(filePath: string, opts: PretokenizeCodeOptions = {}): Promise<HighlightedCode> {
  const file = resolve(filePath);
  const source = opts.source ?? await readFile(file, "utf8");
  const options = codeProjectionOptions(file, opts);
  const { rawLang, lang, theme } = options;

  const extension = opts.twoslash ? TWOSLASH_EXTENSIONS[lang] : undefined;
  const twoslash = extension ? findTwoslash(file) : null;
  const shiki = findPackage("shiki", file);

  const key = createHash("sha256")
    .update(JSON.stringify([ABI_VERSION, source, rawLang, theme, opts.twoslash === true, shiki?.identity ?? false, twoslash?.identity ?? false]))
    .digest("hex");
  // TypeScript can read external declaration files and packages that are not in the snippet hash.
  const cacheFile = opts.cacheDir && !twoslash ? join(opts.cacheDir, `${key}.json`) : undefined;
  if (cacheFile) {
    const cached = await readCache(cacheFile);
    if (cached) return cached;
  }

  const code = normalizeCodeSource(source);
  const checked = twoslash && extension ? await runTwoslash(twoslash, code, extension, file) : undefined;
  const base = projectCode(checked?.code ?? code, options);
  const moved = checked?.annotations.length ? survivingLines(checked.code, base.code) : undefined;
  const annotations = checked?.annotations.flatMap((annotation) => {
    const line = moved!.get(annotation.line);
    return line === undefined ? [] : [{ ...annotation, line }];
  });

  let lines: LexLine[] | null = null;
  let shikiFailed = false;
  if (shiki) {
    try {
      lines = await shikiLines(shiki, base.code, rawLang, lang, theme, base.tokens);
    } catch {
      shikiFailed = true;
    }
  }
  const highlighted: HighlightedCode = {
    ...base.highlighted,
    lines: lines ?? base.highlighted.lines,
    ...(annotations?.length ? { annotations: [...base.highlighted.annotations ?? [], ...annotations] } : {}),
  };
  // A highlighter failure may be temporary, so its fallback is never cached.
  if (cacheFile && !shikiFailed) await writeCache(cacheFile, highlighted);
  return highlighted;
}
