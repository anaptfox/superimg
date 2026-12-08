import { describe, expect, it } from "vitest";
import { parseDirectives, parseLineSpec } from "./annotations.js";
import type { LangName } from "./types.js";

const src = (...lines: string[]): string => lines.join("\n");

describe("parseLineSpec", () => {
  it("accepts numbers, strings, and tuple arrays", () => {
    expect(parseLineSpec(3, 10)).toEqual([3]);
    expect(parseLineSpec("2-5", 10)).toEqual([2, 3, 4, 5]);
    expect(parseLineSpec(" 1, 3 - 4 ,1", 10)).toEqual([1, 3, 4]);
    expect(parseLineSpec("2:3", 10)).toEqual([2, 3]);
    expect(parseLineSpec([7, [2, 3], 3], 10)).toEqual([2, 3, 7]);
  });

  it("clamps to the document and reorders reversed ranges", () => {
    expect(parseLineSpec(0, 5)).toEqual([]);
    expect(parseLineSpec(9, 5)).toEqual([]);
    expect(parseLineSpec("4-999999999", 5)).toEqual([4, 5]);
    expect(parseLineSpec("8-9", 5)).toEqual([]);
    expect(parseLineSpec([[3, 1]], 5)).toEqual([1, 2, 3]);
    expect(parseLineSpec("", 5)).toEqual([]);
    expect(parseLineSpec(1, 0)).toEqual([]);
  });

  it("accepts '..' range syntax and rejects malformed specs", () => {
    expect(parseLineSpec("1..3", 5)).toEqual([1, 2, 3]);
    for (const spec of ["a", "1-", "-3", "1...3", "1 2"]) expect(() => parseLineSpec(spec, 5), spec).toThrow(/Invalid line spec/);
    expect(() => parseLineSpec(1.5, 5)).toThrow(/integers/);
    expect(() => parseLineSpec([[1, Number.NaN]], 5)).toThrow(/integers/);
  });
});

describe("parseDirectives", () => {
  it("returns code unchanged when there are no directives", () => {
    const code = "const a = 1\n\n// plain comment\n// !important note\n// ! focus\n";
    expect(parseDirectives(code, "ts")).toEqual({
      code, focusLines: [], annotations: [], diffLines: [], folds: [], anchors: [], concepts: [], entities: {},
    });
  });

  it("targets exact post-strip lines when directives stack and accumulate", () => {
    const result = parseDirectives(
      src("// !focus", "one", "two", "// !mark", "// !diff +", "three", "// !focus", "four"),
      "ts",
    );
    expect(result.code).toBe("one\ntwo\nthree\nfour");
    expect(result.focusLines).toEqual([1, 4]);
    expect(result.annotations).toEqual([{ kind: "mark", line: 3 }]);
    expect(result.diffLines).toEqual([{ line: 3, kind: "add" }]);
  });

  it("reads ranges relative to the next line and clamps them", () => {
    const result = parseDirectives(src("a", "// !focus(1:3)", "b", "c", "d", "e"), "ts");
    expect(result.focusLines).toEqual([2, 3, 4]);
    expect(parseDirectives(src("// !focus(3)", "a", "b", "c"), "ts").focusLines).toEqual([3]);
    expect(parseDirectives(src("// !focus(2:99)", "a", "b", "c", ""), "ts").focusLines).toEqual([2, 3]);
    expect(parseDirectives(src("// !focus(3:1)", "a", "b", "c"), "ts").focusLines).toEqual([1, 2, 3]);
  });

  it("targets across later directive lines inside a range", () => {
    const result = parseDirectives(src("// !focus(1:3)", "a", "// !mark", "b", "c", "d"), "ts");
    expect(result.focusLines).toEqual([1, 2, 3]);
    expect(result.annotations).toEqual([{ kind: "mark", line: 2 }]);
  });

  it("drops directives with no target and preserves a trailing newline", () => {
    const result = parseDirectives("a\n// !focus\n", "ts");
    expect(result.code).toBe("a\n");
    expect(result.focusLines).toEqual([]);
    expect(parseDirectives("// !focus", "ts")).toMatchObject({ code: "", focusLines: [] });
    expect(parseDirectives("a\n// !focus(5)\nb", "ts").focusLines).toEqual([]);
  });

  it("targets a blank line when it is next", () => {
    expect(parseDirectives(src("// !focus", "", "a"), "ts").focusLines).toEqual([1]);
  });

  it("normalizes CRLF", () => {
    expect(parseDirectives("// !focus\r\na\r\nb", "ts")).toMatchObject({ code: "a\nb", focusLines: [1] });
  });

  it("parses every mark form", () => {
    const result = parseDirectives(
      src(
        "// !mark", "a",
        "// !mark(1:2) #ff0000", "b", "c",
        "// !mark[/us(er)?[0-9]/g] orange", "d",
        "// !mark[items[0]] rgb(0, 0, 0)", "e",
        "// !mark[/usr/bin]", "f",
      ),
      "ts",
    );
    expect(result.annotations).toEqual([
      { kind: "mark", line: 1 },
      { kind: "mark", line: 2, endLine: 3, color: "#ff0000" },
      { kind: "mark", line: 4, match: /us(er)?[0-9]/g, color: "orange" },
      { kind: "mark", line: 5, match: "items[0]", color: "rgb(0, 0, 0)" },
      { kind: "mark", line: 6, match: "/usr/bin" },
    ]);
  });

  it("parses callout, error, warning, type, and inline", () => {
    const result = parseDirectives(
      src(
        "// !callout Explains the whole line", "a",
        "// !callout[fetch] It's \"cached\"", "b",
        "// !error[x] Type 'string' is not assignable", "c",
        "// !warning Deprecated", "d",
        "// !type[user] const user: User<Admin[]>", "e",
        "// !inline[total] => 42 => done", "f",
        "// !error", "g",
      ),
      "ts",
    );
    expect(result.code).toBe("a\nb\nc\nd\ne\nf\ng");
    expect(result.annotations).toEqual([
      { kind: "callout", line: 1, text: "Explains the whole line" },
      { kind: "callout", line: 2, match: "fetch", text: 'It\'s "cached"' },
      { kind: "error", line: 3, match: "x", text: "Type 'string' is not assignable" },
      { kind: "warning", line: 4, text: "Deprecated" },
      { kind: "type", line: 5, match: "user", text: "const user: User<Admin[]>" },
      { kind: "inline", line: 6, match: "total", text: "42 => done" },
      { kind: "error", line: 7 },
    ]);
  });

  it("parses diff signs with ranges", () => {
    const result = parseDirectives(src("// !diff -", "a", "// !diff(1:2) +", "b", "c"), "ts");
    expect(result.diffLines).toEqual([{ line: 1, kind: "del" }, { line: 2, kind: "add" }, { line: 3, kind: "add" }]);
  });

  it("records inclusive folds, including nested ones", () => {
    const result = parseDirectives(
      src(
        "head",
        "// !fold[outer] Setup code",
        "a",
        "// !fold[inner]",
        "b",
        "c",
        "// !endfold",
        "d",
        "// !endfold",
        "tail",
      ),
      "ts",
    );
    expect(result.code).toBe("head\na\nb\nc\nd\ntail");
    expect(result.folds).toEqual([
      { id: "outer", startLine: 2, endLine: 5, label: "Setup code" },
      { id: "inner", startLine: 3, endLine: 4 },
    ]);
  });

  it("closes folds by id, closes unterminated folds at the end, and drops empty or stray ones", () => {
    expect(parseDirectives(src("// !fold[a]", "x", "// !fold[b]", "y", "// !endfold[a]", "z"), "ts").folds).toEqual([
      { id: "a", startLine: 1, endLine: 2 },
      { id: "b", startLine: 2, endLine: 3 },
    ]);
    expect(parseDirectives(src("// !fold[a]", "x", "y", ""), "ts").folds).toEqual([{ id: "a", startLine: 1, endLine: 2 }]);
    expect(parseDirectives(src("// !fold[a]", "// !endfold", "x", "// !endfold"), "ts")).toMatchObject({ code: "x", folds: [] });
    expect(parseDirectives(src("x", "// !fold[a]"), "ts").folds).toEqual([]);
    expect(parseDirectives(src("// !fold Imports", "x", "// !endfold"), "ts").folds).toEqual([
      { id: "fold-1", startLine: 1, endLine: 1, label: "Imports" },
    ]);
  });

  it("parses anchors, concepts, and entities", () => {
    const result = parseDirectives(
      src(
        "// !anchor entry", "a",
        "// !anchor[run] runner", "b",
        "// !concept[closure] A captured scope", "c",
        "// !concept[state:count]", "d",
        "// !concept[types:Map<K, V>] Generics", "e",
        "// !entity[user] user-1",
        "// !entity[id] id-2", "f",
      ),
      "ts",
    );
    expect(result.anchors).toEqual([{ name: "entry", line: 1 }, { name: "runner", line: 2, match: "run" }]);
    expect(result.concepts).toEqual([
      { id: "closure", line: 3, label: "A captured scope" },
      { id: "state", line: 4, match: "count" },
      { id: "types", line: 5, match: "Map<K, V>", label: "Generics" },
    ]);
    expect(result.entities).toEqual({ "6:user": "user-1", "6:id": "id-2" });
  });

  it("leaves malformed directives visible in the code", () => {
    const bad = [
      "// !focus on this", "// !diff *", "// !diff", "// !anchor", "// !anchor two words", "// !concept missing",
      "// !concept[:tok]", "// !entity[x]", "// !entity id", "// !type", "// !inline[x] =>", "// !callout",
      "// !focus(0)", "// !focus(a)", "// !mark[]", "// !mark[open", "// !focused", "// !unknown[x]",
    ];
    const code = src(...bad, "a");
    const result = parseDirectives(code, "ts");
    expect(result.code).toBe(code);
    expect(result.focusLines).toEqual([]);
    expect(result.annotations).toEqual([]);
    expect(result.anchors).toEqual([]);
    expect(result.concepts).toEqual([]);
    expect(result.entities).toEqual({});
  });

  it("only strips lines that contain nothing but the directive", () => {
    const code = src("const a = 1 // !focus", "/* !mark */ run() /* tail */", "<!-- !mark --> <b> <!-- x -->");
    expect(parseDirectives(code, "ts").code).toBe(code);
  });

  it.each(["python", "py", "bash", "sh", "zsh", "yaml", "yml"] as const)("accepts both # and // in %s", (lang) => {
    const result = parseDirectives(src("# !focus", "a", "// !mark", "b"), lang);
    expect(result.code).toBe("a\nb");
    expect(result.focusLines).toEqual([1]);
    expect(result.annotations).toEqual([{ kind: "mark", line: 2 }]);
  });

  it.each(["typescript", "rust", "css", "markdown", "go", "swift", "json"] as const)("does not read # as a directive in %s", (lang) => {
    expect(parseDirectives("# !focus\na", lang).code).toBe("# !focus\na");
  });

  it("accepts each language's comment forms", () => {
    const cases: [LangName, string][] = [
      ["sql", "-- !focus"],
      ["css", "/* !focus */"],
      ["tsx", "      {/* !focus */}"],
      ["html", "<!-- !focus -->"],
      ["markdown", "<!-- !focus -->"],
      ["rust", "    // !focus"],
    ];
    for (const [lang, directive] of cases) {
      expect(parseDirectives(`${directive}\na`, lang), directive).toMatchObject({ code: "a", focusLines: [1] });
    }
    expect(parseDirectives("-- !focus\na", "ts").code).toBe("-- !focus\na");
  });

  it("works without a language", () => {
    expect(parseDirectives("# !focus\na")).toMatchObject({ code: "a", focusLines: [1] });
    expect(parseDirectives("// !focus\na")).toMatchObject({ code: "a", focusLines: [1] });
  });

  it("does not confuse Rust attributes or doc comments with directives", () => {
    const code = "#![allow(dead_code)]\n//! Crate docs\nfn a() {}";
    expect(parseDirectives(code, "rust").code).toBe(code);
  });

  it.each([
    ["ts", "const s = `\n// !focus\n`"],
    ["python", 's = """\n# !focus\n"""'],
    ["go", "s := `\n// !focus\n`"],
    ["yaml", "script: |\n  # !focus\n  x"],
    ["bash", "cat <<EOF\n# !focus\nEOF"],
    ["markdown", "```\n// !focus\n```"],
  ] as const)("keeps directive-looking text inside a %s multi-line string", (lang, code) => {
    expect(parseDirectives(code, lang)).toMatchObject({ code, focusLines: [] });
  });

  it("is not misled by quotes inside directive messages", () => {
    const result = parseDirectives(src('// !callout use `backticks` and """quotes', "a", "// !focus", "b"), "ts");
    expect(result.code).toBe("a\nb");
    expect(result.focusLines).toEqual([2]);
    expect(parseDirectives(src('# !callout """', "a", "# !focus", "b"), "python")).toMatchObject({ code: "a\nb", focusLines: [2] });
    expect(parseDirectives(src("// !callout it's", "a", "-- !focus", "b"), "sql")).toMatchObject({ code: "a\nb", focusLines: [2] });
  });
});
