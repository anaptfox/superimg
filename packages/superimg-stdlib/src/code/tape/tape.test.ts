import { describe, expect, it } from "vitest";
import { createCodeSteps } from "../engine/steps.js";
import { layoutCode } from "../engine/layout.js";
import type { CodeAudioClip, CodeFrame, CodeTapeBuilder, KeystrokeSoundEvent } from "../types.js";
import { createCodeTape, createVimMachine, tokenizeVimKeys, type VimMachine } from "./index.js";

const vim = (text: string, line = 1, col = 0): VimMachine => createVimMachine({ text, cursor: { line, col } });

const run = (text: string, keys: string, line = 1, col = 0): VimMachine => {
  const machine = vim(text, line, col);
  machine.keys(keys);
  return machine;
};

const at = (machine: VimMachine) => [machine.cursor.line, machine.cursor.col];
const codeAt = (tape: CodeTapeBuilder, seconds: number): string => tape.sample(seconds).to.code;
const finalFrame = (tape: CodeTapeBuilder): CodeFrame => tape.sample(tape.durationSeconds);

describe("tokenizeVimKeys", () => {
  it("splits commands into one token per keystroke", () => {
    expect(tokenizeVimKeys("ciw").map((t) => t.key)).toEqual(["c", "i", "w"]);
    expect(tokenizeVimKeys('2jf(ci"').map((t) => t.key)).toEqual(["2", "j", "f", "(", "c", "i", '"']);
    expect(tokenizeVimKeys("<Esc><CR><BS><Tab>:w<CR>").map((t) => t.label)).toEqual([
      "Esc", "Enter", "Backspace", "Tab", ":", "w", "Enter",
    ]);
  });

  it("types unknown angle-bracket text literally", () => {
    expect(tokenizeVimKeys("<div><lt>").map((t) => t.key)).toEqual(["<", "d", "i", "v", ">", "<"]);
  });
});

describe("vim motions", () => {
  const text = "const alpha = beta(1);\n  return alpha;\n\nlast";

  it("moves with h j k l and counts, remembering the column", () => {
    expect(at(run(text, "5l"))).toEqual([1, 5]);
    expect(at(run(text, "5l2h"))).toEqual([1, 3]);
    expect(at(run(text, "3j"))).toEqual([4, 0]);
    expect(at(run(text, "10ljjkk"))).toEqual([1, 10]);
    expect(at(run(text, "99l"))).toEqual([1, 21]);
  });

  it("moves by word with w b e", () => {
    expect(at(run(text, "w"))).toEqual([1, 6]);
    expect(at(run(text, "3w"))).toEqual([1, 14]);
    expect(at(run(text, "e"))).toEqual([1, 4]);
    expect(at(run(text, "2e"))).toEqual([1, 10]);
    expect(at(run(text, "3wb"))).toEqual([1, 12]);
    expect(at(run(text, "w", 1, 21))).toEqual([2, 2]);
    expect(at(run(text, "b", 2, 2))).toEqual([1, 20]);
    expect(at(run(text, "w", 2, 9))).toEqual([2, 14]);
    expect(at(run("a\n\nb", "w"))).toEqual([2, 0]);
  });

  it("jumps with 0 ^ $ and keeps $ sticky", () => {
    expect(at(run(text, "^", 2, 8))).toEqual([2, 2]);
    expect(at(run(text, "0", 2, 8))).toEqual([2, 0]);
    expect(at(run(text, "$"))).toEqual([1, 21]);
    expect(at(run(text, "$j"))).toEqual([2, 14]);
  });

  it("finds with f and t, with counts, and beeps when absent", () => {
    expect(at(run(text, "f("))).toEqual([1, 18]);
    expect(at(run(text, "t("))).toEqual([1, 17]);
    expect(at(run(text, "2fa"))).toEqual([1, 10]);
    const missing = vim(text);
    expect(missing.keys("fz").map((r) => r.sound)).toEqual(["key", "error"]);
    expect(at(missing)).toEqual([1, 0]);
  });

  it("matches brackets with % and jumps with gg and G", () => {
    expect(at(run("if (a(b)) {\n  c;\n}", "%"))).toEqual([1, 8]);
    expect(at(run("if (a(b)) {\n  c;\n}", "$%"))).toEqual([3, 0]);
    expect(at(run("if (a(b)) {\n  c;\n}", "%", 3, 0))).toEqual([1, 10]);
    expect(at(run(text, "G"))).toEqual([4, 0]);
    expect(at(run(text, "Ggg"))).toEqual([1, 0]);
    expect(at(run(text, "2G"))).toEqual([2, 2]);
    expect(at(run(text, "2gg"))).toEqual([2, 2]);
  });

  it("uses a percent count as a linewise jump", () => {
    expect(at(run("one\n  two\nthree\nfour", "50%"))).toEqual([2, 2]);
    expect(run("one\ntwo\nthree\nfour", "d50%").text).toBe("three\nfour");
    expect(at(run(text, "101%"))).toEqual([1, 0]);
  });

  it("uses the counted enclosing bracket and preserves the buffer if it is missing", () => {
    expect(run("outer(inner(arg))", "fad2i(").text).toBe("outer()");
    expect(run("inner(arg)", "fad2i(").text).toBe("inner(arg)");
    expect(run("alpha beta", "d9iw").text).toBe("alpha beta");
  });
});

describe("vim edits", () => {
  it("enters and leaves insert mode like Vim", () => {
    expect(run("abc", "iX", 1, 1).text).toBe("aXbc");
    expect(run("abc", "aX", 1, 1).text).toBe("abXc");
    expect(run("  abc", "IX", 1, 4).text).toBe("  Xabc");
    expect(run("abc", "AX").text).toBe("abcX");
    const machine = run("abc", "AX<Esc>");
    expect(machine.mode).toBe("NORMAL");
    expect(at(machine)).toEqual([1, 3]);
    expect(at(run("abc", "i<Esc>"))).toEqual([1, 0]);
  });

  it("opens lines with o and O, autoindented", () => {
    expect(run("  a\nb", "ox<Esc>").text).toBe("  a\n  x\nb");
    expect(run("  a", "Ox<Esc>").text).toBe("  x\n  a");
    expect(run("  ab", "A<CR>c<BS><BS><Tab>d<Esc>").text).toBe("  ab\n  d");
    expect(run("ab\ncd", "i<BS>", 2, 0).text).toBe("abcd");
  });

  it("deletes, yanks and puts", () => {
    expect(run("abcdef", "3x").text).toBe("def");
    expect(run("a\nb\nc", "dd").text).toBe("b\nc");
    expect(run("a\nb\nc", "2dd").text).toBe("c");
    expect(run("a\nb\nc", "ddp").text).toBe("b\na\nc");
    expect(run("a\nb", "yyp").text).toBe("a\na\nb");
    expect(run("a\nb", "yyP", 2).text).toBe("a\nb\nb");
    expect(run("ab", "xp").text).toBe("ba");
    expect(run("only", "dd").text).toBe("");
    expect(run("a\nb\nc", "dj").text).toBe("c");
    expect(run("a\nb\nc", "dG", 2).text).toBe("a");
    expect(run("a\nb\nc", "dgg", 2).text).toBe("c");
  });

  it("applies operators to motions", () => {
    expect(run("foo bar baz", "dw").text).toBe("bar baz");
    expect(run("foo bar baz", "d2w").text).toBe("baz");
    expect(run("foo bar\nnext", "dw", 1, 4).text).toBe("foo \nnext");
    expect(run("foo bar", "cwqux<Esc>").text).toBe("qux bar");
    expect(run("a bc", "cwZ<Esc>").text).toBe("Z bc");
    expect(run("foo bar", "d$", 1, 3).text).toBe("foo");
    expect(run("call(a, b)", "dt)", 1, 5).text).toBe("call()");
    expect(run("a.b.c", "df.").text).toBe("b.c");
    expect(run("one two", "d5w").text).toBe("");
    expect(run("one two", "dw", 1, 4).text).toBe("one ");
    expect(run("foo bar", "db", 1, 4).text).toBe("bar");
  });

  it("changes lines and tails with cc, D and C", () => {
    expect(run("  old()\nx", "ccnew()<Esc>").text).toBe("  new()\nx");
    expect(run("let a = 1;", "D", 1, 5).text).toBe("let a");
    const changed = run("let a = 1;", "C= 2;<Esc>", 1, 6);
    expect(changed.text).toBe("let a = 2;");
  });

  it("replaces single characters with r", () => {
    expect(run("cat", "rb").text).toBe("bat");
    expect(run("cat", "3r-").text).toBe("---");
    expect(run("cat", "9r-").text).toBe("cat");
  });

  it("undoes one change at a time, treating an insert session as one", () => {
    const machine = run("one two", "cwuno<Esc>$x");
    expect(machine.text).toBe("uno tw");
    machine.keys("u");
    expect(machine.text).toBe("uno two");
    machine.keys("u");
    expect(machine.text).toBe("one two");
    expect(at(machine)).toEqual([1, 0]);
    expect(machine.keys("u")[0]!.sound).toBe("error");
  });

  it("does not record empty insert sessions or yanks", () => {
    expect(run("abc", "i<Esc>yyyw").undoDepth).toBe(0);
  });
});

describe("vim text objects", () => {
  it("handles ciw and diw from mid-word", () => {
    expect(run("const total = 1;", "ciwsum<Esc>", 1, 8).text).toBe("const sum = 1;");
    expect(run("const total = 1;", "diw", 1, 8).text).toBe("const  = 1;");
  });

  it('handles ci" di" ci\' di\', seeking forward on the line', () => {
    expect(run('log("hello", x)', 'ci"bye<Esc>', 1, 7).text).toBe('log("bye", x)');
    expect(run('log("hello", x)', 'di"').text).toBe('log("", x)');
    expect(run("a = 'q' + 'r'", "ci'z<Esc>", 1, 11).text).toBe("a = 'q' + 'z'");
    expect(run("a = 'q'", "di'", 1, 5).text).toBe("a = ''");
    expect(run('s = ""', 'ci"x<Esc>').text).toBe('s = "x"');
  });

  it("handles ci( di( with nesting", () => {
    expect(run("f(a, g(b), c)", "di(", 1, 3).text).toBe("f()");
    expect(run("f(a, g(b), c)", "ci(z<Esc>", 1, 7).text).toBe("f(a, g(z), c)");
    expect(run("run(task)", "ci(job<Esc>").text).toBe("run(job)");
  });

  it("handles ci{ di{ ci[ di[ including multi-line blocks", () => {
    const block = "fn a() {\n  one();\n  two();\n}";
    expect(run(block, "di{", 2, 2).text).toBe("fn a() {\n}");
    const changed = run(block, "ci{three();<Esc>", 3, 2);
    expect(changed.text).toBe("fn a() {\n  three();\n}");
    expect(run("x = { a: 1 }", "di{", 1, 7).text).toBe("x = {}");
    expect(run("x = [1, 2]", "di[", 1, 6).text).toBe("x = []");
    expect(run("x = [1, 2]", "ci[3<Esc>", 1, 4).text).toBe("x = [3]");
  });

  it("beeps when no object is found", () => {
    const machine = vim("plain");
    expect(machine.keys("di(").at(-1)!.sound).toBe("error");
    expect(machine.text).toBe("plain");
  });
});

describe("vim visual mode", () => {
  it("tracks a charwise selection through motions", () => {
    const machine = run("hello world", "ve");
    expect(machine.mode).toBe("VISUAL");
    expect(machine.selection).toEqual({ startLine: 1, startCol: 0, endLine: 1, endCol: 5 });
    machine.keys("d");
    expect(machine.text).toBe(" world");
    expect(machine.mode).toBe("NORMAL");
    expect(machine.selection).toBeUndefined();
  });

  it("selects backward, linewise, and switches kinds", () => {
    expect(run("abcdef", "vhh", 1, 4).selection).toEqual({ startLine: 1, startCol: 2, endLine: 1, endCol: 5 });
    const lines = run("aa\nbbb\ncc", "Vj");
    expect(lines.selection).toEqual({ startLine: 1, startCol: 0, endLine: 2, endCol: 3, linewise: true });
    lines.keys("v");
    expect(lines.selection!.linewise).toBeUndefined();
    lines.keys("<Esc>");
    expect(lines.mode).toBe("NORMAL");
  });

  it("yanks, changes and deletes selections", () => {
    expect(run("aa\nbb\ncc", "VjyGp").text).toBe("aa\nbb\ncc\naa\nbb");
    expect(run("hello world", "vecbye<Esc>").text).toBe("bye world");
    expect(run("a\nb\nc", "Vjd").text).toBe("c");
    expect(run("say(hi)", "vi(d", 1, 4).text).toBe("say()");
  });
});

describe("vim command bar", () => {
  it("types :w and reports the written file", () => {
    const machine = createVimMachine({ text: "x", title: "src/alloc.rs" });
    machine.keys(":w");
    expect(machine.mode).toBe("COMMAND");
    expect(machine.commandBar).toBe(":w");
    expect(machine.keys("<CR>")[0]!.sound).toBe("enter");
    expect(machine.mode).toBe("NORMAL");
    expect(machine.commandBar).toBe('"src/alloc.rs" written');
    machine.keys("i");
    expect(machine.commandBar).toBe("");
  });

  it("handles :wq, cancel, backspace and unknown commands", () => {
    const named = createVimMachine({ title: "a.ts" });
    named.keys(":wq<CR>");
    expect(named.commandBar).toBe('"a.ts" written');
    named.keys(":w<Esc>");
    expect([named.mode, named.commandBar]).toEqual(["NORMAL", ""]);
    named.keys(":w<BS><BS>");
    expect(named.mode).toBe("NORMAL");
    expect(named.keys(":nope<CR>").at(-1)!.sound).toBe("error");
    expect(named.commandBar).toContain("E492");
    const jump = run("a\nb\nc", ":3<CR>");
    expect(at(jump)).toEqual([3, 0]);
  });
});

describe("vim snapshot", () => {
  it("restores buffer, mode, pending command and undo history", () => {
    const machine = run("alpha beta", "dwyyc");
    const saved = machine.snapshot();
    machine.keys("iwgamma<Esc>uu");
    machine.restore(saved);
    machine.keys("iwdelta<Esc>");
    expect(machine.text).toBe("delta");
    machine.keys("uu");
    expect(machine.text).toBe("alpha beta");
  });
});

describe("tape typing", () => {
  it("reveals one character per keystroke on a deterministic clock", () => {
    const build = () => createCodeTape("", { seed: 7 }).type("const x = 1;\n");
    const tape = build();
    expect(tape.kind).toBe("code-timeline");
    expect(tape.soundEvents).toHaveLength(13);
    expect(tape.soundEvents.map((e) => e.kind)).toContain("space");
    expect(tape.soundEvents.at(-1)!.kind).toBe("enter");
    tape.soundEvents.forEach((event, i) => {
      expect(codeAt(tape, event.timeSeconds)).toBe("const x = 1;\n".slice(0, i + 1));
    });
    expect(codeAt(tape, 0)).toBe("");
    expect(tape.soundEvents).toEqual(build().soundEvents);
    expect(tape.durationSeconds).toBe(tape.soundEvents.at(-1)!.timeSeconds);
  });

  it("varies cadence naturally, by seed and by wpm", () => {
    const gaps = (tape: CodeTapeBuilder) =>
      tape.soundEvents.map((e, i) => e.timeSeconds - (tape.soundEvents[i - 1]?.timeSeconds ?? 0));
    const tape = createCodeTape("", { seed: 1 }).type("the other thing");
    expect(new Set(gaps(tape).map((g) => g.toFixed(4))).size).toBeGreaterThan(5);
    expect(createCodeTape("", { seed: 2 }).type("the other thing").durationSeconds).not.toBe(tape.durationSeconds);
    expect(createCodeTape("", { seed: 1, wpm: 300 }).type("the other thing").durationSeconds).toBeLessThan(
      tape.durationSeconds / 2,
    );
  });

  it("injects adjacent-key typos and recovers with backspace", () => {
    const source = "export function allocate(bytes) { return pool.take(bytes) }";
    const tape = createCodeTape("", { seed: "typo" }).type(source, { typoRate: 0.15 });
    const kinds = tape.soundEvents.map((e) => e.kind);
    const typos = kinds.filter((k) => k === "backspace").length;
    expect(typos).toBeGreaterThan(0);
    expect(tape.soundEvents).toHaveLength(source.length + typos * 2);
    expect(finalFrame(tape).to.code).toBe(source);

    const slip = kinds.indexOf("backspace");
    const wrong = codeAt(tape, tape.soundEvents[slip - 1]!.timeSeconds);
    expect(source.startsWith(wrong)).toBe(false);
    expect(source.startsWith(codeAt(tape, tape.soundEvents[slip]!.timeSeconds))).toBe(true);
    // The pause before noticing is longer than the recovery that follows.
    const gap = (i: number) => tape.soundEvents[i]!.timeSeconds - tape.soundEvents[i - 1]!.timeSeconds;
    expect(gap(slip)).toBeGreaterThan(gap(slip + 1) * 0.9);
  });

  it("backspaces, moves and pauses", () => {
    const tape = createCodeTape("abc\ndef").backspace(2).moveTo(1).type("!").pause("500ms").moveTo(2, 0).type(">");
    expect(finalFrame(tape).to.code).toBe("abc!\n>d");
    expect(tape.soundEvents.filter((e) => e.kind === "backspace")).toHaveLength(2);
    const before = createCodeTape("x").type("y");
    const duration = before.durationSeconds;
    expect(before.wait(1).hold("250ms").durationSeconds).toBeCloseTo(duration + 1.25, 6);
  });

  it("keeps directive comments literal", () => {
    const tape = createCodeTape("").type("a // !focus");
    expect(finalFrame(tape).to.code).toBe("a // !focus");
  });

  it("reports visual cursor columns across tabs", () => {
    const tape = createCodeTape("\tx", { tabSize: 4 });
    expect(tape.sample(0).cursor).toMatchObject({ line: 1, col: 5, style: "bar", visible: true });
  });

  it("blinks the caret only while idle", () => {
    const tape = createCodeTape("").type("a").hold("2s");
    const typed = tape.soundEvents[0]!.timeSeconds;
    expect(tape.sample(typed + 0.4).cursor!.visible).toBe(true);
    expect(tape.sample(typed + 1.1).cursor!.visible).toBe(false);
    expect(tape.sample(typed + 1.6).cursor!.visible).toBe(true);
  });
});

describe("tape vim", () => {
  const fixed = { keyDelay: "100ms" } as const;

  it("advances the clock and state once per key", () => {
    const tape = createCodeTape("let total = 0;", { vim: true }).vim("wciwsum<Esc>", fixed);
    expect(tape.durationSeconds).toBeCloseTo(0.8, 6);
    expect(tape.sample(0).vimMode).toBe("NORMAL");
    expect(tape.sample(0.15).cursor).toMatchObject({ col: 4, style: "block", mode: "NORMAL" });
    expect(tape.sample(0.35).vimMode).toBe("NORMAL");
    expect(tape.sample(0.4)).toMatchObject({ vimMode: "INSERT" });
    expect(tape.sample(0.4).to.code).toBe("let  = 0;");
    expect(codeAt(tape, 0.8)).toBe("let sum = 0;");
    expect(tape.sample(0.8).vimMode).toBe("NORMAL");
    expect(tape.soundEvents.map((e) => e.kind)).toEqual([
      "key", "key", "key", "mode", "key", "key", "key", "escape",
    ]);
    expect(tape.soundEvents.map((e) => Number(e.timeSeconds.toFixed(6)))).toEqual(
      [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8],
    );
  });

  it("grows one HUD keycap per command and one per inserted character", () => {
    const tape = createCodeTape("let total = 0;", { vim: true, cursor: { line: 1, col: 4 } }).vim("ciwab<Esc>:w<CR>", fixed);
    const labels = (seconds: number) => tape.sample(seconds).hudKeys?.map((k) => k.label);
    expect(labels(0)).toBeUndefined();
    expect(labels(0.1)).toEqual(["c"]);
    expect(labels(0.2)).toEqual(["ci"]);
    expect(labels(0.3)).toEqual(["ciw"]);
    expect(labels(0.6)).toEqual(["ciw", "a", "b", "Esc"]);
    expect(labels(0.9)).toEqual(["ciw", "a", "b", "Esc", ":w", "Enter"]);
    expect(tape.sample(0.3).hudKeys![0]).toEqual({ label: "ciw", timeSeconds: 0.3, highlight: true });
    expect(labels(10)).toEqual(labels(0.9));
  });

  it("keeps a command's keycap whole across vim() calls", () => {
    const tape = createCodeTape("word", { vim: true }).vim("ci", fixed).vim("w", fixed);
    expect(tape.sample(0.3).hudKeys!.map((k) => k.label)).toEqual(["ciw"]);
    expect(finalFrame(tape).to.code).toBe("");
  });

  it("caps the HUD at eight recent keys within 2.2 seconds", () => {
    const tape = createCodeTape("", {}).vim("iabcdefghijkl", fixed).hold("5s");
    expect(tape.sample(1.3).hudKeys!.map((k) => k.label).join("")).toBe("efghijkl");
    expect(tape.sample(3.35).hudKeys!.map((k) => k.label).join("")).toBe("kl");
    expect(tape.sample(4).hudKeys).toBeUndefined();
  });

  it("shows the command bar and written message", () => {
    const tape = createCodeTape("x", { vim: true, title: "src/alloc.rs" }).vim(":w<CR>", fixed);
    expect(tape.sample(0.2)).toMatchObject({ vimMode: "COMMAND", commandBar: ":w" });
    expect(tape.sample(0.2).cursor!.visible).toBe(false);
    expect(tape.sample(0.3)).toMatchObject({ vimMode: "NORMAL", commandBar: '"src/alloc.rs" written' });
    expect(tape.soundEvents.map((e) => e.kind)).toEqual(["mode", "key", "enter"]);
  });

  it("exposes visual selection in frames", () => {
    const tape = createCodeTape("\tone two", { vim: true, tabSize: 4 }).vim("wve", fixed);
    expect(tape.sample(0.3).selection).toEqual({ startLine: 1, startCol: 4, endLine: 1, endCol: 7 });
    expect(tape.sample(0.1).selection).toBeUndefined();
  });

  it("switches a plain tape into Vim and keeps one undo history", () => {
    const tape = createCodeTape("").type("hello").vim("<Esc>u", fixed);
    expect(createCodeTape("").type("a").sample(0).vimMode).toBeUndefined();
    expect(finalFrame(tape)).toMatchObject({ vimMode: "NORMAL" });
    expect(finalFrame(tape).to.code).toBe("");
  });

  it("types naturally between vim commands", () => {
    const tape = createCodeTape("fn main() {\n}", { vim: true }).vim("o").type("  run();").vim("<Esc>");
    expect(finalFrame(tape).to.code).toBe("fn main() {\n  run();\n}");
    expect(finalFrame(tape).vimMode).toBe("NORMAL");
  });
});

describe("tape autocomplete", () => {
  const items = [
    { label: "map", kind: "method" as const },
    { label: "match", insertText: "match(re)", detail: "(re: RegExp)" },
  ];

  it("opens, steps to the pick, accepts and closes", () => {
    const tape = createCodeTape("s.ma").autocomplete(items, { pick: 1, hold: "500ms", replaceChars: 2 });
    expect(tape.sample(0.05).completionMenu).toBeUndefined();
    expect(tape.sample(0.2).completionMenu).toEqual({ items, selectedIndex: 0, line: 1, col: 4 });
    expect(tape.sample(0.7).completionMenu!.selectedIndex).toBe(1);
    expect(codeAt(tape, 0.7)).toBe("s.ma");
    expect(finalFrame(tape).completionMenu).toBeUndefined();
    expect(finalFrame(tape).to.code).toBe("s.match(re)");
    expect(finalFrame(tape).cursor!.col).toBe(11);
    expect(tape.soundEvents.map((e) => e.kind)).toEqual(["key", "autocomplete"]);
    expect(tape.durationSeconds).toBeCloseTo(0.92, 6);
  });

  it("defaults to the first item and rejects an empty list", () => {
    const tape = createCodeTape("x.").autocomplete(items);
    expect(finalFrame(tape).to.code).toBe("x.map");
    expect(() => createCodeTape("").autocomplete([])).toThrow(RangeError);
  });
});

describe("tape morph", () => {
  const before = "function add(a, b) {\n  return a + b;\n}";
  const after = "function add(a: number, b: number) {\n  return a + b;\n}";

  it("emits a spring transition that matches code.steps()", () => {
    const tape = createCodeTape(before).morph(after, { transition: "1s", hold: "500ms", focus: 1 });
    expect(tape.durationSeconds).toBe(1.5);
    const reference = createCodeSteps([{ code: before, hold: 0 }, { code: after, transition: "1s", hold: 0 }]);
    for (const seconds of [0.1, 0.35, 0.8]) {
      const frame = tape.sample(seconds);
      expect(frame.from.code).toBe(before);
      expect(frame.to.code).toBe(after);
      expect(frame.progress).toBe(reference.sample(seconds).progress);
      expect(frame.cursor!.visible).toBe(false);
    }
    expect(tape.sample(0).progress).toBe(0);
    const rest = tape.sample(1.2);
    expect(rest.from).toBe(rest.to);
    expect(rest.progress).toBe(1);
    expect(rest.to.focusLines).toEqual([1]);
    expect(rest.to.transitionSeconds).toBe(1);
    expect(rest.to.holdSeconds).toBe(0.5);
  });

  it("defaults to 0.9s, updates the buffer, and can be undone", () => {
    const tape = createCodeTape(before).morph(after, { title: "b.ts" });
    expect(tape.durationSeconds).toBe(0.9);
    expect(tape.type("\n").sample(tape.durationSeconds).title).toBe("b.ts");
    const undone = createCodeTape(before, { vim: true }).morph(after).vim("u");
    expect(finalFrame(undone).to.code).toBe(before);
  });

  it("lays out mid-transition and at rest", () => {
    const tape = createCodeTape(before).morph(after);
    expect(() => layoutCode(tape.sample(0.4), { width: 900 })).not.toThrow();
    expect(() => layoutCode(finalFrame(tape), { width: 900 })).not.toThrow();
  });
});

describe("tape trace, marks and resolve", () => {
  const build = () =>
    createCodeTape<{ n: number }>("let lo = 0;\nlet hi = 9;\nlet mid = 4;", { seed: 3 })
      .mark("start", "Start")
      .trace({ focus: "1-2", activeLine: 1, values: { lo: 0 }, hold: "1s" })
      .trace({ activeLine: 3, values: { mid: 4 }, hold: "1s" })
      .mark("typing")
      .type(" // ok")
      .hold("1s");

  it("updates trace overlays and clears them explicitly", () => {
    const tape = build();
    expect(tape.sample(0.5)).toMatchObject({ activeLine: 1, values: { lo: 0 } });
    expect(tape.sample(0.5).to.focusLines).toEqual([1, 2]);
    expect(tape.sample(1.5)).toMatchObject({ activeLine: 3, values: { mid: 4 } });
    tape.trace({ focus: [], activeLine: 0, values: {} });
    const cleared = finalFrame(tape);
    expect(cleared.activeLine).toBeUndefined();
    expect(cleared.values).toBeUndefined();
    expect(cleared.to.focusLines).toEqual([]);
  });

  it("supports folds, annotations and palette", () => {
    const tape = createCodeTape("a\nb\nc").trace({
      folds: [{ id: "f", startLine: 2, endLine: 3 }],
      annotations: [{ kind: "error", line: 1, text: "no" }],
      palette: { a: "#fff" },
    });
    const frame = tape.sample(0);
    expect(frame.to.folds[0]).toMatchObject({ id: "f", open: 0 });
    expect(frame.to.annotations).toHaveLength(1);
    expect(frame.to.palette).toEqual({ a: "#fff" });
  });

  it("resolves exact phases, markers and cues", () => {
    const tape = build();
    const result = tape.resolve();
    expect(result.duration).toBe(`${tape.durationSeconds}s`);
    expect(Object.keys(result.phases)).toEqual(["trace-1", "trace-2", "type-3"]);
    const total = Object.values(result.phases).reduce((sum, phase) => sum + Number.parseFloat(phase), 0);
    expect(total).toBeCloseTo(tape.durationSeconds, 5);
    expect(result.markers).toEqual([
      { id: "start", at: 0, label: "Start" },
      { id: "typing", at: 2 },
    ]);
    for (const cue of result.cues) {
      expect(cue.still as number).toBeGreaterThanOrEqual(cue.start as number);
      expect(cue.still as number).toBeLessThanOrEqual(cue.end as number);
    }
    expect(result.audio).toBeUndefined();
    expect(() => tape.mark("start")).toThrow(/DUPLICATE_STEP_ID/);
  });

  it("bakes audio only when asked and a baker is supplied", () => {
    const calls: unknown[] = [];
    const baker = (events: readonly KeystrokeSoundEvent[], seconds: number, options?: object): CodeAudioClip => {
      calls.push([events.length, seconds, options]);
      return { id: "keys", showInTimeline: false, src: "data:audio/wav;base64,", role: "sfx" };
    };
    const tape = createCodeTape("", {}, undefined, baker).type("ab");
    expect(tape.resolve().audio).toBeUndefined();
    expect(tape.resolve({ audio: true }).audio!.id).toBe("keys");
    tape.resolve({ audio: { profile: "topre" } });
    expect(calls).toEqual([
      [2, tape.durationSeconds, undefined],
      [2, tape.durationSeconds, { profile: "topre" }],
    ]);
    expect(createCodeTape("").type("a").resolve({ audio: true }).audio).toBeUndefined();
  });

  it("addresses steps by index, fraction and id", () => {
    const tape = build();
    expect(tape.steps.map((s) => s.id)).toEqual(["trace-1", "trace-2", "type-3"]);
    expect(tape.sample({ step: "trace-1" }).activeLine).toBe(1);
    expect(tape.sample({ step: 2 }).to.code.endsWith("// ok")).toBe(true);
    const between = tape.sample({ step: 1.25 });
    expect([between.from.id, between.to.id, between.progress]).toEqual(["trace-2", "type-3", 0.25]);
    expect(() => tape.sample({ step: "nope" })).toThrow(/UNKNOWN_STEP_ID/);
    expect(() => tape.sample(Number.NaN)).toThrow(/INVALID_DURATION/);
  });

  it("samples an empty tape", () => {
    const tape = createCodeTape("x");
    expect(tape.durationSeconds).toBe(0);
    expect(tape.sample(5).to.code).toBe("x");
    expect(tape.steps).toHaveLength(1);
  });

  it("rejects invalid numeric editor inputs before changing the tape", () => {
    const tape = createCodeTape("example");
    expect(() => tape.backspace(Infinity)).toThrow(/backspace count/);
    expect(() => tape.moveTo(1, NaN)).toThrow(/moveTo\(\)/);
    expect(() => tape.autocomplete([{ label: "example" }], { pick: NaN })).toThrow(/autocomplete\(\)/);
    expect(() => tape.autocomplete([{ label: "example" }], { replaceChars: NaN })).toThrow(/autocomplete\(\)/);
    expect(() => createCodeTape("", { keyframeInterval: Infinity })).toThrow(/keyframeInterval/);
    expect(() => createCodeTape("", { cursor: { line: NaN, col: 0 } })).toThrow(/cursor/);
    expect(tape.durationSeconds).toBe(0);
    expect(tape.sample(0).to.code).toBe("example");
  });

  it("recompiles after further builder calls", () => {
    const tape = createCodeTape("").type("a");
    expect(finalFrame(tape).to.code).toBe("a");
    tape.type("b");
    expect(finalFrame(tape).to.code).toBe("ab");
    expect(tape.soundEvents).toHaveLength(2);
  });
});

describe("tape scrubbing determinism", () => {
  const build = (keyframeInterval?: number) =>
    createCodeTape("struct Pool {\n  free: Vec<u8>,\n}", {
      vim: true,
      seed: 42,
      title: "src/alloc.rs",
      lang: "rust",
      ...(keyframeInterval !== undefined ? { keyframeInterval } : {}),
    })
      .vim("Go")
      .type("impl Pool { fn take(&self) {} }", { typoRate: 0.15, wpm: 140 })
      .vim('<Esc>0wciwArena<Esc>Vkd:w<CR>')
      .autocomplete([{ label: "alloc" }, { label: "free" }], { pick: 1 })
      .morph("struct Arena;\n", { transition: "600ms", hold: "200ms" })
      .trace({ activeLine: 1, hold: "300ms" })
      .vim("uggVG");

  it("is identical forward, backward, shuffled and across keyframe intervals", () => {
    const tape = build();
    const times = Array.from({ length: 241 }, (_, i) => (tape.durationSeconds * i) / 240);
    const forward = times.map((t) => tape.sample(t));
    const backward = [...times].reverse().map((t) => tape.sample(t)).reverse();
    expect(backward).toEqual(forward);
    for (const interval of [1, 3, 10_000]) {
      const other = build(interval);
      expect(other.durationSeconds).toBe(tape.durationSeconds);
      for (let i = 240; i >= 0; i -= 7) expect(other.sample(times[i]!)).toEqual(forward[i]);
    }
  });

  it("clamps out-of-range times and never mutates returned frames", () => {
    const tape = build();
    expect(tape.sample(-1)).toEqual(tape.sample(0));
    expect(tape.sample(1e6)).toEqual(finalFrame(tape));
    expect(Object.isFrozen(tape.sample(1))).toBe(true);
    expect(Object.isFrozen(tape.soundEvents)).toBe(true);
  });

  it("emits ordered sound events of several kinds", () => {
    const tape = build();
    const times = tape.soundEvents.map((e) => e.timeSeconds);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    const kinds = new Set(tape.soundEvents.map((e) => e.kind));
    for (const kind of ["key", "space", "enter", "backspace", "escape", "mode", "autocomplete"] as const) {
      expect(kinds).toContain(kind);
    }
    expect(tape.soundEvents.every((e) => typeof e.key === "string")).toBe(true);
  });
});
