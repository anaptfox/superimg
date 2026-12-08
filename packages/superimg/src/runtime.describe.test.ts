import { expect, it } from "vitest";
import { image, collection, video, Text, googleFont } from "./index.js";
import { sequence } from "./index.compose.js";
import { describeMedia } from "./runtime.describe.js";
import { fontStylesheetLinks } from "./index.inspection.js";

it("describes authored values without running providers or projecting programs", () => {
  let calls = 0;
  const media = image({
    size: { width: 100, height: 50 },
    sample: { id: "x", title: "Hello" },
    fonts: [googleFont("Inter:wght@400;700")],
    render: () => {
      throw new Error("rendered");
    },
  });
  const value = collection({ entries: () => { calls++; return [{ id: "x", title: "Hello" }]; }, media });
  const described = describeMedia(value);
  expect(described).toMatchObject({
    kind: "collection",
    canvas: { width: 100, height: 50 },
    fonts: ["Inter:wght@400;700"],
    sample: { id: "x", title: "Hello" },
  });
  expect("temporal" in described ? described.temporal : undefined).toBeUndefined();
  expect(describeMedia(sequence([{ id: "a", content: media }]))).toEqual({ kind: "program", operation: "sequence" });
  expect(calls).toBe(0);
});

it("exposes temporal mode, fonts, sample, and fontStylesheetLinks", () => {
  const media = video({
    duration: "4s",
    fps: 30,
    temporal: "loop",
    sample: { heading: "Looping" },
    fonts: [
      googleFont("IBM+Plex+Sans:wght@400;600"),
      googleFont("IBM+Plex+Sans:wght@400;600"),
      { family: "Custom", src: "https://cdn.example.com/custom.woff2", weight: 500 },
    ],
    editions: {
      square: { size: { width: 1080, height: 1080 } },
    },
    render: () => Text({}, "ok"),
  });

  const info = describeMedia(media);
  expect(info).toMatchObject({
    kind: "media",
    temporal: "loop",
    fonts: ["IBM+Plex+Sans:wght@400;600", "IBM+Plex+Sans:wght@400;600"],
    sample: { heading: "Looping" },
    editions: [{ id: "square", width: 1080, height: 1080 }],
  });
  if (info.kind === "media") {
    expect(info.fontCss).toHaveLength(1);
    expect(info.fontCss[0]).toContain("https://cdn.example.com/custom.woff2");
  }

  const expected = ["https://fonts.googleapis.com/css2?family=IBM%2BPlex%2BSans%3Awght%40400%3B600&display=swap"];
  expect(fontStylesheetLinks(media)).toEqual(expected);
  expect(fontStylesheetLinks(info)).toEqual(expected);
  expect(fontStylesheetLinks([googleFont("IBM+Plex+Sans:wght@400;600")])).toEqual(expected);
});

it("probes phases only on request, supports edge stdlib inside probe, and reports the runtime clock", () => {
  let renders = 0;
  const media = video({
    duration: "2s",
    fps: 25,
    render(ctx) {
      renders++;
      const _x = ctx.std.math.clamp(0.5, 0, 1);
      ctx.director({ intro: "25%", hold: "75%" });
      return Text({}, `hello ${_x}`);
    },
  });
  expect(describeMedia(media)).toMatchObject({
    clock: { fps: 25, totalFrames: 50, durationSeconds: 2 },
    temporal: "once",
  });
  expect(renders).toBe(0);
  expect(describeMedia(media, { probePhases: true })).toMatchObject({
    phases: [{ name: "intro", startSeconds: 0, endSeconds: 0.5 }, { name: "hold", startSeconds: 0.5, endSeconds: 2 }],
  });
  expect(renders).toBe(1);
});
