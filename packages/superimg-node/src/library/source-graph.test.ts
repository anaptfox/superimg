import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { hashSourceGraph, hashSourceGraphDetailed } from "./source-graph.js";

describe("hashSourceGraph", () => {
  it("hashes entry and transitive local imports deterministically and detects leaf edits", async () => {
    const dir = mkdtempSync(join(tmpdir(), "superimg-source-graph-"));
    try {
      mkdirSync(join(dir, "shared"), { recursive: true });
      writeFileSync(join(dir, "shared/theme.ts"), 'export const ACCENT = "#111111";\n');
      writeFileSync(join(dir, "shared/helper.ts"), 'import { ACCENT } from "./theme.js";\nexport const color = () => ACCENT;\n');
      writeFileSync(
        join(dir, "card.media.ts"),
        'import { image, Fill } from "@foxworth/superimg";\nimport { color } from "./shared/helper";\nexport default image({ render: () => Fill({ color: color() }) });\n',
      );
      writeFileSync(
        join(dir, "unrelated.media.ts"),
        'import { image, Fill } from "@foxworth/superimg";\nexport default image({ render: () => Fill({ color: "#fff" }) });\n',
      );

      const first = await hashSourceGraph(dir, ["card.media.ts", "unrelated.media.ts"]);
      const detailed = await hashSourceGraphDetailed(dir, ["card.media.ts"]);
      expect(first["card.media.ts"]).toMatch(/^sha256:[a-f0-9]{64}$/);
      expect(detailed.get("card.media.ts")?.files).toEqual([
        "card.media.ts",
        "shared/helper.ts",
        "shared/theme.ts",
      ]);

      // Edit transitive dependency: card hash changes, unrelated hash stays identical.
      writeFileSync(join(dir, "shared/theme.ts"), 'export const ACCENT = "#222222";\n');
      const second = await hashSourceGraph(dir, ["card.media.ts", "unrelated.media.ts"]);
      expect(second["card.media.ts"]).not.toBe(first["card.media.ts"]);
      expect(second["unrelated.media.ts"]).toBe(first["unrelated.media.ts"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("hashes snippet bytes without walking the imports inside displayed text", async () => {
    const dir = mkdtempSync(join(tmpdir(), "superimg-source-graph-"));
    try {
      writeFileSync(join(dir, "card.media.ts"), 'import snippet from "./snippet.ts?superimg-code&theme=nord"; export default snippet;');
      writeFileSync(join(dir, "snippet.ts"), 'import "./ignored.ts";');
      writeFileSync(join(dir, "ignored.ts"), "export const ignored = true;");
      const graph = async () => (await hashSourceGraphDetailed(dir, ["card.media.ts"])).get("card.media.ts")!;
      const first = await graph();
      expect(first.files).toEqual(["card.media.ts", "snippet.ts"]);
      writeFileSync(join(dir, "ignored.ts"), "export const ignored = false;");
      expect(await graph()).toEqual(first);
      writeFileSync(join(dir, "snippet.ts"), 'import "./changed.ts";');
      expect((await graph()).graphHash).not.toBe(first.graphHash);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("disables graph caching when the snippet uses installed Twoslash", async () => {
    const dir = mkdtempSync(join(tmpdir(), "superimg-source-graph-"));
    try {
      writeFileSync(join(dir, "card.media.ts"), 'export { default } from "./snippet.ts?twoslash";');
      writeFileSync(join(dir, "snippet.ts"), "const n = 2;");
      const graph = async () => (await hashSourceGraphDetailed(dir, ["card.media.ts"])).get("card.media.ts")!;
      expect((await graph()).cacheable).toBeUndefined();
      const packagePath = join(dir, "node_modules", "twoslash");
      mkdirSync(packagePath, { recursive: true });
      writeFileSync(join(packagePath, "package.json"), '{"name":"twoslash", "version":"1.0.0", "main":"index.js"}');
      writeFileSync(join(packagePath, "index.js"), "exports.twoslasher = () => {};");
      expect(await graph()).toMatchObject({ cacheable: false, files: ["card.media.ts", "snippet.ts"] });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
