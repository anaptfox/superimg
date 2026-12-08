import { chmod, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { HighlightedCode } from "@superimg/stdlib/code-studio";
import {
  bundleTemplate,
  bundleTemplateESMWithMap,
  bundleMediaProgram,
  prepareMediaProgram,
  CODE_QUERY_SUFFIX,
  TWOSLASH_QUERY_SUFFIX,
} from "./bundler.js";
import { codeModuleSource, isCodeImportQuery, parseCodeQuery, pretokenizeCodeFile } from "./code-module.js";

const directories: string[] = [];
afterEach(async () => { await Promise.all(directories.splice(0).map(path => rm(path, { recursive: true, force: true }))); });

async function workspace(files: Record<string, string>): Promise<string> {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "superimg-code-module-")));
  directories.push(directory);
  for (const [name, content] of Object.entries(files)) {
    const path = join(directory, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  }
  return directory;
}

const text = (code: HighlightedCode) => code.lines.map(line => line.tokens.map(token => token.text).join(""));
async function moduleOf(code: string) { return import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`); }

function fakePackage(name: string, version: string, source: string): Record<string, string> {
  return {
    [`node_modules/${name}/package.json`]: JSON.stringify({ name, version, type: "module", exports: { ".": "./index.mjs" } }),
    [`node_modules/${name}/index.mjs`]: source,
  };
}

describe("parseCodeQuery", () => {
  it("accepts both markers with theme, lang, and the twoslash flag", () => {
    expect(CODE_QUERY_SUFFIX).toBe("?superimg-code");
    expect(TWOSLASH_QUERY_SUFFIX).toBe("?twoslash");
    expect(parseCodeQuery("./a.ts?superimg-code")).toEqual({ path: "./a.ts", twoslash: false });
    expect(parseCodeQuery("./a.txt?superimg-code&theme=tokyo-night&lang=ts"))
      .toEqual({ path: "./a.txt", theme: "tokyo-night", lang: "ts", twoslash: false });
    expect(parseCodeQuery("./a.ts?twoslash")).toEqual({ path: "./a.ts", twoslash: true });
    expect(parseCodeQuery("./a.ts?twoslash&theme=nord")).toEqual({ path: "./a.ts", theme: "nord", twoslash: true });
    expect(parseCodeQuery("./a.ts?superimg-code&twoslash")).toEqual({ path: "./a.ts", twoslash: true });
    expect(parseCodeQuery("./a.cpp?superimg-code&lang=c++")?.lang).toBe("c++");
  });

  it("ignores other imports and rejects unusable parameters", () => {
    for (const id of ["./a.ts", "./a.svg?superimg-svg", "./a.ts?superimg-codex", "./a.ts?raw&twoslash"]) {
      expect(isCodeImportQuery(id)).toBe(false);
      expect(parseCodeQuery(id)).toBeNull();
    }
    expect(isCodeImportQuery("./a.ts?twoslash&theme=nord")).toBe(true);
    expect(() => parseCodeQuery("./a.ts?superimg-code&them=nord")).toThrow(/Unsupported code import parameter/);
    expect(() => parseCodeQuery("./a.ts?superimg-code&theme=")).toThrow(/Unsupported code import parameter/);
  });
});

describe("pretokenizeCodeFile without optional packages", () => {
  it("infers the language from the extension and colors every token", async () => {
    const directory = await workspace({
      "a.ts": "const answer: number = 42;\n",
      "a.rs": "fn main() { let x = 1; }\r\n",
      "a.py": "def greet():\n    return 'hi'\n",
      "a.unknown": "just words\n",
    });
    for (const [file, lang, lines] of [
      ["a.ts", "typescript", ["const answer: number = 42;"]],
      ["a.rs", "rust", ["fn main() { let x = 1; }"]],
      ["a.py", "python", ["def greet():", "    return 'hi'"]],
      ["a.unknown", "text", ["just words"]],
    ] as const) {
      const result = await pretokenizeCodeFile(join(directory, file));
      expect(result).toMatchObject({ kind: "highlighted-code", lang, theme: "tokyo-night" });
      expect(text(result)).toEqual(lines);
      expect(result.lines.flatMap(line => line.tokens).every(token => /^#[0-9a-f]{6}$/.test(token.color!))).toBe(true);
    }
    const typescript = await pretokenizeCodeFile(join(directory, "a.ts"));
    expect(typescript.lines[0]!.tokens[0]).toMatchObject({ text: "const", kind: "keyword" });
  });

  it("honors lang and theme overrides and rejects an unknown theme", async () => {
    const directory = await workspace({ "a.txt": "const a = 1;" });
    const file = join(directory, "a.txt");
    const dark = await pretokenizeCodeFile(file, { lang: "ts" });
    const light = await pretokenizeCodeFile(file, { lang: "ts", theme: "github-light" });
    expect(dark.lang).toBe("typescript");
    expect(light.theme).toBe("github-light");
    expect(light.lines[0]!.tokens[0]!.color).not.toBe(dark.lines[0]!.tokens[0]!.color);
    await expect(pretokenizeCodeFile(file, { theme: "no-such-theme" })).rejects.toThrow(/Unknown code theme/);
  });

  it("preserves all directive metadata and regex matches in the module and cache", async () => {
    const directory = await workspace({
      "a.ts": [
        "// !callout look here",
        "const total = 1;",
        "// !mark[/tot\\w+/]",
        "return total + total;",
        "// !focus",
        "// !anchor[/done/] stop",
        "done();",
        "",
      ].join("\n"),
    });
    const options = { cacheDir: join(directory, "cache") };
    const file = join(directory, "a.ts");
    const result = await pretokenizeCodeFile(file, options);
    expect(text(result)).toEqual(["const total = 1;", "return total + total;", "done();"]);
    expect(result.annotations).toEqual([
      { kind: "callout", line: 1, text: "look here" },
      { kind: "mark", line: 2, match: /tot\w+/ },
    ]);
    expect(result.directives).toMatchObject({
      focusLines: [3],
      anchors: [{ line: 3, match: /done/, name: "stop" }],
    });
    expect(await pretokenizeCodeFile(file, options)).toEqual(result);
    const evaluated = (await moduleOf(codeModuleSource(result))).default;
    expect(evaluated).toEqual(result);
    expect(codeModuleSource(result)).not.toMatch(/^import /m);
  });

  it("renders deterministically and serves, then invalidates, a content-addressed cache", async () => {
    const directory = await workspace({ "a.ts": "const a = 1;\n" });
    const file = join(directory, "a.ts");
    const cacheDir = join(directory, ".superimg", "cache", "code");
    const uncached = await pretokenizeCodeFile(file);
    const first = await pretokenizeCodeFile(file, { cacheDir });
    expect(first).toEqual(uncached);
    expect(codeModuleSource(first)).toBe(codeModuleSource(uncached));

    const entries = await readdir(cacheDir);
    expect(entries).toEqual([expect.stringMatching(/^[a-f0-9]{64}\.json$/)]);
    expect(await pretokenizeCodeFile(file, { cacheDir })).toEqual(first);

    // A marked entry proves the next call reads the cache instead of lexing.
    const entry = join(cacheDir, entries[0]!);
    const marked = { kind: "highlighted-code", lines: [{ tokens: [{ text: "cached", kind: "plain" }] }] };
    await writeFile(entry, JSON.stringify(marked));
    expect(await pretokenizeCodeFile(file, { cacheDir })).toEqual(marked);

    await writeFile(entry, "{ truncated");
    expect(await pretokenizeCodeFile(file, { cacheDir })).toEqual(first);
    expect(JSON.parse(await readFile(entry, "utf8"))).toEqual(first);

    await writeFile(file, "const a = 2;\n");
    expect(text(await pretokenizeCodeFile(file, { cacheDir }))).toEqual(["const a = 2;"]);
    await pretokenizeCodeFile(file, { cacheDir, theme: "nord" });
    await pretokenizeCodeFile(file, { cacheDir, lang: "js" });
    await pretokenizeCodeFile(file, { cacheDir, twoslash: true });
    expect(await readdir(cacheDir)).toHaveLength(5);
  });

  it("still returns code when the cache cannot be written", async () => {
    const directory = await workspace({ "a.ts": "const a = 1;" });
    const locked = join(directory, "locked");
    await mkdir(locked);
    await chmod(locked, 0o500);
    try {
      const result = await pretokenizeCodeFile(join(directory, "a.ts"), { cacheDir: join(locked, "code") });
      expect(text(result)).toEqual(["const a = 1;"]);
    } finally {
      await chmod(locked, 0o700);
    }
  });
});

describe("pretokenizeCodeFile with optional packages", () => {
  // One token per line forces the lexer-boundary split.
  const shiki = (extra = "") => `export const bundledThemes = { "tokyo-night": 1, "gruvbox-dark-medium": 1 };
    export async function codeToTokens(code, options) {
      ${extra}
      return { tokens: code.split("\\n").map(line => line ? [{ content: line, color: options.theme === "tokyo-night" ? "#111111" : "#222222", fontStyle: 3 }] : []) };
    }`;

  it("takes Shiki colors and styles while keeping lexer token kinds", async () => {
    const directory = await workspace({ "a.ts": "const a = 1;\n" });
    const file = join(directory, "a.ts");
    const cacheDir = join(directory, "cache");
    const before = await pretokenizeCodeFile(file, { cacheDir });
    for (const [name, content] of Object.entries(fakePackage("shiki", "9.0.0", shiki()))) {
      await mkdir(dirname(join(directory, name)), { recursive: true });
      await writeFile(join(directory, name), content);
    }
    const result = await pretokenizeCodeFile(file, { cacheDir });
    expect(result).not.toEqual(before);
    expect(text(result)).toEqual(["const a = 1;"]);
    expect(result.lines[0]!.tokens[0]).toEqual({ text: "const", kind: "keyword", color: "#111111", italic: true, bold: true });
    expect(result.lines[0]!.tokens.map(token => token.kind)).toEqual(before.lines[0]!.tokens.map(token => token.kind));
    expect((await pretokenizeCodeFile(file, { theme: "gruvbox-dark" })).lines[0]!.tokens[0]!.color).toBe("#222222");
    // Shiki does not publish this theme, so the built-in lexer colors it.
    expect((await pretokenizeCodeFile(file, { theme: "midnight" })).lines[0]!.tokens[0]!.color).not.toMatch(/#(111111|222222)/);
  });

  it("falls back without caching when Shiki throws", async () => {
    const directory = await workspace({ "a.ts": "const a = 1;", ...fakePackage("shiki", "9.0.0", shiki('throw new Error("boom");')) });
    const cacheDir = join(directory, "cache");
    const result = await pretokenizeCodeFile(join(directory, "a.ts"), { cacheDir });
    expect(text(result)).toEqual(["const a = 1;"]);
    await expect(readdir(cacheDir)).rejects.toThrow();
  });

  it("extracts Twoslash queries and errors, remapped past stripped directives", async () => {
    // Like Twoslash, the fake removes `^?` lines; it also reports an unqueried hover.
    const twoslash = `export function twoslasher(code, extension) {
      const lines = code.split("\\n").filter(line => !line.includes("^?"));
      const line = lines.indexOf("const value = other + value;");
      return { code: lines.join("\\n") + "\\n", nodes: [
        { type: "hover", line, character: 6, length: 5, text: "ignored hover" },
        { type: "query", line, character: 22, length: 5, text: "const value: number (" + extension + ")" },
        { type: "error", line, character: 14, length: 5, text: "Cannot find name 'other'." },
      ] };
    }`;
    const source = ["// !focus", "const first = 1;", "// !callout why", "const value = other + value;", "//    ^?", ""].join("\n");
    const directory = await workspace({ "a.ts": source, ...fakePackage("twoslash", "1.0.0", twoslash) });
    const result = await pretokenizeCodeFile(join(directory, "a.ts"), { twoslash: true });
    expect(text(result)).toEqual(["const first = 1;", "const value = other + value;"]);
    expect(result.annotations).toEqual([
      { kind: "callout", line: 2, text: "why" },
      { kind: "type", line: 2, match: "value", nth: 1, text: "const value: number (ts)" },
      { kind: "error", line: 2, match: "other", text: "Cannot find name 'other'." },
    ]);
    const plain = await pretokenizeCodeFile(join(directory, "a.ts"));
    expect(plain.annotations).toEqual([{ kind: "callout", line: 2, text: "why" }]);
    expect(text(plain)).toContain("//    ^?");
  });

  it("reports a failing Twoslash run with the file path", async () => {
    const directory = await workspace({
      "a.ts": "const a = 1;",
      ...fakePackage("twoslash", "1.0.0", 'export function twoslasher() { throw new Error("bad notation"); }'),
    });
    await expect(pretokenizeCodeFile(join(directory, "a.ts"), { twoslash: true })).rejects.toThrow(/Twoslash failed for .*a\.ts: bad notation/);
  });

  it("keeps Twoslash projections fresh when type inputs outside the snippet change", async () => {
    const twoslash = `import { readFileSync } from "node:fs";
      import { join } from "node:path";
      export function twoslasher(code, ext, opts) {
        const text = readFileSync(join(opts.vfsRoot, "dependency.d.ts"), "utf8");
        return { code, nodes: [{ type: "query", line: 0, character: 6, length: 1, text }] };
      }`;
    const directory = await workspace({
      "snippets/a.ts": "const a = 1;",
      "snippets/dependency.d.ts": "first",
      ...fakePackage("twoslash", "1.0.0", twoslash),
    });
    const cacheDir = join(directory, "cache");
    const file = join(directory, "snippets/a.ts");
    expect((await pretokenizeCodeFile(file, { cacheDir, twoslash: true })).annotations?.[0]?.text).toBe("first");
    await writeFile(join(directory, "snippets/dependency.d.ts"), "second");
    expect((await pretokenizeCodeFile(file, { cacheDir, twoslash: true })).annotations?.[0]?.text).toBe("second");
    await expect(readdir(cacheDir)).rejects.toThrow();
  });
});

describe("bundling code imports", () => {
  const media = (specifier: string) => `import { image, Html } from "@foxworth/superimg";
    import snippet from "${specifier}";
    export default image({ sample: { snippet }, render: ctx => Html({ html: String(ctx.data.snippet.lines.length) }) });`;

  it("inlines highlighted code, tracks the file, and caches under the project root", async () => {
    const directory = await workspace({
      "package.json": "{}",
      "scenes/card.media.ts": media("./fixture.ts?superimg-code&theme=nord"),
      "scenes/fixture.ts": "export const marker = 'first';\n",
    });
    const entry = join(directory, "scenes/card.media.ts");
    const fixture = join(directory, "scenes/fixture.ts");
    expect(await bundleTemplate(entry)).toContain("highlighted-code");

    const reads: string[] = [];
    const prepared = await prepareMediaProgram(entry);
    const first = await bundleMediaProgram(entry, { prepared, onSourceRead: file => reads.push(file) });
    expect(first.dependencies).toContain(fixture);
    expect(reads).toContain(fixture);
    expect((await readdir(join(directory, ".superimg/cache/code"))).length).toBe(1);

    const module = await moduleOf((await bundleTemplateESMWithMap(entry, { prepared })).code);
    const snippet = module.default.sample.snippet as HighlightedCode;
    expect(snippet).toEqual(await pretokenizeCodeFile(fixture, { theme: "nord" }));

    await writeFile(fixture, "export const marker = 'second';\n");
    // A prepared program keeps its first snapshot; a fresh build sees the edit.
    expect((await bundleMediaProgram(entry, { prepared })).code).toContain("'first'");
    const fresh = await bundleMediaProgram(entry);
    expect(fresh.code).toContain("'second'");
    expect(fresh.inputIdentity).not.toBe(first.inputIdentity);
  });

  it("honors host source overrides for ?twoslash imports", async () => {
    const directory = await workspace({ "card.media.ts": media("./fixture.ts?twoslash"), "fixture.ts": "onDisk();" });
    const bundle = await bundleMediaProgram(join(directory, "card.media.ts"), {
      sourceOverrides: { [join(directory, "fixture.ts")]: "unsaved();" },
    });
    expect(bundle.code).toContain("unsaved");
    expect(bundle.code).not.toContain("onDisk");
  });

  it("rejects non-relative code imports and missing files", async () => {
    const directory = await workspace({ "card.media.ts": media("pkg/file.ts?superimg-code") });
    await expect(bundleMediaProgram(join(directory, "card.media.ts"))).rejects.toThrow(/relative file path/);
    await writeFile(join(directory, "card.media.ts"), media("./absent.ts?superimg-code"));
    await expect(bundleMediaProgram(join(directory, "card.media.ts"))).rejects.toThrow(/absent\.ts/);
  });
});
