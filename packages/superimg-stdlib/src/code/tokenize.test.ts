import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getThemes, resolveTheme, THEMES, tokenColor } from "./themes.js";
import { fromHighlightedCode, getLangs, normalizeLang, tokenizeCode } from "./tokenize.js";
import type { CodeTheme, LangName, LexLine, ThemeName, TokenKind } from "./types.js";

/** Non-whitespace tokens as [text, kind]. */
function lex(code: string, lang: LangName): [string, TokenKind][] {
  return tokenizeCode(code, lang).flatMap((line) =>
    line.tokens.filter((token) => token.text.trim() !== "").map((token): [string, TokenKind] => [token.text, token.kind]),
  );
}

/** Every kind assigned to tokens with exactly this text. */
function kinds(code: string, lang: LangName, text: string): TokenKind[] {
  return lex(code, lang).filter(([value]) => value === text).map(([, kind]) => kind);
}

function kind(code: string, lang: LangName, text: string): TokenKind | undefined {
  return kinds(code, lang, text)[0];
}

function joined(lines: readonly LexLine[]): string {
  return lines.map((line) => line.tokens.map((token) => token.text).join("")).join("\n");
}

describe("themes", () => {
  const names: ThemeName[] = [
    "tokyo-night", "catppuccin-mocha", "catppuccin-latte", "rose-pine", "gruvbox-dark", "vitesse-dark",
    "vitesse-light", "one-dark-pro", "night-owl", "kanagawa", "midnight", "dark-plus", "github-dark",
    "github-light", "dracula", "nord",
  ];
  const slots = [
    "background", "foreground", "surface", "border", "gutter", "gutterActive", "selection", "lineHighlight",
    "cursor", "accent", "diffAddBg", "diffAddBorder", "diffDelBg", "diffDelBorder", "error", "warning", "info",
  ] as const;
  const tokenSlots = [
    "keyword", "control", "type", "function", "property", "variable", "string", "template", "number", "boolean",
    "comment", "operator", "punctuation", "tag", "attr", "decorator", "regex", "diffAdd", "diffDel", "diffHunk",
  ] as const;

  it("registers all 16 themes", () => {
    expect(getThemes()).toEqual(names);
    expect(Object.keys(THEMES)).toHaveLength(16);
  });

  it.each(names)("%s fills every slot with an opaque hex color and 16 ANSI colors", (name) => {
    const theme = THEMES[name];
    expect(theme.name).toBe(name);
    const colors = [
      ...slots.map((slot) => theme[slot]),
      ...tokenSlots.map((slot) => theme.tokens[slot]),
      ...theme.ansi!,
    ];
    expect(theme.ansi).toHaveLength(16);
    for (const color of colors) expect(color).toMatch(/^#[0-9a-f]{6}$/);
  });

  it.each(names)("%s has readable foreground contrast and an appearance that matches its background", (name) => {
    const theme = THEMES[name];
    const luminance = (hex: string): number => {
      const [r, g, b] = [1, 3, 5].map((start) => {
        const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
        return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const [high, low] = [luminance(theme.background), luminance(theme.foreground)].sort((a, b) => b - a);
    expect((high! + 0.05) / (low! + 0.05)).toBeGreaterThanOrEqual(4.5);
    expect(theme.appearance).toBe(luminance(theme.background) > 0.4 ? "light" : "dark");
  });

  it("resolves defaults, names, and custom objects", () => {
    expect(resolveTheme().name).toBe("tokyo-night");
    expect(resolveTheme("nord")).toBe(THEMES.nord);
    const custom: CodeTheme = { ...THEMES.nord, name: "mine" };
    expect(resolveTheme(custom)).toBe(custom);
    expect(() => resolveTheme("nope" as ThemeName)).toThrow(/Unknown code theme "nope"/);
    expect(() => resolveTheme("toString" as ThemeName)).toThrow(/Unknown code theme/);
  });

  it("falls back for omitted optional slots", () => {
    const minimal: CodeTheme = {
      ...THEMES.nord,
      tokens: {
        keyword: "#000001", type: "#000002", function: "#000003", property: "#000004", string: "#000005",
        number: "#000006", comment: "#000007", operator: "#000008", punctuation: "#000009", tag: "#00000a",
        attr: "#00000b", decorator: "#00000c",
      },
    };
    expect(tokenColor(minimal, "control")).toBe("#000001");
    expect(tokenColor(minimal, "template")).toBe("#000005");
    expect(tokenColor(minimal, "regex")).toBe("#000005");
    expect(tokenColor(minimal, "boolean")).toBe("#000006");
    expect(tokenColor(minimal, "variable")).toBe(minimal.foreground);
    expect(tokenColor(minimal, "plain")).toBe(minimal.foreground);
    expect(tokenColor(minimal, "diff-add")).toBe(minimal.diffAddBorder);
    expect(tokenColor(minimal, "diff-del")).toBe(minimal.diffDelBorder);
    expect(tokenColor(minimal, "diff-hunk")).toBe(minimal.info);
    expect(tokenColor(minimal, "decorator")).toBe("#00000c");
  });
});

describe("language names", () => {
  it("normalizes aliases and falls back to text", () => {
    expect(normalizeLang("TS")).toBe("typescript");
    expect(normalizeLang(" rs ")).toBe("rust");
    expect(normalizeLang("zsh")).toBe("bash");
    expect(normalizeLang("yml")).toBe("yaml");
    expect(normalizeLang("md")).toBe("markdown");
    expect(normalizeLang("plain")).toBe("text");
    expect(normalizeLang("cobol")).toBe("text");
    expect(normalizeLang("constructor")).toBe("text");
    expect(normalizeLang()).toBe("text");
  });

  it("lists every LangName", () => {
    expect(getLangs()).toHaveLength(27);
    expect(new Set(getLangs()).size).toBe(27);
  });
});

describe("shared tokenizer behavior", () => {
  const sample = [
    "#!/usr/bin/env x",
    'const a = "b\\" c"; // note # !x',
    "/* open",
    " * still */ fn main<'a>() {}",
    '"""doc',
    "# inside",
    '""" f"{x!r:>{w}} {{}}"',
    "`t ${a + `n ${b}`} z",
    "end`",
    "\t<div a='1' {...p}>hi &amp; {x}</div>",
    "cat <<EOF",
    "$HOME 🚀 e\u0301",
    "EOF",
    'echo "a $(ls -la) ${B}"',
    '"\\(name) done" #"raw \\#(x)"# r#"q"#',
    "key: |",
    "  block # text",
    "```ts",
    "const x = 1",
    "```",
    "- [a](http://b) **c** _d_",
    "<!-- c --><style>.a{color:#fff}</style><script>let y=1</script>",
    "@@ -1,2 +1,2 @@",
    "-a",
    "+b",
    "SELECT * FROM t WHERE a = 'it''s' -- x",
    "",
  ].join("\n");

  it.each(getLangs())("%s reconstructs the source exactly with no empty tokens", (lang) => {
    const lines = tokenizeCode(sample, lang);
    expect(joined(lines)).toBe(sample);
    expect(lines).toHaveLength(sample.split("\n").length);
    expect(lines.flatMap((line) => line.tokens).every((token) => token.text !== "" && !token.text.includes("\n"))).toBe(true);
  });

  it.each(getLangs())("%s survives every truncated prefix (typing animations)", (lang) => {
    for (let length = 0; length <= sample.length; length++) {
      const prefix = sample.slice(0, length);
      expect(joined(tokenizeCode(prefix, lang))).toBe(prefix);
    }
  });

  it.each(getLangs())("%s survives seeded random punctuation soup", (lang) => {
    const alphabet = "abfr019 \n\t\"'`\\{}()[]<>/*#$@!?:;.,|&=+-_~^%\u00e9\u4e2d\ud83d\ude80";
    let seed = 0x2545f491;
    const random = (limit: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed >>> 8) % limit;
    };
    for (let run = 0; run < 150; run++) {
      const source = Array.from({ length: random(80) }, () => alphabet[random(alphabet.length)]).join("");
      expect(joined(tokenizeCode(source, lang))).toBe(source);
    }
  });

  it("normalizes line endings and keeps empty lines", () => {
    expect(joined(tokenizeCode("a\r\n\r\nb\rc\n", "ts"))).toBe("a\n\nb\nc\n");
    expect(tokenizeCode("", "ts")).toEqual([{ tokens: [] }]);
  });

  it("is deterministic and does not leak state between calls", () => {
    tokenizeCode("/* never closed", "ts");
    expect(kind("const a = 1", "ts", "const")).toBe("keyword");
    expect(tokenizeCode(sample, "tsx")).toEqual(tokenizeCode(sample, "tsx"));
  });

  it("colors tokens only when a theme is given", () => {
    expect(tokenizeCode("const a", "ts")[0]!.tokens[0]).toEqual({ text: "const", kind: "keyword" });
    expect(tokenizeCode("const a", "ts", "dracula")[0]!.tokens[0]).toEqual({
      text: "const", kind: "keyword", color: THEMES.dracula.tokens.keyword,
    });
  });

  it("treats omitted and unknown languages as plain text", () => {
    expect(tokenizeCode("const a = 1 // x")[0]!.tokens).toEqual([{ text: "const a = 1 // x", kind: "plain" }]);
    expect(lex("if # x", "cobol" as LangName)).toEqual([["if # x", "plain"]]);
  });

  it("stays linear on large single-line input", () => {
    const started = performance.now();
    for (const lang of getLangs()) tokenizeCode("a.b(c) = { d: 1 }, ".repeat(3000), lang);
    expect(performance.now() - started).toBeLessThan(20000);
  }, 30000);

  it("has no Node, Buffer, process, or randomness dependencies", () => {
    for (const file of ["tokenize.ts", "themes.ts", "annotations.ts", "wcwidth.ts"]) {
      const source = readFileSync(new URL(file, import.meta.url), "utf8");
      expect(source).not.toMatch(/from "node:|\bBuffer\.|\bprocess\.|Math\.random|Intl\.Segmenter\(/);
    }
  });
});

describe("typescript and javascript", () => {
  it("separates keywords, control flow, types, and calls", () => {
    const code = "export const run = (user: User): Promise<Result<string>> => { if (ok) return fetchUser<User>(user) }";
    expect(kind(code, "ts", "export")).toBe("keyword");
    expect(kind(code, "ts", "const")).toBe("keyword");
    expect(kind(code, "ts", "run")).toBe("function");
    expect(kind(code, "ts", "User")).toBe("type");
    expect(kind(code, "ts", "Promise")).toBe("type");
    expect(kind(code, "ts", "Result")).toBe("type");
    expect(kind(code, "ts", "string")).toBe("type");
    expect(kind(code, "ts", "if")).toBe("control");
    expect(kind(code, "ts", "return")).toBe("control");
    expect(kind(code, "ts", "fetchUser")).toBe("function");
  });

  it("keeps annotated primitives as types when a default or initializer follows", () => {
    const code = "const a: string = x; function f(n: number = 1, b: boolean | string = true) {}";
    expect(kinds(code, "ts", "string")).toEqual(["type", "type"]);
    expect(kind(code, "ts", "number")).toBe("type");
    expect(kind(code, "ts", "boolean")).toBe("type");
    expect(kinds("[a, string = 1] = b", "ts", "string")).toEqual(["variable"]);
  });

  it("finds properties after a dot, object keys, and method calls", () => {
    const code = "a.name; a?.map(x); const o = { type: 1, if: 2 }\ninterface P {\n  id?: string\n  of: number\n}";
    expect(kind(code, "ts", "name")).toBe("property");
    expect(kind(code, "ts", "map")).toBe("function");
    expect(kind(code, "ts", "type")).toBe("property");
    expect(kinds(code, "ts", "if")).toEqual(["property"]);
    expect(kind(code, "ts", "id")).toBe("property");
    expect(kind(code, "ts", "of")).toBe("property");
    expect(kind(code, "ts", "P")).toBe("type");
  });

  it("keeps switch labels as control flow", () => {
    const code = "switch (k) {\n  case A:\n    run();\n  default:\n    break\n}";
    expect(kind(code, "ts", "default")).toBe("control");
    expect(kind(code, "ts", "case")).toBe("control");
  });

  it("treats contextual keywords as names when used as names", () => {
    expect(kinds("const type = 1; get(type); x.from", "ts", "type")).toEqual(["variable", "variable"]);
    expect(kind("get(1)", "ts", "get")).toBe("function");
    expect(kind('import type { A } from "a"', "ts", "type")).toBe("keyword");
    expect(kind('import type { A } from "a"', "ts", "from")).toBe("keyword");
    expect(kind("const f = async (x) => x as string", "ts", "async")).toBe("keyword");
    expect(kind("const f = async (x) => x as string", "ts", "as")).toBe("keyword");
    expect(kind("type Id = string", "ts", "type")).toBe("keyword");
  });

  it("never treats # as a comment in private names", () => {
    const code = "class A { #priv = 1; get() { return this.#priv + this.#run() } }";
    expect(lex(code, "ts").some(([, value]) => value === "comment")).toBe(false);
    expect(kinds(code, "ts", "#priv")).toEqual(["property", "property"]);
    expect(kind(code, "ts", "#run")).toBe("function");
    expect(kind(code, "ts", "return")).toBe("control");
  });

  it("recognizes comments, including multi-line block comments", () => {
    const lines = tokenizeCode("a() // one\n/* two\n   const three\n*/ const four", "ts");
    expect(lines[0]!.tokens.at(-1)).toMatchObject({ text: "// one", kind: "comment" });
    expect(lines[2]!.tokens).toEqual([{ text: "   const three", kind: "comment" }]);
    expect(lines[3]!.tokens[0]).toMatchObject({ text: "*/", kind: "comment" });
    expect(lines[3]!.tokens.find((token) => token.text === "const")?.kind).toBe("keyword");
  });

  it("lexes decorators", () => {
    expect(kind("@Component({}) class A {}", "ts", "@Component")).toBe("decorator");
  });

  it("lexes nested template interpolation across lines", () => {
    const code = "const s = `a ${fn({ k: `in ${deep}` })}\nstill // text ${b.c}`; done()";
    expect(kind(code, "ts", "fn")).toBe("function");
    expect(kind(code, "ts", "deep")).toBe("variable");
    expect(kinds(code, "ts", "${")).toEqual(["punctuation", "punctuation", "punctuation"]);
    expect(kind(code, "ts", "still // text ")).toBe("template");
    expect(kind(code, "ts", "c")).toBe("property");
    expect(kind(code, "ts", "done")).toBe("function");
  });

  it("separates regex literals from division", () => {
    expect(kind("const r = /a\\/[/]b+/gi", "ts", "/a\\/[/]b+/gi")).toBe("regex");
    expect(kind("return /x/.test(s)", "ts", "/x/")).toBe("regex");
    for (const code of ["a / b / c", "(a + 1) / 2 / 3", "x[0] / y / z", "n! / 2 / m", "i++ / 2 / 1"]) {
      expect(lex(code, "ts").some(([, value]) => value === "regex"), code).toBe(false);
    }
  });

  it("lexes numbers and constants", () => {
    const code = "[0xff, 1_000n, .5, 1.5e-3, true, null, undefined, NaN]";
    for (const text of ["0xff", "1_000n", ".5", "1.5e-3", "NaN"]) expect(kind(code, "ts", text)).toBe("number");
    for (const text of ["true", "null", "undefined"]) expect(kind(code, "ts", text)).toBe("boolean");
  });

  it.each(["tsx", "jsx", "js"] as const)("lexes JSX tags and attributes in %s", (lang) => {
    const code = 'return <Card.Body id="a" disabled onClick={() => go(1)}>\n  Don\'t // stop &amp; <br /> {name}\n</Card.Body>;\nconst z = 1';
    expect(kinds(code, lang, "Card.Body")).toEqual(["tag", "tag"]);
    expect(kind(code, lang, "id")).toBe("attr");
    expect(kind(code, lang, "disabled")).toBe("attr");
    expect(kind(code, lang, "onClick")).toBe("attr");
    expect(kind(code, lang, '"a"')).toBe("string");
    expect(kind(code, lang, "go")).toBe("function");
    expect(kind(code, lang, "br")).toBe("tag");
    expect(kind(code, lang, "&amp;")).toBe("number");
    expect(lex(code, lang).some(([text, value]) => text.includes("Don't // stop") && value === "plain")).toBe(true);
    expect(kind(code, lang, "const")).toBe("keyword");
  });

  it("handles fragments and conditional JSX", () => {
    const code = "const v = <>{ok && <b>x</b>}</>; const w = 2";
    expect(kinds(code, "tsx", "b")).toEqual(["tag", "tag"]);
    expect(kinds(code, "tsx", "const")).toEqual(["keyword", "keyword"]);
  });

  it("does not mistake generics or comparisons for JSX", () => {
    for (const code of [
      "const id = <T,>(x: T) => x; const a = 1",
      "const id = <T extends object>(x: T) => x; const a = 1",
      "type F = <T>(x: T) => T; const a = 1",
      "if (a < b && c > d) {}; const a = 1",
      "const m = new Map<string, Array<number>>(); const a = 1",
    ]) {
      const tokens = lex(code, "tsx");
      expect(tokens.some(([, value]) => value === "tag"), code).toBe(false);
      expect(tokens.at(-1), code).toEqual(["1", "number"]);
    }
    expect(lex("const n = <string>value", "ts").some(([, value]) => value === "tag")).toBe(false);
  });
});

describe("rust", () => {
  const code = [
    "#[derive(Debug, Clone)]",
    '#![cfg_attr(test, allow(dead_code = "x]"))]',
    "pub struct Cache<'a> { items: Vec<Option<usize>>, name: &'a str }",
    "fn main() -> Result<(), Error> {",
    "    let raw = r#\"a \"quoted\" // value\"#; // comment",
    "    println!(\"{} {}\", 'x', raw[0]);",
    "    /* outer /* nested */ still */",
    "    for i in 0..10u64 { cache.push(i) }",
    "}",
  ].join("\n");

  it("treats attributes as decorators, never comments", () => {
    expect(kind(code, "rust", "#[")).toBe("decorator");
    expect(kind(code, "rust", "#![")).toBe("decorator");
    expect(kind(code, "rust", "derive")).toBe("decorator");
    expect(kind(code, "rust", "Debug")).toBe("type");
    expect(kind(code, "rust", '"x]"')).toBe("string");
    expect(tokenizeCode(code, "rs")[0]!.tokens.at(-1)).toMatchObject({ text: "]", kind: "decorator" });
    expect(tokenizeCode(code, "rs")[1]!.tokens.at(-1)).toMatchObject({ text: "]", kind: "decorator" });
  });

  it("lexes lifetimes, chars, types, macros, and raw strings", () => {
    expect(kinds(code, "rs", "'a")).toEqual(["type", "type"]);
    expect(kind(code, "rs", "'x'")).toBe("string");
    for (const name of ["Cache", "Vec", "Option", "Result", "usize", "str", "Error"]) {
      expect(kind(code, "rs", name), name).toBe("type");
    }
    expect(kind(code, "rs", "&")).toBe("operator");
    expect(kind(code, "rs", "println!")).toBe("function");
    expect(kind(code, "rs", 'r#"a "quoted" // value"#')).toBe("string");
    expect(kind(code, "rs", "// comment")).toBe("comment");
    expect(kind(code, "rs", "/* outer /* nested */ still */")).toBe("comment");
  });

  it("lexes keywords, calls, fields, and ranges", () => {
    expect(kind(code, "rs", "pub")).toBe("keyword");
    expect(kind(code, "rs", "let")).toBe("keyword");
    expect(kind(code, "rs", "for")).toBe("control");
    expect(kind(code, "rs", "main")).toBe("function");
    expect(kind(code, "rs", "push")).toBe("function");
    expect(kind(code, "rs", "items")).toBe("property");
    expect(kind(code, "rs", "0")).toBe("number");
    expect(kind(code, "rs", "10u64")).toBe("number");
  });
});

describe("python", () => {
  const code = [
    "@app.route('/x')",
    "async def handle(self, n: int) -> None:",
    '    """Doc # not a comment',
    '    @not_a_decorator"""',
    "    if n > 0:  # real comment",
    '        msg = f"hi {user.name!r:>{width}} {{literal}} {f(x[1:2])}"',
    "    match = a @ b",
    "    match n:",
    "        case 1:",
    "            return True",
    "class Thing(Base):",
    "    pass",
  ].join("\n");

  it("lexes keywords, definitions, and decorators", () => {
    expect(kind(code, "py", "@app.route")).toBe("decorator");
    expect(kind(code, "py", "def")).toBe("keyword");
    expect(kind(code, "py", "handle")).toBe("function");
    expect(kind(code, "py", "class")).toBe("keyword");
    expect(kind(code, "py", "Thing")).toBe("type");
    expect(kind(code, "py", "if")).toBe("control");
    expect(kind(code, "py", "return")).toBe("control");
    expect(kind(code, "py", "int")).toBe("type");
    expect(kind(code, "py", "None")).toBe("boolean");
    expect(kinds(code, "py", "match")).toEqual(["variable", "control"]);
    expect(kind(code, "py", "case")).toBe("control");
    expect(kind(code, "py", "@")).toBe("operator");
  });

  it("keeps triple-quoted strings across lines", () => {
    const lines = tokenizeCode(code, "python");
    expect(lines[2]!.tokens.at(-1)).toMatchObject({ kind: "string", text: '"""Doc # not a comment' });
    expect(lines[3]!.tokens).toEqual([{ kind: "string", text: '    @not_a_decorator"""' }]);
    expect(kind(code, "py", "# real comment")).toBe("comment");
  });

  it("lexes f-string interpolation as code", () => {
    expect(kind(code, "py", 'f"hi ')).toBe("template");
    expect(kind(code, "py", "user")).toBe("variable");
    expect(kind(code, "py", "name")).toBe("property");
    expect(kind(code, "py", "!r")).toBe("operator");
    expect(kind(code, "py", "width")).toBe("variable");
    expect(kind(code, "py", " {{literal}} ")).toBe("template");
    expect(kind(code, "py", "f")).toBe("function");
  });
});

describe("go", () => {
  const code = [
    "package main",
    "type User struct {",
    "    Name string `json:\"name\"`",
    "    Tags []string",
    "}",
    "type Store interface { Get(id int) (*User, error) }",
    "func (u *User) Greet() string {",
    "    msg := `raw // text",
    "line two`",
    "    if u == nil { return \"\" } // guard",
    "    other := User{Name: msg}",
    "    return fmt.Sprintf(msg, u.Name)",
    "}",
  ].join("\n");

  it("lexes declarations, types, fields, and operators", () => {
    expect(kind(code, "go", "package")).toBe("keyword");
    expect(kind(code, "go", "struct")).toBe("keyword");
    expect(kind(code, "go", "interface")).toBe("keyword");
    expect(kind(code, "go", "func")).toBe("keyword");
    expect(kind(code, "go", "User")).toBe("type");
    expect(kind(code, "go", "string")).toBe("type");
    expect(kinds(code, "go", "Name")).toEqual(["property", "property", "property"]);
    expect(kind(code, "go", "Get")).toBe("function");
    expect(kind(code, "go", "Greet")).toBe("function");
    expect(kind(code, "go", "Sprintf")).toBe("function");
    expect(kinds(code, "go", ":=")).toEqual([":=", ":="].map(() => "operator"));
    expect(kind(code, "go", "nil")).toBe("boolean");
    expect(kind(code, "go", "if")).toBe("control");
  });

  it("keeps backtick strings across lines", () => {
    expect(kind(code, "go", "`raw // text")).toBe("string");
    expect(kind(code, "go", "line two`")).toBe("string");
    expect(kind(code, "go", "// guard")).toBe("comment");
  });
});

describe("swift", () => {
  const code = [
    "@MainActor struct ContentView: View {",
    '    @State private var name: String = "x"',
    "    func greet(for user: User) async throws -> String {",
    '        guard let id = user.id else { return "no \\(fallback(1)) id" } // c',
    "        if #available(iOS 17, *) {}",
    '        let block = """',
    "        // not a comment \\(count)",
    '        """',
    "        /* a /* b */ c */",
    "        Text($name).padding(.top)",
    "    }",
    "}",
  ].join("\n");

  it("lexes attributes, keywords, and types", () => {
    expect(kind(code, "swift", "@MainActor")).toBe("decorator");
    expect(kind(code, "swift", "@State")).toBe("decorator");
    expect(kind(code, "swift", "struct")).toBe("keyword");
    expect(kind(code, "swift", "guard")).toBe("control");
    expect(kind(code, "swift", "greet")).toBe("function");
    expect(kind(code, "swift", "String")).toBe("type");
    expect(kind(code, "swift", "View")).toBe("type");
    expect(kind(code, "swift", "#available")).toBe("keyword");
    expect(kind(code, "swift", "$name")).toBe("variable");
    expect(kind(code, "swift", "padding")).toBe("function");
    expect(kind(code, "swift", "top")).toBe("property");
    expect(kind(code, "swift", "for")).toBe("control");
  });

  it("lexes \\( ) interpolation as code, including multi-line strings", () => {
    expect(kinds(code, "swift", "\\(")).toEqual(["punctuation", "punctuation"]);
    expect(kind(code, "swift", "fallback")).toBe("function");
    expect(kind(code, "swift", ' id"')).toBe("string");
    expect(kind(code, "swift", "        // not a comment ")).toBe("string");
    expect(tokenizeCode(code, "swift")[6]!.tokens[0]).toMatchObject({ kind: "string" });
    expect(kind(code, "swift", "count")).toBe("variable");
    expect(kind(code, "swift", "/* a /* b */ c */")).toBe("comment");
  });

  it("honors raw string delimiters", () => {
    const raw = 'let a = #"keep \\(this) "quoted" \\#(that)"#';
    expect(kind(raw, "swift", '#"keep \\(this) "quoted" ')).toBe("string");
    expect(kind(raw, "swift", "that")).toBe("variable");
  });
});

describe("css", () => {
  const code = [
    '@media screen and (min-width: 600px) {',
    '  .card > #main, a:hover::after, input[type="text"] {',
    "    color: #ff00aa;",
    "    margin: -4px 2rem 50%;",
    "    --gap: calc(1em + var(--other));",
    '    background: url(https://x.test/a.png) !important; /* note',
    "    spans lines */",
    "    &:focus { color: #abc }",
    "  }",
    "}",
  ].join("\n");

  it("never treats # as a comment", () => {
    expect(kind(code, "css", "#ff00aa")).toBe("number");
    expect(kind(code, "css", "#abc")).toBe("number");
    expect(kind(code, "css", "#main")).toBe("attr");
    expect(lex(code, "css").filter(([, value]) => value === "comment")).toHaveLength(2);
  });

  it("separates selectors, properties, values, units, and at-rules", () => {
    expect(kind(code, "css", "@media")).toBe("keyword");
    expect(kind(code, "css", "and")).toBe("keyword");
    expect(kind(code, "css", "min-width")).toBe("property");
    expect(kind(code, "css", ".card")).toBe("attr");
    expect(kind(code, "css", "a")).toBe("tag");
    expect(kind(code, "css", "input")).toBe("tag");
    expect(kind(code, "css", ":hover")).toBe("decorator");
    expect(kind(code, "css", "::after")).toBe("decorator");
    expect(kind(code, "css", "type")).toBe("attr");
    expect(kind(code, "css", '"text"')).toBe("string");
    expect(kinds(code, "css", "color")).toEqual(["property", "property"]);
    for (const value of ["600px", "-4px", "2rem", "50%", "1em"]) expect(kind(code, "css", value), value).toBe("number");
    expect(kind(code, "css", "--gap")).toBe("variable");
    expect(kind(code, "css", "calc")).toBe("function");
    expect(kind(code, "css", "https://x.test/a.png")).toBe("string");
    expect(kind(code, "css", "!important")).toBe("keyword");
  });

  it("reads an unfinished declaration inside a block as a property", () => {
    expect(kind(".a { color: re", "css", "color")).toBe("property");
  });
});

describe("html", () => {
  it("lexes tags, attributes, strings, comments, and entities", () => {
    const code = '<!DOCTYPE html>\n<!-- multi\nline -->\n<a href="/x" data-id=7 hidden>Tom\'s &amp; more &#x1F600;</a><br/>';
    expect(kind(code, "html", "DOCTYPE")).toBe("keyword");
    expect(kind(code, "html", "<!-- multi")).toBe("comment");
    expect(kind(code, "html", "line -->")).toBe("comment");
    expect(kinds(code, "html", "a")).toEqual(["tag", "tag"]);
    expect(kind(code, "html", "href")).toBe("attr");
    expect(kind(code, "html", "data-id")).toBe("attr");
    expect(kind(code, "html", "hidden")).toBe("attr");
    expect(kind(code, "html", '"/x"')).toBe("string");
    expect(kind(code, "html", "7")).toBe("string");
    expect(kind(code, "html", "&amp;")).toBe("number");
    expect(kind(code, "html", "&#x1F600;")).toBe("number");
    expect(kind(code, "html", "br")).toBe("tag");
  });

  it("lexes embedded script and style content", () => {
    const code = "<style>.a { color: #fff }</style><script>const x = '</p>'; // c\n</script><p>const</p>";
    expect(kind(code, "html", "color")).toBe("property");
    expect(kind(code, "html", "#fff")).toBe("number");
    expect(kind(code, "html", "'</p>'")).toBe("string");
    expect(kind(code, "html", "// c")).toBe("comment");
    expect(kinds(code, "html", "const")).toEqual(["keyword", "plain"]);
  });
});

describe("json", () => {
  it("distinguishes property keys from string values", () => {
    const code = '{\n  "name": "name",\n  "n"\n  : -1.5e3,\n  "ok": [true, false, null, "a:b"] // jsonc\n}';
    expect(kinds(code, "json", '"name"')).toEqual(["property", "string"]);
    expect(kind(code, "json", '"n"')).toBe("property");
    expect(kind(code, "json", '"a:b"')).toBe("string");
    expect(kind(code, "json", "-1.5e3")).toBe("number");
    for (const value of ["true", "false", "null"]) expect(kind(code, "json", value)).toBe("boolean");
    expect(kind(code, "json", "// jsonc")).toBe("comment");
  });
});

describe("shell", () => {
  const code = [
    "$ npm install --save-dev -D vitest",
    'NODE_ENV=production node app.js | grep -i "port $PORT" > out.log 2>&1 && echo ${HOME:-/} $# ${#arr}',
    "export PATH=$PATH:/bin # trailing",
    "for f in *.ts; do cat \"$(basename $f)\"; done",
    "curl https://x.test/page#frag \\",
    "  --header 'A: # not comment'",
    "cat <<-EOF > file",
    "\t# heredoc body",
    "\tEOF",
    "ls",
  ].join("\n");

  it("lexes command names, flags, variables, and operators", () => {
    expect(kind(code, "bash", "$")).toBe("punctuation");
    for (const command of ["npm", "node", "grep", "echo", "cat", "curl", "basename", "ls"]) {
      expect(kind(code, "bash", command), command).toBe("function");
    }
    for (const flag of ["--save-dev", "-D", "-i", "--header"]) expect(kind(code, "sh", flag), flag).toBe("attr");
    for (const variable of ["NODE_ENV", "$PORT", "${HOME:-/}", "$#", "${#arr}", "$f"]) {
      expect(kind(code, "zsh", variable), variable).toBe("variable");
    }
    for (const operator of ["|", ">", "2>&1", "&&"]) expect(kind(code, "shell", operator), operator).toBe("operator");
    expect(kind(code, "bash", "install")).toBeUndefined();
    expect(kind(code, "bash", "export")).toBe("keyword");
    expect(kind(code, "bash", "for")).toBe("control");
    expect(kind(code, "bash", "in")).toBe("control");
    expect(kind(code, "bash", "do")).toBe("control");
    expect(kind(code, "bash", "done")).toBe("control");
  });

  it("only starts comments at word boundaries outside strings", () => {
    expect(lex(code, "bash").filter(([, value]) => value === "comment")).toEqual([["# trailing", "comment"]]);
    expect(kind(code, "bash", "'A: # not comment'")).toBe("string");
  });

  it("keeps heredoc bodies as strings and resumes afterwards", () => {
    expect(kind(code, "bash", "\t# heredoc body")).toBe("string");
    expect(kinds(code, "bash", "EOF")).toEqual(["punctuation", "punctuation"]);
    expect(kind(code, "bash", "ls")).toBe("function");
  });

  it("keeps multi-line quoted strings", () => {
    expect(lex("echo 'a\n# b'\n# c", "bash")).toEqual([
      ["echo", "function"], ["'a", "string"], ["# b'", "string"], ["# c", "comment"],
    ]);
  });
});

describe("sql", () => {
  it("is case-insensitive and lexes strings, numbers, and comments", () => {
    const code = "select u.name, COUNT(*) From users u Where age >= 21 AND note = 'it''s -- fine' -- real\n/* b\nc */ Insert INTO t(id) VALUES (NULL, $1)";
    for (const word of ["select", "From", "Where", "AND", "Insert", "INTO", "VALUES"]) {
      expect(kind(code, "sql", word), word).toBe("keyword");
    }
    expect(kind(code, "sql", "name")).toBe("property");
    expect(kind(code, "sql", "COUNT")).toBe("function");
    expect(kind(code, "sql", "t")).toBe("variable");
    expect(kind(code, "sql", "21")).toBe("number");
    expect(kind(code, "sql", "'it''s -- fine'")).toBe("string");
    expect(kind(code, "sql", "-- real")).toBe("comment");
    expect(kind(code, "sql", "c */")).toBe("comment");
    expect(kind(code, "sql", "NULL")).toBe("boolean");
    expect(kind(code, "sql", "$1")).toBe("variable");
  });
});

describe("diff", () => {
  it("classifies hunks, additions, removals, and file headers", () => {
    const code = [
      "diff --git a/x b/x", "--- a/x", "+++ b/x", "@@ -1,3 +1,3 @@ fn", " same", "--- old sql comment", "+++i;", " tail",
      "--- a/y", "+++ b/y", "@@ -1 +1 @@", "-a", "+b",
    ].join("\n");
    expect(tokenizeCode(code, "diff").map((line) => line.tokens[0]!.kind)).toEqual([
      "comment", "comment", "comment", "diff-hunk", "plain", "diff-del", "diff-add", "plain",
      "comment", "comment", "diff-hunk", "diff-del", "diff-add",
    ]);
  });

  it("classifies bare snippets without headers", () => {
    expect(lex("+ added\n- removed\n  kept", "diff").map(([, value]) => value)).toEqual(["diff-add", "diff-del", "plain"]);
  });
});

describe("markdown", () => {
  const code = [
    "# Title with `code`",
    "Some **bold**, *italic*, snake_case_name and [a link](https://x.test).",
    "- item",
    "> quote",
    "<!-- hidden",
    "**not bold** -->",
    "```ts",
    "const x = 1 // c",
    "# not a heading",
    "```",
    "```",
    "**literal**",
    "```",
    "## After",
  ].join("\n");

  it("lexes headings, emphasis, code spans, and links", () => {
    const tokens = tokenizeCode(code, "md").flatMap((line) => line.tokens);
    expect(tokens.find((token) => token.text === "Title")).toMatchObject({ kind: "keyword", bold: true });
    expect(tokens.find((token) => token.text === "`code`")).toMatchObject({ kind: "string" });
    expect(tokens.find((token) => token.text === "**bold**")).toMatchObject({ bold: true });
    expect(tokens.find((token) => token.text === "*italic*")).toMatchObject({ italic: true });
    expect(tokens.some((token) => token.italic && token.text.includes("case"))).toBe(false);
    expect(tokens.find((token) => token.text === "a link")).toMatchObject({ kind: "function" });
    expect(tokens.find((token) => token.text === "https://x.test")).toMatchObject({ kind: "string", underline: true });
    expect(tokens.find((token) => token.text === "**not bold** -->")).toMatchObject({ kind: "comment" });
    expect(tokens.find((token) => token.text === "After")).toMatchObject({ kind: "keyword" });
  });

  it("allows brackets inside a link label", () => {
    expect(lex("[a[0]](u) [b](v)", "md").filter(([, value]) => value === "function")).toEqual([["a[0]", "function"], ["b", "function"]]);
  });

  it("highlights fenced code in its language and keeps unlabeled fences literal", () => {
    expect(kind(code, "markdown", "const")).toBe("keyword");
    expect(kind(code, "markdown", "// c")).toBe("comment");
    expect(kind(code, "markdown", "ts")).toBe("attr");
    expect(kind(code, "markdown", "**literal**")).toBe("string");
  });
});

describe("yaml", () => {
  const code = [
    "---",
    "name: 'app' # comment",
    "on:",
    "  - port: 8080",
    "    url: http://x.test:80/#frag",
    "    ok: true",
    "    none: ~",
    "    script: |",
    "      echo: # literal",
    "",
    "      done",
    "    after: yes",
    "- run: >-",
    "    folded: text",
    "  next: &anc plain value",
    "flow: {a: 1, b: [x, false]}",
    'multi: "first',
    '  second: # still string"',
    "ref: *anc",
  ].join("\n");

  it("lexes keys, scalars, and comments", () => {
    for (const key of ["name", "on", "port", "url", "ok", "script", "after", "run", "next", "flow", "a", "b"]) {
      expect(kind(code, "yaml", key), key).toBe("property");
    }
    expect(kind(code, "yml", "'app'")).toBe("string");
    expect(kind(code, "yml", "# comment")).toBe("comment");
    expect(kind(code, "yml", "8080")).toBe("number");
    expect(kind(code, "yml", "http://x.test:80/#frag")).toBe("string");
    expect(kind(code, "yml", "true")).toBe("boolean");
    expect(kind(code, "yml", "~")).toBe("boolean");
    expect(kind(code, "yml", "false")).toBe("boolean");
    expect(kind(code, "yml", "plain value")).toBe("string");
    expect(kinds(code, "yml", "&anc")).toEqual(["variable"]);
    expect(kind(code, "yml", "*anc")).toBe("variable");
  });

  it("keeps block scalars and multi-line quoted strings", () => {
    expect(kind(code, "yaml", "echo: # literal")).toBe("string");
    expect(kind(code, "yaml", "done")).toBe("string");
    expect(kind(code, "yaml", "folded: text")).toBe("string");
    expect(kind(code, "yaml", '  second: # still string"')).toBe("string");
  });
});

describe("fromHighlightedCode", () => {
  const input = {
    kind: "highlighted-code",
    lines: [{ tokens: [{ text: "const", kind: "keyword" }, { text: " x", kind: "plain", color: "#123456", italic: true }] }],
  } as const;

  it("fills missing colors from the fallback and keeps explicit ones", () => {
    expect(fromHighlightedCode(input, "nord")[0]!.tokens).toEqual([
      { text: "const", kind: "keyword", color: THEMES.nord.tokens.keyword },
      { text: " x", kind: "plain", color: "#123456", italic: true },
    ]);
  });

  it("prefers the input theme and leaves colors unset without any theme", () => {
    expect(fromHighlightedCode({ ...input, theme: "dracula" }, "nord")[0]!.tokens[0]!.color).toBe(THEMES.dracula.tokens.keyword);
    expect(fromHighlightedCode(input)[0]!.tokens[0]).toEqual({ text: "const", kind: "keyword" });
  });

  it("splits embedded newlines, drops empty tokens, and does not mutate input", () => {
    const messy = {
      kind: "highlighted-code",
      lines: [{ tokens: [{ text: "a\r\nb", kind: "plain" }, { text: "", kind: "plain" }] }, { tokens: [] }],
    } as const;
    const lines = fromHighlightedCode(messy);
    expect(joined(lines)).toBe("a\nb\n");
    expect(lines[2]!.tokens).toEqual([]);
    expect(messy.lines[0].tokens[0].text).toBe("a\r\nb");
  });
});
