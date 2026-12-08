import { describe, expect, it } from "vitest";
import { createTerminalBuffer, parseAnsiLines } from "./ansi.js";
import { createTerminalTape, highlightShellCommand, parseAsciinemaCast } from "./tape.js";
import { layoutTerminal, Terminal } from "./layout.js";
import { resolveTheme } from "../themes.js";
import { lowerSvg } from "../../tree/lower-svg.js";
import { layoutTree } from "../../tree/layout.js";
import type { StructuredCodeProps } from "../../tree/structured-code.js";

describe("terminal ANSI parser", () => {
  it("parses 16-color, 256-color, truecolor, bold, dim, italic, and inverse SGR", () => {
    const lines = parseAnsiLines(
      "\x1b[1;31merr\x1b[0m \x1b[38;5;208morange\x1b[0m \x1b[38;2;10;20;30mrgb\x1b[0m \x1b[2;3;7minv\x1b[0m",
    );
    const spans = lines[0]!.spans;
    expect(spans[0]).toMatchObject({ text: "err", bold: true });
    expect(spans[0]?.fg).toBeDefined();
    expect(spans.find((s) => s.text === "orange")?.fg).toBe("#ff8700");
    expect(spans.find((s) => s.text === "rgb")?.fg).toBe("#0a141e");
    expect(spans.find((s) => s.text === "inv")).toMatchObject({ dim: true, italic: true, inverse: true });
  });

  it("handles carriage-return overwrite and CSI line/screen erase", () => {
    const buf = createTerminalBuffer();
    buf.write("⠋ Building...\r✓ Built!     \nnext\x1b[2K");
    const out = buf.lines().map((l) => l.spans.map((s) => s.text).join(""));
    expect(out[0]?.trim()).toBe("✓ Built!");
    expect(out[1]).toBe("");
    buf.write("\x1b[2Jfresh");
    expect(buf.lines().map((l) => l.spans.map((s) => s.text).join(""))).toEqual(["fresh"]);
  });

  it("supports snapshot/restore without mutating saved state", () => {
    const buf = createTerminalBuffer();
    buf.write("hello");
    const snap = buf.snapshot();
    buf.write(" world\nline2");
    buf.restore(snap);
    expect(buf.lines().map((l) => l.spans.map((s) => s.text).join(""))).toEqual(["hello"]);
  });
});

describe("terminal.tape() & terminal.fromCast()", () => {
  it("renders prompt, shell syntax highlighting, spinner animation, progress bar, and deterministic scrubbing", () => {
    const tape = createTerminalTape({ prompt: "❯ ", theme: "rose-pine", seed: 7 })
      .run("cargo bench --bench alloc", {
        spinner: { text: "Benchmarking", duration: "0.6s" },
        output: ["\x1b[32m✓\x1b[0m alloc/arena [4.1 ns]"],
      })
      .mark("bench-done", "Bench finished")
      .hold("0.5s");

    const res = tape.resolve();
    expect(res.markers).toHaveLength(1);
    expect(res.markers[0]?.id).toBe("bench-done");
    expect(res.cues).toHaveLength(1);
    expect(tape.durationSeconds).toBeGreaterThan(1);

    // Mid-spinner frame vs settled frame
    const mid = tape.sample(tape.durationSeconds * 0.55);
    const end = tape.sample(tape.durationSeconds);
    const end2 = tape.sample(tape.durationSeconds);
    expect(end).toEqual(end2);
    // Backward scrub produces exact same frame
    expect(tape.sample(tape.durationSeconds * 0.55)).toEqual(mid);
    const endText = end.lines.map((l) => l.spans.map((s) => s.text).join("")).join("\n");
    expect(endText).toContain("❯ cargo bench --bench alloc");
    expect(endText).toContain("✓ Benchmarking");
    expect(endText).toContain("✓ alloc/arena [4.1 ns]");
  });

  it("highlights shell command parts distinctly", () => {
    const spans = highlightShellCommand('git commit -m "ship it" | grep $USER', resolveTheme("tokyo-night"));
    expect(spans.find((s) => s.text === "git")?.bold).toBe(true);
    expect(spans.find((s) => s.text === "-m")?.fg).toBe(resolveTheme("tokyo-night").tokens.keyword);
    expect(spans.find((s) => s.text === '"ship it"')?.fg).toBe(resolveTheme("tokyo-night").tokens.string);
    expect(spans.find((s) => s.text === "$USER")?.fg).toBe(resolveTheme("tokyo-night").tokens.variable);
  });

  it("parses asciinema v2 with maxIdle cap and keyframe random-access scrubbing", () => {
    const cast = [
      JSON.stringify({ version: 2, width: 80, height: 24, title: "demo" }),
      JSON.stringify([0.0, "o", "$ echo hi\r\n"]),
      JSON.stringify([0.2, "o", "hi\r\n"]),
      JSON.stringify([10.2, "o", "after long pause\r\n"]),
    ].join("\n");
    const tl = parseAsciinemaCast(cast, { maxIdle: 1.0, keyframeInterval: 1 });
    expect(tl.durationSeconds).toBeCloseTo(1.2, 4);
    expect(tl.title).toBe("demo");
    const early = tl.sample(0.25);
    const late = tl.sample(1.2);
    expect(early.lines.map((l) => l.spans.map((s) => s.text).join("")).join("\n")).not.toContain("after long pause");
    expect(late.lines.map((l) => l.spans.map((s) => s.text).join("")).join("\n")).toContain("after long pause");
    expect(tl.sample(0.25)).toEqual(early);
  });
});

describe("layoutTerminal() & Terminal()", () => {
  it("drops C0/C1 controls, ESC (B, DCS payloads, CSI intermediates, private/malformed SGR, and supports colon SGR + 8-col tabs", () => {
    const bel = parseAnsiLines("a\x07b\x0cc")[0]!.spans.map((s) => s.text).join("");
    expect(bel).toBe("abc");

    const sgr0 = parseAnsiLines("a\x1b(B\x1b[mb")[0]!.spans.map((s) => s.text).join("");
    expect(sgr0).toBe("ab");

    const dcs = parseAnsiLines("ok\x1bP1$r0m\x1b\\!").map((l) => l.spans.map((s) => s.text).join("")).join("");
    expect(dcs).toBe("ok!");

    const csiInter = parseAnsiLines("x\x1b[!py")[0]!.spans.map((s) => s.text).join("");
    expect(csiInter).toBe("xy");

    const privateSgr = parseAnsiLines("\x1b[>4;2mplain")[0]!.spans[0]!;
    expect(privateSgr.text).toBe("plain");
    expect(privateSgr.dim).toBeUndefined();
    expect(privateSgr.underline).toBeUndefined();

    const truncSgr = parseAnsiLines("\x1b[38;2;255mplain")[0]!.spans[0]!;
    expect(truncSgr.dim).toBeUndefined();

    const colonSgr = parseAnsiLines("\x1b[38:2::255:0:128mpink")[0]!.spans[0]!;
    expect(colonSgr).toMatchObject({ text: "pink", fg: "#ff0080" });

    const tab = parseAnsiLines("a\tb")[0]!.spans.map((s) => s.text).join("");
    expect(tab).toBe("a       b");
  });

  it("supports asciinema v3 relative timestamps and headerless casts", () => {
    const v3 = [
      JSON.stringify({ version: 3, term: { cols: 80, rows: 24 }, title: "v3-demo" }),
      JSON.stringify([0.2, "o", "one\r\n"]),
      JSON.stringify([0.3, "o", "two\r\n"]),
    ].join("\n");
    const tl3 = parseAsciinemaCast(v3);
    expect(tl3.title).toBe("v3-demo");
    expect(tl3.durationSeconds).toBeCloseTo(0.5, 4);
    expect(tl3.sample(0.25).lines[0]!.spans.map((s) => s.text).join("")).toBe("one");

    const headerless = [
      JSON.stringify([0.1, "o", "first\r\n"]),
      JSON.stringify([0.4, "o", "second\r\n"]),
    ].join("\n");
    const tlH = parseAsciinemaCast(headerless);
    expect(tlH.sample(0.15).lines[0]!.spans.map((s) => s.text).join("")).toBe("first");
  });

  it("emits StructuredCodeProps with unitless lineHeight, geometric paths (box + braille + checkmarks), scrollback culling, and valid SVG XML", () => {
    const lines = ["┌──┐", "│ok│", "└──┘", "⠋ ✓ ✗", "line5", "line6"].join("\n");
    const view = layoutTerminal(
      { text: lines, theme: "catppuccin-mocha" },
      { id: "t1", width: 420, height: 140, fontSize: 18, lineHeight: 1.4, chrome: false },
    );
    expect(view.artwork.type).toBe("Code");
    const props = view.artwork.props as unknown as StructuredCodeProps;
    expect(props.lineHeight).toBe(1.4);
    expect(props.ligatures).toBe(false);
    expect(props.camera?.y).toBeLessThan(0); // scrolled down to show latest lines
    expect(props.paths && props.paths.length).toBeGreaterThan(0);
    // Visible box-drawing row (line 3: └──┘) has glyphs replaced by spaces so they don't double-paint
    const bottomBoxRow = props.lines?.find((l) => l.lineNumber === 3);
    expect(bottomBoxRow?.runs.map((r) => r.text).join("").trim()).toBe("");
    // Braille spinner + check/cross marks on line 4 also lower to crisp geometric paths
    const statusRow = props.lines?.find((l) => l.lineNumber === 4);
    expect(statusRow?.runs.map((r) => r.text).join("").trim()).toBe("");
    expect(view.cell(1, 1)?.width).toBeCloseTo(view.cellWidth, 3);

    // SVG output must strip any control characters and stay valid XML
    const ctrlView = layoutTerminal({ text: "ok\x07\x0cbell" }, { id: "t2", width: 320, height: 80, chrome: false });
    const laidOut = layoutTree(ctrlView.artwork, { width: 320, height: 80 });
    const svg = lowerSvg(laidOut, { width: 320, height: 80 });
    expect(svg).not.toMatch(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/);
  });

  it("samples TerminalTimeline directly inside Terminal()", () => {
    const tape = createTerminalTape({ prompt: "$ " }).run("echo ok", "ok");
    const node = Terminal({ source: tape, at: tape.durationSeconds, width: 500, height: 220, chrome: "window" });
    expect(node.type).toBe("Frame");
  });
});
