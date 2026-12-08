import { describe, expect, it } from "vitest";

import { code, layout, parseDirectives, tokenizeCode } from "./index.js";

describe("public code studio API", () => {
  it("uses the public lexer and returns one optional audio clip for a tape", () => {
    const tape = code.tape("const x = 0;", { vim: true, seed: 42 })
      .vim("f0ciw", { keyDelay: "0.1s" })
      .type("42")
      .vim("<Esc>", { keyDelay: "0.1s" })
      .hold("0.25s");

    const rest = tape.sample(tape.durationSeconds);
    expect(rest.to.code).toBe("const x = 42;");
    expect(rest.to.lines[0]?.tokens).toContainEqual({ text: "const", kind: "keyword" });
    expect(rest.vimMode).toBe("NORMAL");
    expect(layout(rest, { width: 540, height: 230, chrome: "nvim", hud: "keys" }).cursor).not.toBeNull();
    expect(tape.resolve().audio).toBeUndefined();
    expect(tape.resolve({ audio: true }).audio).toMatchObject({
      role: "sfx",
      showInTimeline: false,
      src: expect.stringMatching(/^data:audio\/wav;base64,UklGR/),
    });
  });

  it("preserves directive metadata from a pre-tokenized module", () => {
    const source = "// !focus\nconst answer = 42;\nconst other = 0;";
    const { code: stripped, annotations, ...directives } = parseDirectives(source, "ts");
    const raw = code.steps([{ code: source }]).steps[0];
    const prepared = code.steps([{ code: {
      kind: "highlighted-code",
      lines: tokenizeCode(stripped, "ts"),
      annotations,
      directives,
    } }]).steps[0];
    expect(raw?.focusLines).toEqual([1]);
    expect(prepared).toEqual(raw);
  });
});

describe("code and terminal scene parts", () => {
  it("preserves positioned code geometry and paints it without a foreignObject", async () => {
    const { Instance, Scene, visual, collectSceneSnapshots, resolveSceneTree } = await import("../tree/scene.js");
    const { lower } = await import("../tree/lower.js");
    const panel = layout("const needle = 2;\n// !concept[needle-concept:needle]\nneedle", {
      id: "panel", x: 30, y: 50, width: 400, height: 140, fontSize: 20, semanticHits: true,
    });
    const token = panel.token({ match: "needle", line: 1 })!;
    const of = visual({ id: "code", render: () => panel.toVisualFrame({ needle: token }) });
    const scene = Scene({ id: "demo", width: 600, height: 400 },
      Instance({ id: "editor", of, data: null, at: { x: 30, y: 50 } }),
    );

    const markup = lower(scene);
    expect(markup).not.toContain("foreignObject");
    expect(markup).toContain("needle");
    expect(markup).toContain("<text");
    expect(markup).toMatch(/data-si-node="needle-concept"[^>]+tabindex="0"/);
    expect(of.render({ data: null }).anchors?.needle).toMatchObject({
      x: token.x - 30 + token.width / 2,
      y: token.y - 50 + token.height / 2,
      baselineY: token.baselineY! - 50,
    });
    const anchored = collectSceneSnapshots(resolveSceneTree(scene))[0]?.instances[0]?.anchors.needle;
    expect(anchored?.x).toBeCloseTo(token.x + token.width / 2);
  });

  it("preserves local terminal cells when its authored placement is moved into a Scene", () => {
    const panel = layout({ text: "ready" }, { x: 40, y: 20, width: 300, height: 140 });
    const cell = panel.cell(0, 2)!;
    const part = panel.toVisualFrame({ signal: cell });
    expect(part.anchors?.signal).toMatchObject({ bounds: cell });
    expect(part.parts[0]?.content.type).toBe("VectorGroup");
  });
});
