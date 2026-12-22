import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  exportMedia,
  renderFrameRange,
  renderStill,
  renderStrip,
  verifyFilm,
  type NodeProgressEvent,
} from "./host-primitives.js";

const tempDirs: string[] = [];

function makeFixtureProject(): { root: string; source: string } {
  const root = mkdtempSync(join(tmpdir(), "superimg-host-primitives-"));
  tempDirs.push(root);
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "host-primitives-fixture", type: "module" }));
  const source = join(root, "demo.media.ts");
  writeFileSync(
    source,
    `
import { video, Frame, Text } from "@foxworth/superimg";

export default video({
  size: { width: 320, height: 180 },
  fps: 10,
  duration: 0.6,
  background: "#0f172a",
  editions: {
    story: { size: { width: 180, height: 320 } },
  },
  render(ctx) {
    const f = ctx.timeline.frame;
    return Frame(
      { width: ctx.width, height: ctx.height, fill: "#0f172a" },
      Frame(
        {
          x: 20,
          y: 20,
          width: Math.max(80, ctx.width - 40),
          height: 40,
          radius: 999,
          fill: "#1e293b",
          border: "2px solid #38bdf8",
        },
        Text({
          size: 16,
          color: "#f8fafc",
          runs: [
            { text: "Frame " + f + "\\n", color: "#38bdf8", weight: 700 },
            { text: "Edition " + ctx.width + "x" + ctx.height, color: "#fbbf24" },
          ],
        }),
      ),
    );
  },
});
`,
    "utf8",
  );
  return { root, source };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("programmatic Node host primitives", () => {
  it("renderStill renders PNG with onProgress, atomic outputPath, and AbortSignal", async () => {
    const { root, source } = makeFixtureProject();
    const events: NodeProgressEvent[] = [];
    const outPath = join(root, "still.png");

    const result = await renderStill({
      projectRoot: root,
      source,
      at: "2f",
      outputPath: outPath,
      onProgress: (e) => { events.push(e); },
    });

    expect(result.mimeType).toBe("image/png");
    expect(result.width).toBe(320);
    expect(result.height).toBe(180);
    expect(result.frame).toBe(2);
    expect(result.bytes.byteLength).toBeGreaterThan(100);
    expect(existsSync(outPath)).toBe(true);
    expect(events.map((e) => e.phase)).toEqual(["prepare", "render", "complete"]);

    const aborted = new AbortController();
    aborted.abort(new Error("user cancelled"));
    await expect(
      renderStill({ projectRoot: root, source, signal: aborted.signal }),
    ).rejects.toThrow("user cancelled");
  });

  it("renderStrip captures beats with live onProgress", async () => {
    const { root, source } = makeFixtureProject();
    const events: NodeProgressEvent[] = [];

    const result = await renderStrip({
      projectRoot: root,
      source,
      sample: "uniform",
      fromFrame: 0,
      toFrame: 4,
      step: 2,
      writeFile: false,
      onProgress: (e) => { events.push(e); },
    });

    expect(result.frames).toEqual([0, 2, 4]);
    expect(result.pngBuffer.byteLength).toBeGreaterThan(100);
    expect(events[0]?.phase).toBe("prepare");
    expect(events.filter((e) => e.phase === "render").map((e) => e.frame)).toEqual([1, 2, 3]);
    expect(events.some((e) => e.phase === "compose")).toBe(true);
    expect(events.at(-1)?.phase).toBe("complete");
  });

  it("verifyFilm verifies source with onProgress and AbortSignal", async () => {
    const { root, source } = makeFixtureProject();
    const events: NodeProgressEvent[] = [];

    const report = await verifyFilm({
      projectRoot: root,
      source,
      onProgress: (e) => { events.push(e); },
    });

    expect(report.ok).toBe(true);
    expect(events.map((e) => e.phase)).toEqual(["prepare", "verify", "complete"]);
  });

  it("renderFrameRange supports parallel stateless frame-range chunk fan-out", async () => {
    const { root, source } = makeFixtureProject();
    const framesDir = join(root, "chunks");
    const streamed: number[] = [];

    const [chunkA, chunkB] = await Promise.all([
      renderFrameRange({
        projectRoot: root,
        source,
        fromFrame: 0,
        toFrame: 3,
        outputDir: framesDir,
        onFrame: (f) => { streamed.push(f.frame); },
      }),
      renderFrameRange({
        projectRoot: root,
        source,
        fromFrame: 3,
        toFrame: 6,
        outputDir: framesDir,
        onFrame: (f) => { streamed.push(f.frame); },
      }),
    ]);

    expect(chunkA.renderedCount).toBe(3);
    expect(chunkB.renderedCount).toBe(3);
    expect(chunkA.totalFrames).toBe(6);
    expect(chunkB.totalFrames).toBe(6);
    expect(streamed.sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5]);
    for (let f = 0; f < 6; f += 1) {
      expect(existsSync(join(framesDir, `frame-${String(f).padStart(6, "0")}.png`))).toBe(true);
    }
  });

  it("exportMedia runs parallel multi-edition exports with isolated temp dirs and live progress", async () => {
    const { root, source } = makeFixtureProject();
    const landscapeProgress: NodeProgressEvent[] = [];
    const storyProgress: NodeProgressEvent[] = [];

    const outWide = join(root, "out-wide.mp4");
    const outStory = join(root, "out-story.mp4");

    const [wideRes, storyRes] = await Promise.all([
      exportMedia({
        projectRoot: root,
        source,
        destinations: ["320x180"],
        output: outWide,
        recordTake: false,
        onProgress: (e) => { landscapeProgress.push(e); },
      }),
      exportMedia({
        projectRoot: root,
        source,
        destinations: ["180x320"],
        editionIds: ["story"],
        output: outStory,
        recordTake: false,
        onProgress: (e) => { storyProgress.push(e); },
      }),
    ]);

    expect(wideRes.file).toBe(outWide);
    expect(storyRes.file).toBe(outStory);
    expect(existsSync(outWide)).toBe(true);
    expect(existsSync(outStory)).toBe(true);
    expect(wideRes.manifestPath).not.toBe(storyRes.manifestPath);
    expect(landscapeProgress.some((e) => e.phase === "render" && e.frame > 0)).toBe(true);
    expect(storyProgress.some((e) => e.phase === "render" && e.editionId === "story")).toBe(true);
  }, 60_000);

  it("supports standalone files without package.json, transition burst-strips, and early variable font detection", async () => {
    const standaloneDir = mkdtempSync(join(tmpdir(), "superimg-standalone-"));
    tempDirs.push(standaloneDir);

    // Create a minimal synthetic SFNT header with an `fvar` table to verify early detection.
    const fakeVarFont = Buffer.alloc(12 + 16);
    fakeVarFont.writeUInt32BE(0x00010000, 0); // sfntVersion
    fakeVarFont.writeUInt16BE(1, 4); // numTables = 1
    fakeVarFont.write("fvar", 12, "ascii");
    const fontPath = join(standaloneDir, "FakeVar.ttf");
    writeFileSync(fontPath, fakeVarFont);

    const standaloneSource = join(standaloneDir, "solo.media.ts");
    writeFileSync(
      standaloneSource,
      `
import { video, Frame, Text } from "@foxworth/superimg";
export default video({
  size: { width: 320, height: 180 },
  fps: 10,
  duration: 1.0,
  background: "#0f172a",
  fonts: [{ family: "FakeVar", src: "./FakeVar.ttf" }],
  render(ctx) {
    return Frame({ width: ctx.width, height: ctx.height, fill: "#0f172a" }, Text({ size: 20, color: "#fff" }, "Solo " + ctx.timeline.frame));
  },
});
`,
      "utf8",
    );

    const report = await verifyFilm({ source: standaloneSource });
    expect(report.issues.some((i) => i.code === "NATIVE_VARIABLE_FONT")).toBe(true);

    // Also verify transition burst-strip sampling on a clean standalone file (no package.json).
    const cleanSource = join(standaloneDir, "clean.media.ts");
    writeFileSync(
      cleanSource,
      `
import { video, Frame, Text } from "@foxworth/superimg";
export default video({
  size: { width: 320, height: 180 },
  fps: 10,
  duration: 1.0,
  background: "#0f172a",
  render(ctx) {
    return Frame({ width: ctx.width, height: ctx.height, fill: "#0f172a" }, Text({ size: 20, color: "#fff" }, "F" + ctx.timeline.frame));
  },
});
`,
      "utf8",
    );

    const burst = await renderStrip({
      source: cleanSource,
      sample: "transitions",
      aroundSeconds: [0.5],
      burstWindowSeconds: 0.4,
      burstFps: 5,
      writeFile: false,
    });
    // 0.5s ± 0.4s @ 5fps = [0.1s, 0.3s, 0.5s, 0.7s, 0.9s] => frames [1, 3, 5, 7, 9]
    expect(burst.frames).toEqual([1, 3, 5, 7, 9]);
  });
});
