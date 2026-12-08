import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { analyzeColdReadFrame, renderQaStrip, selectSemanticStripBeats } from "./qa-strip.js";

describe("Visual QA strip and cold-read frame checks", () => {
  it("selects cold-read f:0 plus semantic cues from resolve().cues using still or midpoint", () => {
    const beats = selectSemanticStripBeats({
      clock: { fps: 30, duration: 10, totalFrames: 300 },
      cues: [
        { id: "shot-1", kind: "shot", start: 0, end: 4, still: 1.5 },
        { id: "line-1", kind: "speech", start: 4, end: 8, who: "sunday" },
      ],
    });
    expect(beats.map((b) => ({ frame: b.frame, kind: b.kind }))).toEqual([
      { frame: 0, kind: "cold-read" },
      { frame: 45, kind: "cue" },
      { frame: 180, kind: "cue" },
    ]);
    expect(beats[2]!.label).toContain("line-1");
    expect(beats[2]!.label).toContain("sunday");
  });

  it("flags blank solid opener frames and passes high-contrast cold-read frames", async () => {
    const blankPng = await sharp({
      create: { width: 360, height: 640, channels: 4, background: { r: 16, g: 18, b: 24, alpha: 1 } },
    }).png().toBuffer();
    const blankResult = await analyzeColdReadFrame(blankPng, 0);
    expect(blankResult.findings.some((f) => f.code === "COLD_READ_BLANK_OPEN")).toBe(true);

    const highContrastSvg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="640"><rect width="360" height="640" fill="#101420"/><circle cx="180" cy="320" r="110" fill="#f8fafc"/><rect x="90" y="470" width="180" height="60" fill="#fbbf24"/></svg>`,
    );
    const contrastPng = await sharp(highContrastSvg).png().toBuffer();
    const contrastResult = await analyzeColdReadFrame(contrastPng, 0);
    expect(contrastResult.findings).toEqual([]);
    expect(contrastResult.dynamicRange).toBeGreaterThan(150);

    const strip = await renderQaStrip({
      canvas: { width: 360, height: 640 },
      beats: [{ beat: { frame: 0, seconds: 0, label: "cold-read", kind: "cold-read" }, png: contrastPng }],
      options: { primaryWidth: 360, thumbWidth: 180, greyscale: true, safeArea: { left: 20, top: 60, right: 20, bottom: 100 } },
    });
    expect(strip.png.byteLength).toBeGreaterThan(500);
    expect(strip.width).toBeGreaterThan(360 + 180);
  });
});
