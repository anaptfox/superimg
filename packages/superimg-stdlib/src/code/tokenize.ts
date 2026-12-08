//! Synchronous, dependency-free, language-aware lexers.
//!
//! Each lexer is a small state machine that walks the whole source, so block
//! comments, multi-line strings, and nested interpolation keep their state
//! across lines. Output is split into lines only after lexing. For every
//! language the token texts of a line concatenate back to that source line.
//! These lexers color code for display; they do not validate it, and they stay
//! usable on partial input (typing animations).

import { resolveTheme, tokenColor } from "./themes.js";
import type { HighlightedCode, LangName, LexLine, LexToken, ThemeInput, TokenKind } from "./types.js";

// ---------------------------------------------------------------------------
// Language names
// ---------------------------------------------------------------------------

const LANGS: readonly LangName[] = [
  "typescript", "ts", "tsx", "javascript", "js", "jsx", "python", "py", "rust", "rs", "go", "swift",
  "json", "html", "css", "bash", "sh", "shell", "zsh", "sql", "diff", "markdown", "md", "yaml", "yml",
  "text", "plain",
];

const LANG_ALIASES: Readonly<Record<string, LangName>> = {
  typescript: "typescript", ts: "typescript", mts: "typescript", cts: "typescript", tsx: "tsx",
  javascript: "javascript", js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "jsx",
  python: "python", py: "python", python3: "python",
  rust: "rust", rs: "rust",
  go: "go", golang: "go",
  swift: "swift",
  json: "json", jsonc: "json", json5: "json",
  html: "html", htm: "html", xml: "html",
  css: "css",
  bash: "bash", sh: "bash", shell: "bash", zsh: "bash", shellscript: "bash",
  sql: "sql",
  diff: "diff", patch: "diff",
  markdown: "markdown", md: "markdown",
  yaml: "yaml", yml: "yaml",
  text: "text", plain: "text", plaintext: "text", txt: "text",
};

export function getLangs(): LangName[] {
  return [...LANGS];
}

/** Canonical language for a name or alias (case-insensitive). Unknown or omitted names are `"text"`. */
export function normalizeLang(lang?: string): LangName {
  const key = lang?.trim().toLowerCase() ?? "";
  return Object.hasOwn(LANG_ALIASES, key) ? LANG_ALIASES[key]! : "text";
}

// ---------------------------------------------------------------------------
// Scanner
// ---------------------------------------------------------------------------

interface Style {
  readonly bold?: boolean;
  readonly italic?: boolean;
  readonly underline?: boolean;
}

interface RawToken {
  text: string;
  readonly kind: TokenKind;
  readonly style: Style | undefined;
}

class Scanner {
  pos = 0;

  constructor(readonly src: string, readonly out: RawToken[] = []) {}

  get done(): boolean {
    return this.pos >= this.src.length;
  }

  peek(offset = 0): string {
    return this.src.charAt(this.pos + offset);
  }

  at(text: string): boolean {
    return this.src.startsWith(text, this.pos);
  }

  /** Match a sticky regex at `index` without consuming. */
  match(pattern: RegExp, index = this.pos): string | undefined {
    pattern.lastIndex = index;
    return pattern.exec(this.src)?.[0];
  }

  emit(text: string, kind: TokenKind, style?: Style): void {
    if (text === "") return;
    const last = this.out[this.out.length - 1];
    if (kind === "plain" && !style && last && last.kind === "plain" && !last.style) last.text += text;
    else this.out.push({ text, kind, style });
  }

  /** Consume `length` characters as one token. */
  take(length: number, kind: TokenKind, style?: Style): string {
    const text = this.src.slice(this.pos, this.pos + length);
    this.pos += text.length;
    this.emit(text, kind, style);
    return text;
  }

  /** Consume through `end` (exclusive source index). */
  takeTo(end: number, kind: TokenKind, style?: Style): string {
    return this.take(end - this.pos, kind, style);
  }

  eat(pattern: RegExp, kind: TokenKind, style?: Style): string | undefined {
    const found = this.match(pattern);
    if (!found) return undefined;
    return this.take(found.length, kind, style);
  }

  /** Consume one code point. */
  one(kind: TokenKind = "plain"): string {
    return this.take(this.src.codePointAt(this.pos)! > 0xffff ? 2 : 1, kind);
  }

  /** Index of the first non-whitespace character at or after `index`. */
  skipSpace(index: number): number {
    SPACE.lastIndex = index;
    SPACE.exec(this.src);
    return SPACE.lastIndex || index;
  }
}

const SPACE = /\s*/y;
const WHITESPACE = /\s+/y;
const LINE_REST = /[^\n]*/y;
const IDENT = /[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*/uy;
const PLAIN_IDENT = /[\p{ID_Start}_][\p{ID_Continue}]*/uy;
const DOUBLE_QUOTED = /"(?:\\[\s\S]|[^"\\\n])*"?/y;
const SINGLE_QUOTED = /'(?:\\[\s\S]|[^'\\\n])*'?/y;
const NUMBER = /(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*(?:\.(?![.\p{ID_Start}_])[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?)n?/uy;

function words(list: string): ReadonlySet<string> {
  return new Set(list.split(" "));
}

/** Consume a block comment, optionally nested (Rust, Swift). Unterminated comments run to the end. */
function blockComment(s: Scanner, nested = false): void {
  let index = s.pos + 2;
  let depth = 1;
  while (index < s.src.length && depth > 0) {
    if (s.src.startsWith("*/", index)) {
      depth--;
      index += 2;
    } else if (nested && s.src.startsWith("/*", index)) {
      depth++;
      index += 2;
    } else {
      index++;
    }
  }
  s.takeTo(index, "comment");
}

function cStyleComment(s: Scanner, nested = false): boolean {
  if (s.at("//")) {
    s.eat(LINE_REST, "comment");
    return true;
  }
  if (s.at("/*")) {
    blockComment(s, nested);
    return true;
  }
  return false;
}

function delimited(s: Scanner, open: string, close: string, kind: TokenKind): void {
  const found = s.src.indexOf(close, s.pos + open.length);
  s.takeTo(found === -1 ? s.src.length : found + close.length, kind);
}

// ---------------------------------------------------------------------------
// JavaScript / TypeScript / JSX
// ---------------------------------------------------------------------------

const JS_CONTROL = words("if else for while do switch case default break continue return throw try catch finally yield await");
const JS_KEYWORDS = words(
  "const let var function class extends implements interface enum export import new delete typeof instanceof in this super with debugger void static public private protected",
);
/** Words that are keywords only in certain positions and ordinary names elsewhere. */
const JS_CONTEXTUAL = words(
  "abstract accessor as asserts async declare from get infer is keyof module namespace of out override readonly satisfies set type unique using",
);
const JS_BINARY_CONTEXTUAL = words("as satisfies is keyof");
const JS_PRIMITIVES = words("string number boolean any unknown never object symbol bigint void");
const JS_TYPE_LEADERS = words(": | & < as extends => is keyof = , satisfies readonly ?");
/** Leaders that also precede ordinary values, where a following "=" means assignment. */
const JS_AMBIGUOUS_LEADERS = words(", = ? => <");
const JS_DECLARATORS = words("const let var function");
const JS_TYPE_DECLARATORS = words("class interface type enum extends implements new");
const JS_CONSTANTS = words("true false null undefined");

const JS_PRIVATE = /#[\p{ID_Start}$_][\p{ID_Continue}$]*/uy;
const JS_DECORATOR = /@[\p{ID_Start}$_][\p{ID_Continue}$.]*/uy;
const JS_REGEX = /\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+\/[a-z]*/y;
const JS_OPERATOR = />>>=|===|!==|>>>|<<=|>>=|\*\*=|&&=|\|\|=|\?\?=|=>|==|!=|<=|>=|&&|\|\||\?\?|\+\+|--|\+=|-=|\*=|\/=|%=|&=|\|=|\^=|<<|>>|\*\*|[+\-*/%=<>!&|^~?]/y;
const JS_PUNCTUATION = /\?\.(?!\d)|[{}()[\];,.:]/y;
const JS_CONTEXTUAL_NEXT = /[\p{ID_Start}$_"'{*[#]/uy;
const JS_GENERIC_CALL = /<(?:(?!&&|\|\|)(?:[^<>()\n;]|<[^<>()\n;]*>))*>\s*\(/y;
const JS_ARROW_ASSIGNMENT = /=(?![=>])\s*(?:async\s+)?(?:function\b|(?:<[^<>\n]*>\s*)?\([^()\n]*\)\s*(?::[^=\n;]+)?=>|[A-Za-z_$][\w$]*\s*=>)/y;
const JSX_OPEN = /<(?:>|[A-Za-z_$][\w$.:-]*(?=[\s/>{]|$))/y;
const JSX_LOOKS_GENERIC = /<(?:[A-Z]\d?\s*(?:,|>\s*\()|[A-Za-z_$][\w$]*\s*(?:,|\sextends\s|=\s*[A-Za-z{[]))/y;
const JSX_NAME = /[A-Za-z_$][\w$.:-]*/y;
const JSX_TEXT = /[^<{&]+/y;
const ENTITY = /&(?:#\d+|#[xX][\da-fA-F]+|[A-Za-z]\w*);/y;

interface Previous {
  readonly text: string;
  /** True after an expression value: a following "/" divides and "<" compares. */
  readonly value: boolean;
}

function lexJs(s: Scanner, jsx: boolean, stopAtBrace = false): void {
  let previous: Previous | undefined;
  let newline = false;
  const brackets: string[] = [];
  const significant = (text: string, value: boolean): void => {
    previous = { text, value };
    newline = false;
  };

  while (!s.done) {
    const space = s.eat(WHITESPACE, "plain");
    if (space !== undefined) {
      if (space.includes("\n")) newline = true;
      continue;
    }
    if (s.pos === 0 && s.at("#!")) {
      s.eat(LINE_REST, "comment");
      continue;
    }
    if (cStyleComment(s)) continue;

    const ch = s.peek();
    if (ch === '"' || ch === "'") {
      s.eat(ch === '"' ? DOUBLE_QUOTED : SINGLE_QUOTED, "string");
      significant(ch, true);
      continue;
    }
    if (ch === "`") {
      jsTemplate(s, jsx);
      significant(ch, true);
      continue;
    }
    if (jsx && ch === "<" && !previous?.value && s.match(JSX_OPEN) && !s.match(JSX_LOOKS_GENERIC)) {
      jsxElement(s);
      significant(">", true);
      continue;
    }
    if (ch === "/" && !previous?.value && !(previous?.text === "}" && !newline) && s.eat(JS_REGEX, "regex")) {
      significant("/", true);
      continue;
    }
    if (s.eat(NUMBER, "number")) {
      significant("0", true);
      continue;
    }
    if (ch === "@" && s.eat(JS_DECORATOR, "decorator")) {
      significant("@", false);
      continue;
    }
    if (ch === "#") {
      const name = s.match(JS_PRIVATE);
      if (name) {
        const calls = s.src.charAt(s.skipSpace(s.pos + name.length)) === "(";
        s.take(name.length, calls ? "function" : "property");
        significant(name, true);
        continue;
      }
    }

    const word = s.match(IDENT);
    if (word) {
      const [kind, value] = classifyJsWord(s, word, previous, newline, brackets);
      s.take(word.length, kind);
      significant(word, value);
      continue;
    }

    if (s.at("...")) {
      s.take(3, "operator");
      significant("...", false);
      continue;
    }

    const punctuation = s.match(JS_PUNCTUATION);
    if (punctuation) {
      if (punctuation === "}" && stopAtBrace && brackets.length === 0) return;
      if (punctuation === "{" || punctuation === "(" || punctuation === "[") brackets.push(punctuation);
      else if (punctuation === "}" || punctuation === ")" || punctuation === "]") brackets.pop();
      s.take(punctuation.length, "punctuation");
      significant(punctuation, punctuation === ")" || punctuation === "]");
      continue;
    }

    const operator = s.eat(JS_OPERATOR, "operator");
    if (operator) {
      // Postfix `x!`, `x++`, and `x--` leave a value behind.
      const postfix = (operator === "!" || operator === "++" || operator === "--") && previous?.value === true;
      significant(operator, postfix);
      continue;
    }
    s.one();
  }
}

function classifyJsWord(
  s: Scanner,
  word: string,
  previous: Previous | undefined,
  newline: boolean,
  brackets: readonly string[],
): [TokenKind, boolean] {
  const end = s.pos + word.length;
  const nextIndex = s.skipSpace(end);
  const next = s.src.charAt(nextIndex);
  const before = previous?.text ?? "";
  const calls =
    next === "(" ||
    s.src.startsWith("?.(", nextIndex) ||
    (s.src.charAt(end) === "<" && s.match(JS_GENERIC_CALL, end) !== undefined);

  if (before === "." || before === "?.") return [calls ? "function" : "property", true];

  const isKey = next === ":" || (next === "?" && s.src.charAt(nextIndex + 1) === ":");
  if (isKey && brackets[brackets.length - 1] === "{") {
    const startsMember =
      before === "{" || before === "," || before === ";" || before === "}" || before === "readonly" ||
      (newline && previous?.value === true);
    // `default:` after a statement is a switch label, not an object key.
    if (startsMember && (word !== "default" || before === ",")) return ["property", true];
  }

  if (JS_CONSTANTS.has(word)) return ["boolean", true];
  if (word === "NaN" || word === "Infinity") return ["number", true];

  if (JS_PRIMITIVES.has(word)) {
    const assigned = JS_AMBIGUOUS_LEADERS.has(before) && next === "=" && s.src.charAt(nextIndex + 1) !== ">";
    if (JS_TYPE_LEADERS.has(before) && !assigned && next !== "(" && next !== "." && !isKey) return ["type", true];
    if (word !== "void") return [calls ? "function" : "variable", true];
  }

  if (JS_CONTROL.has(word)) return ["control", false];
  if (JS_KEYWORDS.has(word)) return ["keyword", word === "this" || word === "super"];

  if (JS_CONTEXTUAL.has(word) && !JS_DECLARATORS.has(before)) {
    const followedByWord = s.match(JS_CONTEXTUAL_NEXT, nextIndex) !== undefined;
    const infix = followedByWord && /^(?:in|of|instanceof)\b/.test(s.src.slice(nextIndex, nextIndex + 11));
    const parenthesized = next === "(" && (word === "async" || (JS_BINARY_CONTEXTUAL.has(word) && previous?.value === true));
    if ((followedByWord && !infix) || parenthesized) return ["keyword", false];
  }

  const pascal = /^_*\p{Lu}/u.test(word) && !/^[\p{Lu}\d]*_[\p{Lu}\d_]*$/u.test(word);
  if (JS_TYPE_DECLARATORS.has(before) && !(before === "type" && !pascal)) return ["type", true];
  if (before === "function" || calls) return ["function", true];
  if (next === "=" && s.match(JS_ARROW_ASSIGNMENT, nextIndex)) return ["function", true];
  return [pascal ? "type" : "variable", true];
}

/** Consume `{ ... }` as embedded JavaScript. */
function jsBlock(s: Scanner, jsx: boolean, open = "{"): void {
  s.take(open.length, "punctuation");
  lexJs(s, jsx, true);
  if (s.peek() === "}") s.take(1, "punctuation");
}

function jsTemplate(s: Scanner, jsx: boolean): void {
  let index = s.pos + 1;
  while (index < s.src.length) {
    const ch = s.src.charAt(index);
    if (ch === "\\") {
      index += 2;
    } else if (ch === "`") {
      s.takeTo(index + 1, "template");
      return;
    } else if (ch === "$" && s.src.charAt(index + 1) === "{") {
      s.takeTo(index, "template");
      jsBlock(s, jsx, "${");
      index = s.pos;
    } else {
      index++;
    }
  }
  s.takeTo(s.src.length, "template");
}

function jsxElement(s: Scanner): void {
  s.take(1, "punctuation");
  s.eat(JSX_NAME, "tag");
  // Attributes. Anything unexpected returns to JavaScript so a bad guess stays local.
  for (;;) {
    if (s.done) return;
    if (s.eat(WHITESPACE, "plain") !== undefined || cStyleComment(s)) continue;
    if (s.at("/>")) {
      s.take(2, "punctuation");
      return;
    }
    if (s.peek() === ">") {
      s.take(1, "punctuation");
      break;
    }
    if (s.peek() === "{") jsBlock(s, true);
    else if (s.peek() === "=") s.take(1, "operator");
    else if (s.peek() === '"' || s.peek() === "'") delimited(s, s.peek(), s.peek(), "string");
    else if (!s.eat(JSX_NAME, "attr")) return;
  }
  // Children.
  while (!s.done) {
    if (s.at("</")) {
      s.take(2, "punctuation");
      s.eat(WHITESPACE, "plain");
      s.eat(JSX_NAME, "tag");
      s.eat(WHITESPACE, "plain");
      if (s.peek() === ">") s.take(1, "punctuation");
      return;
    }
    if (s.peek() === "{") jsBlock(s, true);
    else if (s.peek() === "<" && s.match(/<[A-Za-z>]/y)) jsxElement(s);
    else if (!s.eat(JSX_TEXT, "plain") && !s.eat(ENTITY, "number")) s.one();
  }
}

// ---------------------------------------------------------------------------
// Rust
// ---------------------------------------------------------------------------

const RUST_CONTROL = words("if else match loop while for break continue return await yield");
const RUST_KEYWORDS = words(
  "as async const crate dyn enum extern fn impl in let mod move mut pub ref self Self static struct super trait type unsafe use where",
);
const RUST_PRIMITIVES = words("i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 bool char str");
const RUST_RAW_STRING = /[bc]?r(#*)"/y;
const RUST_STRING = /[bc]?"(?:\\[\s\S]|[^"\\])*"?/y;
const RUST_CHAR = /b?'(?:\\(?:u\{[\da-fA-F_]+\}|x[\da-fA-F]{2}|.)|[^'\\\n])'/uy;
const RUST_LIFETIME = /'[\p{ID_Start}_][\p{ID_Continue}]*/uy;
const RUST_NUMBER = /(?:0x[\da-fA-F_]+|0b[01_]+|0o[0-7_]+|\d[\d_]*(?:\.(?![.\p{ID_Start}_])[\d_]*)?(?:[eE][+-]?\d+)?)(?:[iuf](?:8|16|32|64|128|size))?/uy;
const RUST_MACRO = /[\p{ID_Start}_][\p{ID_Continue}]*!(?!=)/uy;
const RUST_OPERATOR = /::|->|=>|\.\.=|\.\.\.|\.\.|==|!=|<=|>=|&&|\|\||<<=|>>=|\+=|-=|\*=|\/=|%=|\^=|&=|\|=|[+\-*/%=<>!&|^~?@$]/y;
const RUST_PUNCTUATION = /[{}()[\];,.:#]/y;

function pascalOrVariable(word: string): TokenKind {
  if (/^[\p{Lu}\d]*_[\p{Lu}\d_]*$/u.test(word)) return "variable";
  return /^_*\p{Lu}/u.test(word) ? "type" : "variable";
}

function lexRust(s: Scanner): void {
  let previous = "";
  /** Bracket depth of each open `#[...]` attribute, so its closing "]" matches. */
  const attributes: number[] = [];
  let depth = 0;
  while (!s.done) {
    if (s.eat(WHITESPACE, "plain") !== undefined || cStyleComment(s, true)) continue;

    if (s.at("#[") || s.at("#![")) {
      s.take(s.at("#![") ? 3 : 2, "decorator");
      s.eat(/\s*/y, "plain");
      s.eat(/[\p{ID_Start}_][\p{ID_Continue}]*(?:::[\p{ID_Start}_][\p{ID_Continue}]*)*/uy, "decorator");
      attributes.push(++depth);
      previous = "[";
      continue;
    }
    const raw = s.match(RUST_RAW_STRING);
    if (raw) {
      delimited(s, raw, '"' + raw.slice(raw.indexOf("r") + 1, -1), "string");
      previous = '"';
      continue;
    }
    if (s.eat(RUST_STRING, "string") || s.eat(RUST_CHAR, "string")) {
      previous = '"';
      continue;
    }
    if (s.eat(RUST_LIFETIME, "type")) {
      previous = "'";
      continue;
    }
    if (s.eat(RUST_NUMBER, "number")) {
      previous = "0";
      continue;
    }
    if (s.eat(/r#[\p{ID_Start}_][\p{ID_Continue}]*/uy, "variable")) {
      previous = "r#";
      continue;
    }
    const macro = s.eat(RUST_MACRO, "function");
    if (macro) {
      previous = macro;
      continue;
    }
    const word = s.match(PLAIN_IDENT);
    if (word) {
      const nextIndex = s.skipSpace(s.pos + word.length);
      const calls = s.src.charAt(nextIndex) === "(" || s.src.startsWith("::<", s.pos + word.length);
      let kind: TokenKind;
      if (word === "true" || word === "false") kind = "boolean";
      else if (RUST_CONTROL.has(word)) kind = "control";
      else if (RUST_KEYWORDS.has(word) || (word === "union" && s.match(/union\s+[A-Za-z_]/y))) kind = "keyword";
      else if (RUST_PRIMITIVES.has(word)) kind = "type";
      else if (previous === "fn") kind = "function";
      else if (previous === ".") kind = calls ? "function" : "property";
      else if (previous === "struct" || previous === "enum" || previous === "trait" || previous === "type") kind = "type";
      else if (/^\p{Lu}/u.test(word)) kind = pascalOrVariable(word);
      else if (calls) kind = "function";
      else if (s.src.charAt(nextIndex) === ":" && s.src.charAt(nextIndex + 1) !== ":" && (previous === "{" || previous === "," || previous === "pub")) kind = "property";
      else kind = "variable";
      s.take(word.length, kind);
      previous = word;
      continue;
    }
    const operator = s.eat(RUST_OPERATOR, "operator");
    if (operator) {
      previous = operator;
      continue;
    }
    const punctuation = s.match(RUST_PUNCTUATION);
    if (punctuation) {
      let kind: TokenKind = "punctuation";
      if (punctuation === "[") depth++;
      else if (punctuation === "]") {
        if (attributes[attributes.length - 1] === depth) {
          attributes.pop();
          kind = "decorator";
        }
        depth--;
      }
      s.take(1, kind);
      previous = punctuation;
      continue;
    }
    s.one();
  }
}

// ---------------------------------------------------------------------------
// Python
// ---------------------------------------------------------------------------

const PY_CONTROL = words("if elif else for while break continue return try except finally raise yield await pass with");
const PY_KEYWORDS = words("and as assert async class def del from global import in is lambda nonlocal not or");
const PY_BUILTIN_TYPES = words("int str float bool bytes bytearray list dict set frozenset tuple object complex");
const PY_STRING_START = /(?:[rR][bBfF]?|[bB][rR]?|[fF][rR]?|[uU])?(?:"""|'''|"|')/y;
const PY_NUMBER = /(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d+)?)[jJ]?/y;
const PY_DECORATOR = /@[\p{ID_Start}_][\p{ID_Continue}.]*/uy;
const PY_SOFT_KEYWORD = /(?:match|case)[ \t]+(?![=.,)\]:])[^\n]*:[ \t]*(?:#[^\n]*)?(?=\n|$)/y;
const PY_OPERATOR = /\*\*=|\/\/=|>>=|<<=|->|:=|\*\*|\/\/|==|!=|<=|>=|<<|>>|\+=|-=|\*=|\/=|%=|&=|\|=|\^=|@=|[+\-*/%=<>&|^~@!]/y;
const PY_PUNCTUATION = /[{}()[\];,.:]/y;

function atLineStart(src: string, index: number): boolean {
  let cursor = index - 1;
  while (cursor >= 0 && (src[cursor] === " " || src[cursor] === "\t")) cursor--;
  return cursor < 0 || src[cursor] === "\n";
}

/** `interpolation` is set inside an f-string `{...}`; lexing stops before its closing "}", ":" or "!". */
function lexPython(s: Scanner, interpolation?: { readonly multiline: boolean }): void {
  let previous = "";
  let depth = 0;
  while (!s.done) {
    if (interpolation) {
      const ch = s.peek();
      if (depth === 0 && (ch === "}" || ch === ":" || (ch === "!" && s.peek(1) !== "="))) return;
      if (ch === "\n" && !interpolation.multiline) return;
    }
    if (s.eat(interpolation && !interpolation.multiline ? /[^\S\n]+/y : WHITESPACE, "plain") !== undefined) continue;
    if (s.peek() === "#") {
      s.eat(LINE_REST, "comment");
      continue;
    }
    const start = s.match(PY_STRING_START);
    if (start) {
      pythonString(s, start);
      previous = '"';
      continue;
    }
    if (s.eat(PY_NUMBER, "number")) {
      previous = "0";
      continue;
    }
    if (s.peek() === "@" && atLineStart(s.src, s.pos) && s.eat(PY_DECORATOR, "decorator")) {
      previous = "@";
      continue;
    }
    const word = s.match(PLAIN_IDENT);
    if (word) {
      const calls = s.src.charAt(s.skipSpace(s.pos + word.length)) === "(";
      let kind: TokenKind;
      if (previous === ".") kind = calls ? "function" : "property";
      else if (word === "True" || word === "False" || word === "None") kind = "boolean";
      else if (PY_CONTROL.has(word)) kind = "control";
      else if ((word === "match" || word === "case") && atLineStart(s.src, s.pos) && s.match(PY_SOFT_KEYWORD)) kind = "control";
      else if (PY_KEYWORDS.has(word)) kind = "keyword";
      else if (previous === "def") kind = "function";
      else if (previous === "class") kind = "type";
      else if (PY_BUILTIN_TYPES.has(word)) kind = calls ? "function" : "type";
      else if (/^\p{Lu}/u.test(word)) kind = pascalOrVariable(word);
      else kind = calls ? "function" : "variable";
      s.take(word.length, kind);
      previous = word;
      continue;
    }
    const punctuation = s.peek() === ":" && s.peek(1) === "=" ? undefined : s.match(PY_PUNCTUATION);
    if (punctuation) {
      if ("([{".includes(punctuation)) depth++;
      else if (")]}".includes(punctuation)) depth--;
      s.take(1, "punctuation");
      previous = punctuation;
      continue;
    }
    const operator = s.eat(PY_OPERATOR, "operator");
    if (operator) {
      previous = operator;
      continue;
    }
    s.one();
  }
}

function pythonString(s: Scanner, start: string): void {
  const quote = start.endsWith('"""') ? '"""' : start.endsWith("'''") ? "'''" : start.slice(-1);
  const multiline = quote.length === 3;
  const formatted = /f/i.test(start);
  const kind: TokenKind = formatted ? "template" : "string";
  let index = s.pos + start.length;
  while (index < s.src.length) {
    const ch = s.src.charAt(index);
    if (ch === "\\") index += 2;
    else if (s.src.startsWith(quote, index)) {
      s.takeTo(index + quote.length, kind);
      return;
    } else if (ch === "\n" && !multiline) break;
    else if (formatted && (s.src.startsWith("{{", index) || s.src.startsWith("}}", index))) index += 2;
    else if (formatted && ch === "{") {
      s.takeTo(index, kind);
      pythonInterpolation(s, multiline);
      index = s.pos;
    } else index++;
  }
  s.takeTo(Math.min(index, s.src.length), kind);
}

function pythonInterpolation(s: Scanner, multiline: boolean): void {
  s.take(1, "punctuation");
  lexPython(s, { multiline });
  s.eat(/![rsa]/y, "operator");
  if (s.peek() === ":") {
    s.take(1, "punctuation");
    // The format spec is literal text that may nest one more `{...}`.
    while (!s.done && s.peek() !== "}") {
      if (s.peek() === "{") pythonInterpolation(s, multiline);
      else if (!s.eat(/[^{}\n"']+/y, "template")) break;
    }
  }
  if (s.peek() === "}") s.take(1, "punctuation");
}

// ---------------------------------------------------------------------------
// Go
// ---------------------------------------------------------------------------

const GO_CONTROL = words("if else for switch case default break continue return goto fallthrough select defer go");
const GO_KEYWORDS = words("chan const func import interface map package range struct type var");
const GO_TYPES = words(
  "any bool byte comparable complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string uint uint8 uint16 uint32 uint64 uintptr",
);
const GO_OPERATOR = /<<=|>>=|&\^=|:=|\.\.\.|<-|&\^|==|!=|<=|>=|&&|\|\||\+\+|--|\+=|-=|\*=|\/=|%=|&=|\|=|\^=|<<|>>|[+\-*/%=<>!&|^~]/y;
const GO_PUNCTUATION = /[{}()[\];,.:]/y;

function lexGo(s: Scanner): void {
  let previous = "";
  let newline = false;
  const braces: boolean[] = [];
  while (!s.done) {
    const space = s.eat(WHITESPACE, "plain");
    if (space !== undefined) {
      if (space.includes("\n")) newline = true;
      continue;
    }
    if (cStyleComment(s)) continue;
    let consumed: string | undefined;
    if (s.peek() === "`") {
      delimited(s, "`", "`", "string");
      consumed = "`";
    } else {
      consumed = s.eat(DOUBLE_QUOTED, "string") ?? s.eat(SINGLE_QUOTED, "string") ?? s.eat(NUMBER, "number");
    }
    if (consumed === undefined) {
      const word = s.match(PLAIN_IDENT);
      if (word) {
        const end = s.pos + word.length;
        const nextIndex = s.skipSpace(end);
        const next = s.src.charAt(nextIndex);
        const inStruct = braces[braces.length - 1] === true;
        const startsLine = newline || previous === "{" || previous === ";";
        let kind: TokenKind;
        if (word === "true" || word === "false" || word === "nil") kind = "boolean";
        else if (GO_CONTROL.has(word)) kind = "control";
        else if (GO_KEYWORDS.has(word)) kind = "keyword";
        else if (previous === "func") kind = "function";
        else if (previous === "type") kind = "type";
        else if (previous === ".") kind = next === "(" ? "function" : "property";
        else if (previous === "package") kind = "variable";
        else if (inStruct && startsLine && s.match(/(?:[ \t]+[\p{L}_*[]|,)/uy, end)) kind = "property";
        else if (next === ":" && s.src.charAt(nextIndex + 1) !== "=" && braces.length > 0 && (startsLine || previous === ",")) kind = "property";
        else if (GO_TYPES.has(word)) kind = next === "(" ? "function" : "type";
        else if (next === "(") kind = "function";
        else kind = pascalOrVariable(word);
        s.take(word.length, kind);
        consumed = word;
      } else {
        consumed = s.eat(GO_OPERATOR, "operator");
        if (consumed === undefined) {
          consumed = s.eat(GO_PUNCTUATION, "punctuation");
          if (consumed === "{") braces.push(previous === "struct");
          else if (consumed === "}") braces.pop();
        }
      }
    }
    if (consumed === undefined) {
      s.one();
      continue;
    }
    previous = consumed;
    newline = false;
  }
}

// ---------------------------------------------------------------------------
// Swift
// ---------------------------------------------------------------------------

const SWIFT_CONTROL = words("if else guard switch case default for while repeat break continue return throw try catch do defer fallthrough await");
const SWIFT_KEYWORDS = words(
  "actor as associatedtype async class convenience deinit enum extension fileprivate final func import in indirect init inout internal is let macro mutating nonmutating operator override precedencegroup private protocol public required rethrows self Self static struct subscript super throws typealias var where",
);
const SWIFT_CONTEXTUAL = words("any borrowing consuming didSet get isolated lazy nonisolated open set some unowned weak willSet");
const SWIFT_STRING_START = /(#*)("""|")/y;
const SWIFT_DIRECTIVE = /#(?:available|unavailable|if|elseif|else|endif|selector|keyPath|colorLiteral|imageLiteral|fileLiteral|sourceLocation|warning|error|file|fileID|filePath|line|column|function)\b/y;
const SWIFT_OPERATOR = /===|!==|\.\.\.|\.\.<|->|==|!=|<=|>=|&&|\|\||\?\?|\+=|-=|\*=|\/=|%=|<<|>>|[+\-*/%=<>!&|^~?]/y;
const SWIFT_PUNCTUATION = /[{}()[\];,.:\\]/y;

/** `interpolation` is set inside `\(...)`; lexing stops before its closing ")". */
function lexSwift(s: Scanner, interpolation = false): void {
  let previous = "";
  let depth = 0;
  while (!s.done) {
    if (interpolation && depth === 0 && s.peek() === ")") return;
    if (s.eat(WHITESPACE, "plain") !== undefined || cStyleComment(s, true)) continue;
    const start = s.match(SWIFT_STRING_START);
    if (start) {
      swiftString(s, start);
      previous = '"';
      continue;
    }
    let consumed =
      s.eat(NUMBER, "number") ??
      s.eat(/@[\p{ID_Start}_][\p{ID_Continue}]*/uy, "decorator") ??
      s.eat(SWIFT_DIRECTIVE, "keyword") ??
      s.eat(/#[\p{ID_Start}_][\p{ID_Continue}]*/uy, "function") ??
      s.eat(/\$(?:\d+|[\p{ID_Start}_][\p{ID_Continue}]*)/uy, "variable") ??
      s.eat(/`[^`\n]+`/y, "variable");
    if (consumed === undefined) {
      const word = s.match(PLAIN_IDENT);
      if (word) {
        const nextIndex = s.skipSpace(s.pos + word.length);
        const next = s.src.charAt(nextIndex);
        let kind: TokenKind;
        if (previous === ".") kind = next === "(" ? "function" : "property";
        else if (word === "true" || word === "false" || word === "nil") kind = "boolean";
        else if (next === ":" && (previous === "(" || previous === ",")) kind = "variable";
        else if (SWIFT_CONTROL.has(word)) kind = "control";
        else if (SWIFT_KEYWORDS.has(word)) kind = "keyword";
        else if (SWIFT_CONTEXTUAL.has(word) && /[\p{L}_{]/u.test(next)) kind = "keyword";
        else if (previous === "func") kind = "function";
        else if (/^\p{Lu}/u.test(word)) kind = pascalOrVariable(word);
        else kind = next === "(" ? "function" : "variable";
        s.take(word.length, kind);
        consumed = word;
      }
    }
    consumed ??= s.eat(SWIFT_OPERATOR, "operator");
    if (consumed === undefined) {
      consumed = s.eat(SWIFT_PUNCTUATION, "punctuation");
      if (consumed === "(") depth++;
      else if (consumed === ")") depth--;
    }
    if (consumed === undefined) s.one();
    else previous = consumed;
  }
}

function swiftString(s: Scanner, start: string): void {
  const hashes = start.slice(0, start.indexOf('"'));
  const quote = start.slice(hashes.length);
  const close = quote + hashes;
  const escape = "\\" + hashes;
  let index = s.pos + start.length;
  while (index < s.src.length) {
    if (s.src.startsWith(close, index)) {
      s.takeTo(index + close.length, "string");
      return;
    }
    if (s.src.startsWith(escape + "(", index)) {
      s.takeTo(index, "string");
      s.take(escape.length + 1, "punctuation");
      lexSwift(s, true);
      if (s.peek() === ")") s.take(1, "punctuation");
      index = s.pos;
    } else if (s.src.startsWith(escape, index)) index += escape.length + 1;
    else if (s.src.charAt(index) === "\n" && quote.length === 1) break;
    else index++;
  }
  s.takeTo(Math.min(index, s.src.length), "string");
}

// ---------------------------------------------------------------------------
// CSS
// ---------------------------------------------------------------------------

type CssMode = "selector" | "property" | "value" | "prelude";

const CSS_IDENT = /-{0,2}(?:[A-Za-z_\u0080-\uffff]|\\.)(?:[\w\u0080-\uffff-]|\\.)*|--[\w-]+/y;
const CSS_HEX = /#[\da-fA-F]{3,8}(?![\w-])/y;
const CSS_NUMBER = /[+-]?(?:\d*\.)?\d+(?:[eE][+-]?\d+)?(?:%|[A-Za-z]+)?/y;

/** A statement is a selector when "{" arrives before ";" or "}". */
function cssStartsRule(src: string, from: number, depth: number): boolean {
  let parens = 0;
  for (let index = from; index < src.length; index++) {
    const ch = src[index];
    if (ch === '"' || ch === "'") {
      for (index++; index < src.length && src[index] !== ch && src[index] !== "\n"; index++) if (src[index] === "\\") index++;
    } else if (ch === "/" && src[index + 1] === "*") {
      const end = src.indexOf("*/", index + 2);
      index = end === -1 ? src.length : end + 1;
    } else if (ch === "(") parens++;
    else if (ch === ")") parens--;
    else if (parens <= 0) {
      if (ch === "{") return true;
      if (ch === ";" || ch === "}") return false;
    }
  }
  // Unfinished input: top level reads as a selector, inside a block as a declaration.
  return depth === 0;
}

function lexCss(s: Scanner): void {
  let mode: CssMode | undefined;
  let depth = 0;
  let attributeSelector = false;
  while (!s.done) {
    if (s.eat(WHITESPACE, "plain") !== undefined) continue;
    if (s.at("/*")) {
      blockComment(s);
      continue;
    }
    const ch = s.peek();
    if (ch === "{" || ch === "}" || ch === ";") {
      if (ch === "{") depth++;
      else if (ch === "}") depth = Math.max(0, depth - 1);
      s.take(1, "punctuation");
      mode = undefined;
      attributeSelector = false;
      continue;
    }
    if (mode === undefined) {
      if (ch === "@" && s.eat(/@-?[A-Za-z][\w-]*/y, "keyword")) {
        mode = "prelude";
        continue;
      }
      mode = cssStartsRule(s.src, s.pos, depth) ? "selector" : "property";
    }
    if (s.eat(DOUBLE_QUOTED, "string") || s.eat(SINGLE_QUOTED, "string")) continue;

    if (mode === "selector") {
      if (attributeSelector) {
        if (ch === "]") {
          attributeSelector = false;
          s.take(1, "punctuation");
        } else if (!s.eat(/[~|^$*]?=/y, "operator")) {
          const afterOperator = s.out[s.out.length - 1]?.kind === "operator";
          if (!s.eat(CSS_IDENT, afterOperator ? "string" : "attr")) s.one();
        }
        continue;
      }
      if (ch === "[") {
        attributeSelector = true;
        s.take(1, "punctuation");
      } else if (!(
        s.eat(/[.#](?:[\w\u0080-\uffff-]|\\.)+/y, "attr") ||
        s.eat(/::?-?[A-Za-z][\w-]*/y, "decorator") ||
        s.eat(CSS_NUMBER, "number") ||
        s.eat(CSS_IDENT, "tag") ||
        s.eat(/[&*>+~|]/y, "operator") ||
        s.eat(/[(),:%]/y, "punctuation")
      )) s.one();
      continue;
    }

    if (mode === "property") {
      const name = s.match(CSS_IDENT);
      if (name) s.take(name.length, name.startsWith("--") ? "variable" : "property");
      else if (ch === ":") {
        s.take(1, "punctuation");
        mode = "value";
      } else if (!s.eat(/[*$]/y, "operator")) s.one();
      continue;
    }

    // Declaration values and at-rule preludes.
    if (s.eat(CSS_HEX, "number") || s.eat(CSS_NUMBER, "number") || s.eat(/!\s*[A-Za-z]+/y, "keyword")) continue;
    const name = s.match(CSS_IDENT);
    if (name) {
      const next = s.src.charAt(s.pos + name.length);
      if (next === "(") {
        s.take(name.length, "function");
        if (name.toLowerCase() === "url") {
          s.take(1, "punctuation");
          s.eat(/[^"')\s]+/y, "string");
        }
      } else if (name.startsWith("--")) s.take(name.length, "variable");
      else if (mode === "prelude" && /^(?:and|or|not|only)$/.test(name)) s.take(name.length, "keyword");
      else if (mode === "prelude" && next === ":") s.take(name.length, "property");
      else s.take(name.length, "variable");
      continue;
    }
    if (!(s.eat(/\$[\w-]+/y, "variable") || s.eat(/[(),:[\]]/y, "punctuation") || s.eat(/[+\-*/<>=&]/y, "operator"))) s.one();
  }
}

// ---------------------------------------------------------------------------
// HTML
// ---------------------------------------------------------------------------

const HTML_TAG_OPEN = /<\/?[A-Za-z][\w:.-]*/y;

/** Attributes up to and including ">". Returns true when the tag stays open (not "/>"). */
function htmlAttributes(s: Scanner): boolean {
  let expectValue = false;
  while (!s.done) {
    if (s.eat(WHITESPACE, "plain") !== undefined) continue;
    if (s.at("/>") || s.at("?>")) {
      s.take(2, "punctuation");
      return false;
    }
    const ch = s.peek();
    if (ch === ">") {
      s.take(1, "punctuation");
      return true;
    }
    if (ch === "<") return false;
    if (ch === "=") {
      s.take(1, "operator");
      expectValue = true;
      continue;
    }
    if (ch === '"' || ch === "'") delimited(s, ch, ch, "string");
    else if (expectValue) {
      if (!s.eat(/[^\s"'=<>`]+/y, "string")) s.one();
    } else if (!s.eat(/[^\s"'<>/=]+/y, "attr")) s.one();
    expectValue = false;
  }
  return false;
}

function lexHtml(s: Scanner): void {
  while (!s.done) {
    if (s.at("<!--")) {
      delimited(s, "<!--", "-->", "comment");
      continue;
    }
    if (s.at("<!") || s.at("<?")) {
      s.take(2, "punctuation");
      s.eat(/[A-Za-z][\w-]*/y, "keyword");
      htmlAttributes(s);
      continue;
    }
    const open = s.match(HTML_TAG_OPEN);
    if (open) {
      const closing = open.startsWith("</");
      s.take(closing ? 2 : 1, "punctuation");
      const name = s.take(open.length - (closing ? 2 : 1), "tag").toLowerCase();
      const stillOpen = htmlAttributes(s);
      if (stillOpen && !closing && (name === "script" || name === "style")) {
        const end = new RegExp(`</${name}`, "ig");
        end.lastIndex = s.pos;
        const stop = end.exec(s.src)?.index ?? s.src.length;
        const embedded = new Scanner(s.src.slice(s.pos, stop), s.out);
        if (name === "script") lexJs(embedded, false);
        else lexCss(embedded);
        s.pos = stop;
      }
      continue;
    }
    if (!s.eat(ENTITY, "number") && !s.eat(/[^<&]+/y, "plain")) s.one();
  }
}

// ---------------------------------------------------------------------------
// JSON (including JSONC comments)
// ---------------------------------------------------------------------------

const JSON_TRIVIA = /(?:\s|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*/y;

function lexJson(s: Scanner): void {
  const isKey = (end: number): boolean => {
    const trivia = s.match(JSON_TRIVIA, end) ?? "";
    return s.src.charAt(end + trivia.length) === ":";
  };
  while (!s.done) {
    if (s.eat(WHITESPACE, "plain") !== undefined || cStyleComment(s)) continue;
    const quoted = s.match(DOUBLE_QUOTED) ?? s.match(SINGLE_QUOTED);
    if (quoted) {
      s.take(quoted.length, isKey(s.pos + quoted.length) ? "property" : "string");
      continue;
    }
    if (s.eat(/[+-]?(?:0[xX][\da-fA-F]+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)/y, "number")) continue;
    const word = s.match(IDENT);
    if (word) {
      if (isKey(s.pos + word.length)) s.take(word.length, "property");
      else if (word === "true" || word === "false" || word === "null") s.take(word.length, "boolean");
      else if (word === "NaN" || word === "Infinity") s.take(word.length, "number");
      else s.take(word.length, "plain");
      continue;
    }
    if (!s.eat(/[{}[\],:]/y, "punctuation")) s.one();
  }
}

// ---------------------------------------------------------------------------
// Shell
// ---------------------------------------------------------------------------

/** Control words, mapped to whether a command name follows. */
const SHELL_CONTROL: ReadonlyMap<string, boolean> = new Map([
  ["if", true], ["then", true], ["else", true], ["elif", true], ["while", true], ["until", true], ["do", true],
  ["fi", false], ["done", false], ["esac", false], ["for", false], ["case", false], ["select", false],
  ["return", false], ["exit", false], ["break", false], ["continue", false],
]);
const SHELL_DECLARATIONS = words("export local readonly declare typeset unset alias");
const SHELL_VARIABLE = /\$(?:\{[^}\n]*\}?|[A-Za-z_]\w*|[\d@#?$!*-])/y;
const SHELL_HEREDOC = /<<(?!<)(-?)([ \t]*)(?:'([^'\n]+)'|"([^"\n]+)"|\\?([A-Za-z_]\w*))/y;
const SHELL_REDIRECT = /\d*(?:<<<|>>|>&\d*-?|<&\d*-?|>\||<>|>|<)|&>>?/y;
const SHELL_CONTROL_OPERATOR = /\|\||&&|;;&|;;|;&|\|&|[|&;]/y;
const SHELL_ASSIGNMENT = /[A-Za-z_]\w*(?:\[[^\]\n]*\])?\+?=/y;
const SHELL_FLAG = /--?[A-Za-z\d?][\w-]*|--(?=\s|$)/y;
const SHELL_WORD = /(?:\\[^\n]|[^\s'"`$|&;<>()\\])+/y;

interface Heredoc {
  readonly delimiter: string;
  readonly stripTabs: boolean;
}

function shellHeredocBody(s: Scanner, heredoc: Heredoc): void {
  while (!s.done) {
    const line = s.match(LINE_REST) ?? "";
    const candidate = heredoc.stripTabs ? line.replace(/^\t+/, "") : line;
    if (candidate === heredoc.delimiter) {
      s.take(line.length - candidate.length, "plain");
      s.take(candidate.length, "punctuation");
    } else {
      s.take(line.length, "string");
    }
    if (s.peek() === "\n") s.take(1, "plain");
    if (candidate === heredoc.delimiter) return;
  }
}

function shellDoubleQuoted(s: Scanner): void {
  let index = s.pos + 1;
  while (index < s.src.length) {
    const ch = s.src.charAt(index);
    if (ch === "\\") index += 2;
    else if (ch === '"') {
      s.takeTo(index + 1, "string");
      return;
    } else if (ch === "$" && s.src.charAt(index + 1) === "(") {
      s.takeTo(index, "string");
      s.take(2, "punctuation");
      lexShell(s, ")");
      if (s.peek() === ")") s.take(1, "punctuation");
      index = s.pos;
    } else if (ch === "$" && s.match(SHELL_VARIABLE, index)) {
      s.takeTo(index, "string");
      s.eat(SHELL_VARIABLE, "variable");
      index = s.pos;
    } else index++;
  }
  s.takeTo(s.src.length, "string");
}

/** `closer` is set inside `$(...)` or backticks; lexing stops before it. */
function lexShell(s: Scanner, closer?: ")" | "`"): void {
  let command = true;
  let declaring = false;
  let assigning = false;
  let loopHeader = false;
  let parens = 0;
  const heredocs: Heredoc[] = [];
  while (!s.done) {
    if (closer !== undefined && s.peek() === closer && parens === 0) return;
    if (s.at("\\\n")) {
      s.take(1, "punctuation");
      s.take(1, "plain");
      continue;
    }
    if (s.peek() === "\n") {
      s.take(1, "plain");
      for (const heredoc of heredocs.splice(0)) shellHeredocBody(s, heredoc);
      command = true;
      declaring = assigning = loopHeader = false;
      continue;
    }
    if (s.eat(/[^\S\n]+/y, "plain") !== undefined) {
      // `NAME=value cmd`: the word after an assignment is still a command.
      if (assigning && !declaring) command = true;
      assigning = false;
      continue;
    }
    const before = s.pos === 0 ? "" : s.src.charAt(s.pos - 1);
    const boundary = before === "" || /[\s;|&()`]/.test(before);
    const ch = s.peek();

    if (ch === "#" && boundary) {
      s.eat(LINE_REST, "comment");
      continue;
    }
    if (command && ch === "$" && atLineStart(s.src, s.pos) && /\s/.test(s.peek(1))) {
      s.take(1, "punctuation");
      continue;
    }
    if (ch === "'" || s.at("$'")) {
      s.eat(ch === "'" ? /'[^']*'?/y : /\$'(?:\\[\s\S]|[^'\\])*'?/y, "string");
      command = false;
      continue;
    }
    if (ch === '"') {
      shellDoubleQuoted(s);
      command = false;
      continue;
    }
    if (ch === "`" || s.at("$(")) {
      const end = ch === "`" ? "`" : ")";
      s.take(ch === "`" ? 1 : 2, "punctuation");
      lexShell(s, end);
      if (s.peek() === end) s.take(1, "punctuation");
      command = false;
      continue;
    }
    if (s.eat(SHELL_VARIABLE, "variable")) {
      command = false;
      continue;
    }
    SHELL_HEREDOC.lastIndex = s.pos;
    const heredoc = SHELL_HEREDOC.exec(s.src);
    if (heredoc) {
      const [whole, dash = "", gap = ""] = heredoc;
      s.take(2 + dash.length, "operator");
      s.take(gap.length, "plain");
      s.take(whole.length - 2 - dash.length - gap.length, "punctuation");
      heredocs.push({ delimiter: heredoc[3] ?? heredoc[4] ?? heredoc[5]!, stripTabs: dash === "-" });
      continue;
    }
    if (s.eat(SHELL_REDIRECT, "operator")) {
      // The redirect target is a file name, never a command.
      s.eat(/[^\S\n]+/y, "plain");
      s.eat(SHELL_WORD, "plain");
      continue;
    }
    if (s.eat(SHELL_CONTROL_OPERATOR, "operator")) {
      command = true;
      declaring = assigning = false;
      continue;
    }
    if (ch === "(" || ch === ")") {
      parens += ch === "(" ? 1 : -1;
      s.take(1, "punctuation");
      command = true;
      continue;
    }
    if ((command || declaring) && boundary) {
      const assignment = s.match(SHELL_ASSIGNMENT);
      if (assignment) {
        const operator = assignment.endsWith("+=") ? 2 : 1;
        s.take(assignment.length - operator, "variable");
        s.take(operator, "operator");
        assigning = true;
        command = false;
        continue;
      }
    }
    if (ch === "-" && boundary && s.eat(SHELL_FLAG, "attr")) {
      if (s.peek() === "=") s.take(1, "operator");
      command = false;
      continue;
    }
    const word = s.match(SHELL_WORD);
    if (!word) {
      s.one();
      continue;
    }
    if (word === "{" || word === "}" || word === "[" || word === "]" || word === "[[" || word === "]]" || word === "!") {
      s.take(word.length, "punctuation");
      command = word === "{" || word === "}" || word === "!";
    } else if (loopHeader && word === "in") {
      s.take(word.length, "control");
      loopHeader = false;
    } else if (command && boundary && !assigning) {
      const followsCommand = SHELL_CONTROL.get(word);
      if (followsCommand !== undefined) {
        s.take(word.length, "control");
        command = followsCommand;
        if (word === "for" || word === "case" || word === "select") loopHeader = true;
      } else if (word === "function") {
        s.take(word.length, "keyword");
        command = true;
      } else if (SHELL_DECLARATIONS.has(word)) {
        s.take(word.length, "keyword");
        declaring = true;
        command = false;
      } else {
        s.take(word.length, "function");
        command = false;
      }
    } else {
      s.take(word.length, /^\d+(?:\.\d+)?$/.test(word) ? "number" : "plain");
    }
  }
}

// ---------------------------------------------------------------------------
// SQL
// ---------------------------------------------------------------------------

const SQL_CONTROL = words("case when then else end if elsif loop while return begin");
const SQL_KEYWORDS = words(
  "add all alter analyze and any as asc auto_increment between by cascade check column commit conflict constraint create cross current_date current_time current_timestamp database declare default delete desc distinct do drop except exists explain filter following foreign from full function grant group having ilike in index inner insert intersect into is join key language lateral left like limit materialized natural not nothing offset on or order outer over partition preceding primary procedure recursive references replace restrict returning returns revoke right rollback row rows schema select set table temp temporary to transaction trigger truncate union unique update using values view where window with",
);
const SQL_TYPES = words(
  "bigint bigserial binary bit blob bool boolean bytea char character clob date datetime decimal double enum float int integer interval json jsonb money numeric nvarchar precision real serial smallint text time timestamp timestamptz tinyint uuid varbinary varchar",
);
const SQL_OPERATOR = /::|<>|!=|<=|>=|\|\||->>|->|:=|[+\-*/%=<>!&|^~]/y;

function lexSql(s: Scanner): void {
  let previous = "";
  while (!s.done) {
    if (s.eat(WHITESPACE, "plain") !== undefined) continue;
    if (s.at("--")) {
      s.eat(LINE_REST, "comment");
      continue;
    }
    if (s.at("/*")) {
      blockComment(s);
      continue;
    }
    let consumed =
      s.eat(/'(?:''|\\[\s\S]|[^'\\])*'?/y, "string") ??
      s.eat(/"(?:""|[^"\n])*"?|`[^`\n]*`?/y, "variable") ??
      s.eat(/\$([A-Za-z_]\w*)?\$[\s\S]*?(?:\$\1\$|$)/y, "string") ??
      s.eat(/\$\d+|(?<!:):[A-Za-z_]\w*|@@?[A-Za-z_]\w*|\?/y, "variable") ??
      s.eat(/(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y, "number");
    if (consumed === undefined) {
      const word = s.match(PLAIN_IDENT);
      if (word) {
        const lower = word.toLowerCase();
        const calls = s.src.charAt(s.skipSpace(s.pos + word.length)) === "(";
        let kind: TokenKind;
        if (previous === ".") kind = "property";
        else if (lower === "true" || lower === "false" || lower === "null") kind = "boolean";
        else if (SQL_CONTROL.has(lower)) kind = "control";
        else if (SQL_KEYWORDS.has(lower)) kind = "keyword";
        else if (SQL_TYPES.has(lower)) kind = "type";
        else kind = calls && !/^(?:into|table|references)$/.test(previous) ? "function" : "variable";
        s.take(word.length, kind);
        consumed = lower;
      }
    }
    consumed ??= s.eat(SQL_OPERATOR, "operator") ?? s.eat(/[()[\]{},;.:]/y, "punctuation");
    if (consumed === undefined) s.one();
    else previous = consumed;
  }
}

// ---------------------------------------------------------------------------
// Diff
// ---------------------------------------------------------------------------

const DIFF_HUNK = /^@@+ -\d+(?:,(\d+))? (?:-\d+(?:,\d+)? )?\+\d+(?:,(\d+))? @@/;
const DIFF_META = /^(?:diff |index |new file |deleted file |old mode |new mode |similarity |dissimilarity |rename |copy |Binary files |\\ )/;

function lexDiff(s: Scanner): void {
  const lines = s.src.split("\n");
  // Line counts from the current hunk header, so "--- x" inside a hunk stays a removal.
  let oldRemaining = 0;
  let newRemaining = 0;
  lines.forEach((line, index) => {
    let kind: TokenKind = "plain";
    const hunk = DIFF_HUNK.exec(line);
    const inHunk = oldRemaining > 0 || newRemaining > 0;
    const isFileHeader =
      !inHunk &&
      ((line.startsWith("--- ") && lines[index + 1]?.startsWith("+++ ") === true) ||
        (line.startsWith("+++ ") && lines[index - 1]?.startsWith("--- ") === true));
    if (line.startsWith("@@")) {
      kind = "diff-hunk";
      oldRemaining = hunk ? Number(hunk[1] ?? 1) : 0;
      newRemaining = hunk ? Number(hunk[2] ?? 1) : 0;
    } else if (isFileHeader || DIFF_META.test(line)) {
      kind = "comment";
    } else if (line.startsWith("+")) {
      kind = "diff-add";
      newRemaining--;
    } else if (line.startsWith("-")) {
      kind = "diff-del";
      oldRemaining--;
    } else if (inHunk) {
      oldRemaining--;
      newRemaining--;
    }
    if (index > 0) s.emit("\n", "plain");
    s.emit(line, kind);
  });
  s.pos = s.src.length;
}

// ---------------------------------------------------------------------------
// Markdown
// ---------------------------------------------------------------------------

const MD_FENCE = /^([ \t]*)(`{3,}|~{3,})[ \t]*([^\s`]*)([^\n]*)$/;

function markdownInline(s: Scanner, end: number, base: TokenKind, style?: Style): void {
  while (s.pos < end) {
    if (s.at("<!--")) {
      // May run past this line; the block loop resumes wherever the comment ends.
      delimited(s, "<!--", "-->", "comment");
      continue;
    }
    if (s.peek() === "\\" && s.pos + 1 < end) {
      s.take(2, base, style);
      continue;
    }
    const code = s.match(/(`+)(?:(?!\1)[^\n])+\1/y);
    if (code) {
      s.take(code.length, "string");
      continue;
    }
    const wordBefore = /[\p{L}\p{N}]/u.test(s.src.charAt(s.pos - 1));
    const strong = s.match(/\*\*(?=\S)[^\n]*?\S\*\*/y) ?? (wordBefore ? undefined : s.match(/__(?=\S)[^\n]*?\S__(?![\p{L}\p{N}])/uy));
    if (strong) {
      s.take(strong.length, "type", { ...style, bold: true });
      continue;
    }
    const emphasis = s.match(/\*(?=[^\s*])(?:[^*\n]*[^\s*])?\*/y) ?? (wordBefore ? undefined : s.match(/_(?=[^\s_])(?:[^_\n]*[^\s_])?_(?![\p{L}\p{N}])/uy));
    if (emphasis) {
      s.take(emphasis.length, "variable", { ...style, italic: true });
      continue;
    }
    const link = /(!?\[)((?:(?!\]\()[^\n])*)(\]\()([^)\n]*)(\))/y;
    link.lastIndex = s.pos;
    const found = link.exec(s.src);
    if (found) {
      s.take(found[1]!.length, "punctuation");
      s.take(found[2]!.length, "function");
      s.take(found[3]!.length, "punctuation");
      s.take(found[4]!.length, "string", { underline: true });
      s.take(found[5]!.length, "punctuation");
      continue;
    }
    if (s.eat(/<(?:https?:\/\/|mailto:)[^>\s]*>/y, "string", { underline: true })) continue;
    const run = s.match(/(?:[\p{L}\p{N}]+|[^\p{L}\p{N}\n`*_!<[\\]+)/uy);
    if (run) s.take(Math.min(run.length, end - s.pos), base, style);
    else s.take(s.src.codePointAt(s.pos)! > 0xffff ? 2 : 1, base, style);
  }
}

function lexMarkdown(s: Scanner): void {
  const lineEnd = (): number => {
    const found = s.src.indexOf("\n", s.pos);
    return found === -1 ? s.src.length : found;
  };
  while (!s.done) {
    if (s.peek() === "\n") {
      s.take(1, "plain");
      continue;
    }
    const lineStart = s.pos === 0 || s.src.charAt(s.pos - 1) === "\n";
    let end = lineEnd();
    if (lineStart) {
      const line = s.src.slice(s.pos, end);
      const fence = MD_FENCE.exec(line);
      if (fence) {
        const [, indent = "", marker = "", info = "", rest = ""] = fence;
        s.take(indent.length, "plain");
        s.take(marker.length, "punctuation");
        s.takeTo(end - info.length - rest.length, "plain");
        s.take(info.length, "attr");
        s.takeTo(end, "plain");
        markdownFenceBody(s, marker, normalizeLang(info));
        continue;
      }
      const heading = s.match(/ {0,3}#{1,6}(?=\s|$)/y);
      if (heading) {
        s.take(heading.length, "punctuation");
        markdownInline(s, end, "keyword", { bold: true });
        continue;
      }
      if (/^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,}|=+[ \t]*)$/.test(line)) {
        s.takeTo(end, "punctuation");
        continue;
      }
      s.eat(/[ \t]+/y, "plain");
      while (s.eat(/>/y, "punctuation")) s.eat(/[ \t]+/y, "plain");
      if (s.eat(/(?:[-*+]|\d+[.)])(?=[ \t])/y, "operator")) {
        s.eat(/[ \t]+/y, "plain");
        s.eat(/\[[ xX]\](?=[ \t])/y, "punctuation");
      }
      end = lineEnd();
    }
    markdownInline(s, end, "plain");
  }
}

function markdownFenceBody(s: Scanner, marker: string, lang: LangName): void {
  if (s.peek() !== "\n") return;
  s.take(1, "plain");
  const closing = new RegExp(`^[ \\t]*${marker[0]}{${marker.length},}[ \\t]*$`, "gm");
  closing.lastIndex = s.pos;
  const found = closing.exec(s.src);
  const stop = found?.index ?? s.src.length;
  const body = s.src.slice(s.pos, stop);
  // An unlabeled or unknown fence reads as literal code.
  if (lang === "text") s.takeTo(stop, "string");
  else {
    LEXERS[lang](new Scanner(body, s.out));
    s.pos = stop;
  }
  if (found) {
    s.eat(/[ \t]+/y, "plain");
    s.eat(/[`~]+/y, "punctuation");
    s.eat(/[ \t]+/y, "plain");
  }
}

// ---------------------------------------------------------------------------
// YAML
// ---------------------------------------------------------------------------

const YAML_BLOCK_KEY = /(?:"(?:\\.|[^"\\\n])*"|'(?:''|[^'\n])*'|(?![\s#"'{}[\]&*!|>%@`])(?:(?![ \t]#)[^\n])*?)(?=[ \t]*:(?:[ \t]|\n|$))/y;
const YAML_FLOW_KEY = /(?:"(?:\\.|[^"\\\n])*"|'(?:''|[^'\n])*'|[^\s#"'{}[\],&*!|>][^\n{}[\],:]*?)(?=[ \t]*:)/y;
const YAML_BLOCK_SCALAR = /[|>][+-]?\d*[+-]?(?=[ \t]*(?:#[^\n]*)?(?:\n|$))/y;
const YAML_PLAIN_BLOCK = /[^\n]+?(?=[ \t]+#|[ \t]*(?:\n|$))/y;
const YAML_PLAIN_FLOW = /[^,[\]{}\n]+?(?=[ \t]*(?:[,[\]{}\n]|$)|[ \t]+#)/y;
const YAML_BOOLEAN = /^(?:true|false|yes|no|on|off|null|~)$/i;
const YAML_NUMBER = /^(?:[+-]?(?:\d[\d_]*(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|0x[\da-fA-F]+|0o[0-7]+|[+-]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN))$/;

function lexYaml(s: Scanner): void {
  let flow = 0;
  let keyAllowed = true;
  let lineStart = 0;
  let lineIndent = 0;
  let keyColumn: number | undefined;
  /** Set while inside a `|` or `>` block scalar: lines indented past this column are its text. */
  let blockParent: number | undefined;
  let blockPending: number | undefined;

  const startLine = (): void => {
    lineStart = s.pos;
    lineIndent = (s.match(/[ \t]*/y) ?? "").length;
    keyColumn = undefined;
    if (flow === 0) keyAllowed = true;
    if (blockParent === undefined) return;
    const blank = s.match(/[ \t]*(?=\n|$)/y) !== undefined;
    if (blank || lineIndent > blockParent) {
      s.eat(/[ \t]+/y, "plain");
      s.eat(LINE_REST, "string");
    } else {
      blockParent = undefined;
    }
  };

  startLine();
  while (!s.done) {
    if (s.peek() === "\n") {
      s.take(1, "plain");
      if (blockPending !== undefined) {
        blockParent = blockPending;
        blockPending = undefined;
      }
      startLine();
      continue;
    }
    if (s.eat(/[ \t]+/y, "plain") !== undefined) continue;
    const ch = s.peek();
    const before = s.pos === lineStart ? "" : s.src.charAt(s.pos - 1);
    if (ch === "#" && (before === "" || /\s/.test(before))) {
      s.eat(LINE_REST, "comment");
      continue;
    }
    if (s.pos === lineStart && (s.eat(/(?:---|\.\.\.)(?=\s|$)/y, "punctuation") || s.eat(/%[^\n]*/y, "keyword"))) continue;
    if (flow === 0 && keyAllowed && s.eat(/[-?](?=\s|$)/y, "punctuation")) continue;
    if (keyAllowed) {
      const key = s.match(flow > 0 ? YAML_FLOW_KEY : YAML_BLOCK_KEY);
      if (key) {
        keyColumn = s.pos - lineStart;
        s.take(key.length, "property");
        s.eat(/[ \t]+/y, "plain");
        if (s.peek() === ":") s.take(1, "punctuation");
        keyAllowed = false;
        continue;
      }
    }
    if (ch === "{" || ch === "[") {
      flow++;
      keyAllowed = ch === "{";
      s.take(1, "punctuation");
      continue;
    }
    if (flow > 0 && (ch === "}" || ch === "]" || ch === ",")) {
      if (ch !== ",") flow--;
      keyAllowed = ch === ",";
      s.take(1, "punctuation");
      continue;
    }
    if (s.eat(/[&*][^\s,[\]{}]+/y, "variable") || s.eat(/![^\s,[\]{}]*/y, "type")) continue;
    if (s.eat(YAML_BLOCK_SCALAR, "operator")) {
      blockPending = keyColumn ?? lineIndent;
      continue;
    }
    keyAllowed = false;
    if (s.eat(/"(?:\\[\s\S]|[^"\\])*"?/y, "string") || s.eat(/'(?:''|[^'])*'?/y, "string")) continue;
    if (ch === ":" && s.eat(/:/y, "punctuation")) continue;
    const scalar = s.match(flow > 0 ? YAML_PLAIN_FLOW : YAML_PLAIN_BLOCK);
    if (!scalar) s.one();
    else s.take(scalar.length, YAML_BOOLEAN.test(scalar) ? "boolean" : YAML_NUMBER.test(scalar) ? "number" : "string");
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

type Lexer = (s: Scanner) => void;

function lexText(s: Scanner): void {
  s.takeTo(s.src.length, "plain");
}

const typescript: Lexer = (s) => lexJs(s, false);
const javascript: Lexer = (s) => lexJs(s, true);
const shell: Lexer = (s) => lexShell(s);

const LEXERS: Readonly<Record<LangName, Lexer>> = {
  typescript, ts: typescript, tsx: javascript,
  javascript, js: javascript, jsx: javascript,
  python: (s) => lexPython(s), py: (s) => lexPython(s),
  rust: lexRust, rs: lexRust,
  go: lexGo,
  swift: (s) => lexSwift(s),
  json: lexJson,
  html: lexHtml,
  css: lexCss,
  bash: shell, sh: shell, shell, zsh: shell,
  sql: lexSql,
  diff: lexDiff,
  markdown: lexMarkdown, md: lexMarkdown,
  yaml: lexYaml, yml: lexYaml,
  text: lexText, plain: lexText,
};

function lexToken(text: string, kind: TokenKind, color: string | undefined, style: Style | undefined): LexToken {
  return { text, kind, ...(color === undefined ? {} : { color }), ...style };
}

/**
 * Tokenize source into lines. CRLF and CR become LF.
 *
 * Tokens carry `color` only when `theme` is given. Without one, color each
 * token at paint time with `token.color ?? tokenColor(theme, token.kind)`, so a
 * later theme choice still applies.
 */
export function tokenizeCode(code: string, lang?: LangName, theme?: ThemeInput): LexLine[] {
  const scanner = new Scanner(code.replace(/\r\n?/g, "\n"));
  LEXERS[normalizeLang(lang)](scanner);
  const palette = theme === undefined ? undefined : resolveTheme(theme);

  let tokens: LexToken[] = [];
  const lines: LexLine[] = [{ tokens }];
  for (const raw of scanner.out) {
    const color = palette && tokenColor(palette, raw.kind);
    raw.text.split("\n").forEach((text, index) => {
      if (index > 0) {
        tokens = [];
        lines.push({ tokens });
      }
      if (text !== "") tokens.push(lexToken(text, raw.kind, color, raw.style));
    });
  }
  return lines;
}

/**
 * Normalize pre-tokenized input. Explicit token colors win. Missing colors come
 * from `input.theme`, then `fallbackTheme`; with neither they stay unset.
 */
export function fromHighlightedCode(input: HighlightedCode, fallbackTheme?: ThemeInput): LexLine[] {
  const themeInput = input.theme ?? fallbackTheme;
  const palette = themeInput === undefined ? undefined : resolveTheme(themeInput);
  const lines: LexLine[] = [];
  for (const source of input.lines) {
    let tokens: LexToken[] = [];
    lines.push({ tokens });
    for (const token of source.tokens) {
      const color = token.color ?? (palette && tokenColor(palette, token.kind));
      token.text.split(/\r\n?|\n/).forEach((text, index) => {
        if (index > 0) {
          tokens = [];
          lines.push({ tokens });
        }
        if (text !== "") tokens.push({ ...token, text, ...(color === undefined ? {} : { color }) });
      });
    }
  }
  return lines;
}
