import { describe, expect, it } from "vitest";
import { video, type ExportRenditionRequest, type MediaRuntimeCapabilities } from "@superimg/types";
import { Fill, Frame, Text } from "@superimg/stdlib/tree";
import { planMediaExport } from "../export/planner.js";
import { renderTemplateFrame } from "../rendering/render-frame.js";
import { getEdgeStdlib } from "../shared/stdlib-edge.js";
import { bindRuntimeApi } from "./bind.js";
import { createRuntime } from "./kernel.js";
import type { RuntimeAdapter } from "./adapter.js";
import { planOutputs, verify } from "./outputs.js";

const media = video({
  size: { width: 320, height: 180 }, duration: "2s", fps: 24,
  sample: { tone: "plain" },
  variants: { paper: { tone: "paper" }, night: { tone: "night" } },
  editions: { short: { size: { width: 180, height: 320 } } },
  render: ctx => Frame({ width: ctx.width, height: ctx.height }, Text({ entity: "label" }, ctx.data.tone)),
});

it("uses one planned edition and variant matrix for preview and verification", () => {
  const plan = planOutputs(media, { editions: ["root", "short"], variants: ["paper", "night"] });
  expect([...plan].map(t => [t.editionId, t.data.tone, t.size.width])).toEqual([
    ["default", "night", 320], ["short", "night", 180],
    ["default", "paper", 320], ["short", "paper", 180],
  ]);
  const report = verify(plan, { times: [0] });
  expect(report.results.map(r => r.report.trajectories[0]?.samples[0]?.text)).toEqual(["night","night","paper","paper"]);
});
it("preflights ambiguous or unsupported selections", () => {
  expect(() => planOutputs(media)).toThrow(/variants/);
  expect(() => planOutputs(media, { editions: ["missing"], variants: ["paper"] })).toThrow(/edition/);
  expect(() => planOutputs(media, { for: ["1080x1080.mp4"], variants: ["night"] })).toThrow(/Square/);
});
it("keeps the still selection in preview and verification", () => {
  const plan = planOutputs(media, { format: "png", at: "24f", variants: ["night"] });
  expect(plan.targets[0]?.seconds).toBe(1);
  expect(verify(plan).results[0]?.report.trajectories[0]?.samples.map(s => s.seconds)).toEqual([1]);
});

const EXPORT_CAPABILITIES: MediaRuntimeCapabilities = Object.freeze({
  schemaVersion: 0,
  check: true,
  inspect: true,
  documents: Object.freeze(["html", "svg"] as const),
  rasters: Object.freeze(["png", "jpeg", "webp"] as const),
  animated: Object.freeze(["mp4", "webm", "mov", "gif"] as const),
  collections: Object.freeze({ static: true, providers: false }),
  assets: Object.freeze({ url: false, bytes: false }),
  fonts: Object.freeze({ logical: true, frozenBytes: false }),
});

function renderPreviewHtml(target: { media: typeof media; size: { width: number; height: number }; data: Record<string, unknown>; seconds?: number }): string {
  return renderTemplateFrame({
    template: target.media as never,
    width: target.size.width,
    height: target.size.height,
    data: target.data,
    ...(target.seconds !== undefined ? { seconds: target.seconds } : { frame: 0 }),
    preparedStdlib: getEdgeStdlib(),
  }).compositeHtml;
}

function createExportAdapter(): RuntimeAdapter {
  return {
    abi: "superimg-outputs-test-v0",
    capabilities: EXPORT_CAPABILITIES,
    async preflight() {
      return { findings: [], assets: [], fonts: [] };
    },
    async render() {
      throw new Error("render not expected");
    },
    async exportMedia(request) {
      const definition = request.media.kind === "collection" ? request.media.media : request.media;
      const planned = planMediaExport({
        sourceId: request.programDigest,
        definition: definition as never,
        targets: request.options.for.map((target: string | ExportRenditionRequest) =>
          typeof target === "string"
            ? target
            : {
                kind: "custom" as const,
                id: target.id,
                width: target.width,
                height: target.height,
                format: target.format,
                ...(target.editionId !== undefined ? { editionId: target.editionId } : {}),
                ...(target.encoding !== undefined ? { encoding: target.encoding } : {}),
              }),
        selector: {
          ...(request.options.variantIds !== undefined ? { variantIds: request.options.variantIds } : {}),
        },
        ...(request.options.at !== undefined ? { stillFrame: { kind: "at" as const, at: request.options.at } } : {}),
      });
      const renditions = request.options.editionIds === undefined
        ? planned.renditions
        : planned.renditions.filter(r => request.options.editionIds!.includes(r.coordinates.editionId));
      const artifacts = renditions.map(r => {
        const selected = request.selections?.find(candidate =>
          candidate.coordinates.entryId === r.coordinates.entryId &&
          candidate.coordinates.variantId === r.coordinates.variantId &&
          candidate.coordinates.editionId === r.coordinates.editionId,
        );
        if (!selected) throw new Error(`Missing resolved selection for ${r.coordinates.editionId}`);
        const html = renderTemplateFrame({
          template: selected.media as never,
          width: r.canvas.width,
          height: r.canvas.height,
          data: selected.data,
          frame: 0,
          preparedStdlib: getEdgeStdlib(),
        }).compositeHtml;
        return {
          path: r.relativePath,
          mimeType: r.format === "png" ? "image/png" : "video/mp4",
          coordinates: {
            ...(r.coordinates.entryId !== undefined ? { entryId: r.coordinates.entryId } : {}),
            variantId: r.coordinates.variantId,
            editionId: r.coordinates.editionId,
            renditionId: r.coordinates.renditionId,
          },
          bytes: new TextEncoder().encode(html),
        };
      });
      const coordinates = planned.coordinates
        .filter(c => request.options.editionIds === undefined || request.options.editionIds.includes(c.editionId))
        .map(c => ({
          ...(c.entryId !== undefined ? { entryId: c.entryId } : {}),
          variantId: c.variantId,
          editionId: c.editionId,
        }));
      return { coordinates, artifacts };
    },
    async dispose() {},
  };
}

describe("stable named output identity", () => {
  const makeSameSizeMedia = () => video({
    size: { width: 320, height: 180 },
    duration: "2s",
    fps: 24,
    sample: { tone: "plain", title: "orig", keep: "yes" },
    variants: { paper: { tone: "paper" }, night: { tone: "night" } },
    editions: {
      landscape: {
        size: { width: 320, height: 180 },
        render: ctx => Frame(
          { width: ctx.width, height: ctx.height },
          Fill({ color: "#111111" }),
          Frame({ x: 24, y: 24 }, Text({ entity: "label", color: "#ffffff", size: 12 }, `landscape:${ctx.data.tone}:${ctx.data.title}:${ctx.data.keep}`)),
        ),
      },
      square: {
        size: { width: 180, height: 180 },
        render: ctx => Frame(
          { width: ctx.width, height: ctx.height },
          Fill({ color: "#111111" }),
          Frame({ x: 24, y: 24 }, Text({ entity: "label", color: "#ffffff", size: 12 }, `square:${ctx.data.tone}:${ctx.data.title}:${ctx.data.keep}`)),
        ),
      },
    },
    render: ctx => Frame(
      { width: ctx.width, height: ctx.height },
      Fill({ color: "#111111" }),
      Frame({ x: 24, y: 24 }, Text({ entity: "label", color: "#ffffff", size: 12 }, `root:${ctx.data.tone}:${ctx.data.title}:${ctx.data.keep}`)),
    ),
  });

  it("coordinates root and landscape sharing one size with different renders across preview, verify, and export", async () => {
    const dual = makeSameSizeMedia();
    const plan = planOutputs(dual, {
      editions: ["root", "landscape"],
      variants: ["paper", "night"],
      data: { title: "v2" },
    });

    expect([...plan].map(t => [t.editionId, t.renditionId, t.variantId, t.size.width, t.size.height, t.data])).toEqual([
      ["landscape", "landscape", "night", 320, 180, { tone: "night", title: "v2", keep: "yes" }],
      ["default", "root", "night", 320, 180, { tone: "night", title: "v2", keep: "yes" }],
      ["landscape", "landscape", "paper", 320, 180, { tone: "paper", title: "v2", keep: "yes" }],
      ["default", "root", "paper", 320, 180, { tone: "paper", title: "v2", keep: "yes" }],
    ]);

    // Preview renders each planned output with its distinct edition renderer and planned data.
    const previews = [...plan].map(t => renderPreviewHtml(t as never));
    expect(previews[0]).toContain("landscape:night:v2:yes");
    expect(previews[1]).toContain("root:night:v2:yes");
    expect(previews[2]).toContain("landscape:paper:v2:yes");
    expect(previews[3]).toContain("root:paper:v2:yes");

    // Verify runs each planned output with its distinct edition renderer and planned data.
    const verified = verify(plan, { times: [0] });
    expect(verified.ok).toBe(true);
    expect(verified.results.map(r => [r.target.editionId, r.target.renditionId, r.report.trajectories[0]?.samples[0]?.text])).toEqual([
      ["landscape", "landscape", "landscape:night:v2:yes"],
      ["default", "root", "root:night:v2:yes"],
      ["landscape", "landscape", "landscape:paper:v2:yes"],
      ["default", "root", "root:paper:v2:yes"],
    ]);

    // Export path preserves explicit editionId, distinct render functions, planned data, and export paths.
    const runtime = createRuntime(createExportAdapter());
    const api = bindRuntimeApi(async () => runtime);
    try {
      const bundle = await api.exportMedia(plan, { runtime });
      try {
        expect(bundle.manifest.coordinates).toEqual([
          { variantId: "night", editionId: "landscape" },
          { variantId: "night", editionId: "default" },
          { variantId: "paper", editionId: "landscape" },
          { variantId: "paper", editionId: "default" },
        ]);
        const exported = await Promise.all(bundle.artifacts.map(async artifact => ({
          path: artifact.path,
          coordinates: artifact.coordinates,
          html: new TextDecoder().decode(await artifact.bytes()),
        })));
        expect(exported.map(item => [item.path, item.coordinates.editionId, item.coordinates.renditionId, item.coordinates.variantId])).toEqual([
          ["night/landscape.mp4", "landscape", "landscape", "night"],
          ["night/root.mp4", "default", "root", "night"],
          ["paper/landscape.mp4", "landscape", "landscape", "paper"],
          ["paper/root.mp4", "default", "root", "paper"],
        ]);
        expect(exported[0]?.html).toContain("landscape:night:v2:yes");
        expect(exported[1]?.html).toContain("root:night:v2:yes");
        expect(exported[2]?.html).toContain("landscape:paper:v2:yes");
        expect(exported[3]?.html).toContain("root:paper:v2:yes");
      } finally {
        await bundle.dispose();
      }
    } finally {
      await runtime.dispose();
    }
  });

  it("detaches planned data from later mutations and preserves variant precedence", () => {
    const sample = { tone: "plain", title: "orig", keep: "yes" };
    const variants = { paper: { tone: "paper" }, night: { tone: "night" } };
    const inputData = { title: "planned", tone: "from-data" };
    const mutable = video({
      size: { width: 320, height: 180 },
      duration: "2s",
      fps: 24,
      sample,
      variants,
      editions: {
        landscape: {
          size: { width: 320, height: 180 },
          render: ctx => Frame({ width: ctx.width, height: ctx.height }, Text({ entity: "label" }, `L:${ctx.data.tone}:${ctx.data.title}`)),
        },
      },
      render: ctx => Frame({ width: ctx.width, height: ctx.height }, Text({ entity: "label" }, `R:${ctx.data.tone}:${ctx.data.title}`)),
    });

    const plan = planOutputs(mutable, {
      editions: ["landscape"],
      variants: ["default", "night"],
      data: inputData,
    });

    // Mutate inputs after planning.
    sample.title = "mutated-sample";
    variants.night.tone = "mutated-variant";
    inputData.title = "mutated-data";

    // Authored sample stays intact on plan.media while options.data carries the detached patch.
    expect(plan.media.sample).toEqual({ tone: "plain", title: "orig", keep: "yes" });
    expect(plan.options.data).toEqual({ title: "planned", tone: "from-data" });
    expect([...plan].map(t => [t.variantId, t.editionId, t.data])).toEqual([
      ["default", "landscape", { tone: "from-data", title: "planned", keep: "yes" }],
      ["night", "landscape", { tone: "night", title: "planned", keep: "yes" }],
    ]);
    expect(verify(plan, { times: [0] }).results.map(r => r.report.trajectories[0]?.samples[0]?.text)).toEqual([
      "L:from-data:planned",
      "L:night:planned",
    ]);
  });

  it("preserves landscape, square, and story edition identities when default shares landscape dimensions", () => {
    const speaker = video({
      duration: "2s",
      fps: 30,
      editions: {
        landscape: { size: { width: 1920, height: 1080 } },
        square: { size: { width: 1080, height: 1080 } },
        story: { size: { width: 1080, height: 1920 } },
      },
      render: ctx => Frame(
        { width: ctx.width, height: ctx.height },
        Fill({ color: "#111111" }),
        Frame({ x: 40, y: 40 }, Text({ entity: "label", color: "#ffffff", size: 24 }, `${ctx.width}x${ctx.height}`)),
      ),
    });

    const plan = planOutputs(speaker, { editions: ["landscape", "square", "story"] });
    expect([...plan].map(t => [t.editionId, t.renditionId, t.size.width, t.size.height])).toEqual([
      ["landscape", "landscape", 1920, 1080],
      ["square", "square", 1080, 1080],
      ["story", "story", 1080, 1920],
    ]);
    const verified = verify(plan, { times: [0] });
    expect(verified.ok).toBe(true);
    expect(verified.results.map(r => [r.target.editionId, r.report.trajectories[0]?.samples[0]?.text])).toEqual([
      ["landscape", "1920x1080"],
      ["square", "1080x1080"],
      ["story", "1080x1920"],
    ]);
  });

  it("keeps selection.for size-only inference while honoring explicit editionId in selection.for", async () => {
    const dual = makeSameSizeMedia();

    // Plain size-only selection.for still infers default on an exact root match, and square for 180x180.
    const inferred = planOutputs(dual, {
      for: [
        "320x180.mp4",
        { id: "plain-custom", width: 320, height: 180, format: "mp4" },
        "180x180.mp4",
      ],
      variants: ["night"],
    });
    expect([...inferred].map(t => [t.renditionId, t.editionId])).toEqual([
      ["180x180.mp4", "square"],
      ["320x180.mp4", "default"],
      ["plain-custom", "default"],
    ]);
    expect(verify(inferred, { times: [0] }).results.map(r => r.report.trajectories[0]?.samples[0]?.text)).toEqual([
      "square:night:orig:yes",
      "root:night:orig:yes",
      "root:night:orig:yes",
    ]);

    // Explicit editionId on a selection.for target overrides size-only default preference.
    const explicit = planOutputs(dual, {
      for: [
        { id: "promo", width: 320, height: 180, format: "mp4", editionId: "landscape" },
        { id: "base", width: 320, height: 180, format: "mp4", editionId: "default" },
      ],
      variants: ["night"],
    });
    expect([...explicit].map(t => [t.renditionId, t.editionId])).toEqual([
      ["base", "default"],
      ["promo", "landscape"],
    ]);
    expect(verify(explicit, { times: [0] }).results.map(r => r.report.trajectories[0]?.samples[0]?.text)).toEqual([
      "root:night:orig:yes",
      "landscape:night:orig:yes",
    ]);

    const runtime = createRuntime(createExportAdapter());
    const api = bindRuntimeApi(async () => runtime);
    try {
      const bundle = await api.exportMedia(explicit, { runtime });
      try {
        expect(bundle.artifacts.map(a => [a.path, a.coordinates.editionId, a.coordinates.renditionId])).toEqual([
          ["night/base.mp4", "default", "base"],
          ["night/promo.mp4", "landscape", "promo"],
        ]);
        expect(new TextDecoder().decode(await bundle.artifacts[0]!.bytes())).toContain("root:night:orig:yes");
        expect(new TextDecoder().decode(await bundle.artifacts[1]!.bytes())).toContain("landscape:night:orig:yes");
      } finally {
        await bundle.dispose();
      }

      // Single-result animated render() with explicit editionId sharing root dimensions also selects landscape.
      const single = await api.render(dual, { runtime, as: "mp4", editionId: "landscape", variantId: "night" });
      expect(single.coordinates).toEqual({ variantId: "night", editionId: "landscape" });
      expect(new TextDecoder().decode(await single.bytes())).toContain("landscape:night:orig:yes");
    } finally {
      await runtime.dispose();
    }
  });

  it("rejects invalid edition, variant, target, and data selections", () => {
    const dual = makeSameSizeMedia();

    expect(() => planOutputs(dual, { editions: [], variants: ["night"] })).toThrow(/edition/i);
    expect(() => planOutputs(dual, { editions: ["toString"], variants: ["night"] })).toThrow(/Unknown edition/);
    expect(() => planOutputs(dual, { editions: ["root", "default"], variants: ["night"] })).toThrow(/Duplicate edition/);
    expect(() => planOutputs(dual, { editions: ["landscape", "landscape"], variants: ["night"] })).toThrow(/Duplicate edition/);
    expect(() => planOutputs(dual, { variants: [] })).toThrow(/variant/i);
    expect(() => planOutputs(dual, { variants: ["missing"] })).toThrowError(expect.objectContaining({ code: "EXPORT_VARIANT_UNKNOWN" }));
    expect(() => planOutputs(dual, { for: ["320x180.mp4"], editions: ["landscape"], variants: ["night"] })).toThrow(/exact targets or editions/);
    expect(() => planOutputs(dual, { for: ["320x180.mp4"], format: "png", variants: ["night"] })).toThrow(/exact targets or editions/);
    expect(() => planOutputs(dual, { for: [], variants: ["night"] })).toThrowError(expect.objectContaining({ code: "EXPORT_TARGET_REQUIRED" }));
    expect(() => planOutputs(dual, {
      for: [{ id: "bad", width: 320, height: 180, format: "mp4", editionId: "missing" }],
      variants: ["night"],
    })).toThrowError(expect.objectContaining({ code: "EXPORT_EDITION_UNKNOWN" }));
    expect(() => planOutputs(dual, {
      for: [{ id: "bad", width: 320, height: 180, format: "mp4", editionId: "root" }],
      variants: ["night"],
    })).toThrowError(expect.objectContaining({ code: "EXPORT_EDITION_UNKNOWN" }));
    expect(() => planOutputs(dual, {
      for: [{ id: "bad", width: 320, height: 180, format: "mp4", editionId: "../bad" }],
      variants: ["night"],
    })).toThrowError(expect.objectContaining({ code: "EXPORT_EDITION_INVALID" }));
    expect(() => planOutputs(dual, { editions: ["landscape"], variants: ["night"], data: null as never })).toThrow(/plain object/);
    expect(() => planOutputs(dual, { editions: ["landscape"], variants: ["night"], data: [] as never })).toThrow(/plain object/);
    expect(() => planOutputs(dual, { editions: ["landscape"], variants: ["night"], data: { count: Number.NaN } }))
      .toThrowError(expect.objectContaining({ code: "EXPORT_DATA_INVALID" }));
    expect(() => planOutputs(video({
      size: { width: 320, height: 180 },
      duration: "2s",
      editions: { root: { size: { width: 320, height: 180 } } },
      render: ctx => Frame({ width: ctx.width, height: ctx.height }),
    }), { editions: ["root"] })).toThrow(/reserved/i);
    expect(() => planOutputs(video({
      size: { width: 320, height: 180 },
      duration: "2s",
      editions: { default: { size: { width: 320, height: 180 } } },
      render: ctx => Frame({ width: ctx.width, height: ctx.height }),
    }), { editions: ["default"] })).toThrowError(expect.objectContaining({ code: "EXPORT_EDITION_INVALID" }));
  });
});
