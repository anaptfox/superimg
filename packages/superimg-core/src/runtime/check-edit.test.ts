import { describe, expect, it } from "vitest";
import { video } from "@superimg/types";
import { Fill, Frame, Html, Image, RasterSurface, Vector, h, vector } from "@superimg/stdlib/tree";
import { sequence } from "../composition/sequence.js";
import { together } from "../composition/together.js";
import { time } from "../composition/time.js";
import { checkEdit, type CheckEditOptions } from "./check-edit.js";
import { planOutputs } from "./outputs.js";

const size = { width: 320, height: 180 };
const fps = 12;
const request: CheckEditOptions = {
  frames: "all",
  target: { id: "badge" },
  expect: op => ({ ...op, bounds: { ...op.bounds, x: op.bounds.x + 8 } }),
};

function scene(options: {
  dx?: number; jump?: number; omit?: number; fail?: number; ref?: string;
  duplicate?: boolean; swap?: boolean; shift?: number; color?: string; badgeColor?: string;
  portrait?: string; unsupported?: "html" | "raw" | "raster"; duration?: `${number}f`;
} = {}) {
  return video({
    size, fps, duration: options.duration ?? "12f",
    editions: { landscape: { size }, portrait: { size: { width: 180, height: 320 } } },
    render({ width, height, time }) {
      if (time.frame === options.fail) throw new Error("fixture render unavailable");
      const tag = time.frame === options.omit ? null : Frame({ id: "badge", entity: "info",
        x: 24 + (options.dx ?? 0), y: 30, width: 40, height: 32, fill: options.badgeColor ?? "#fff",
        sourceRef: options.ref ?? "badge.ts#L9", semantic: { origin: { file: "badge.ts", line: 9 } } });
      const neighbor = Frame({ id: options.duplicate ? "badge" : "neighbor", entity: "info",
        x: 108 + (options.shift ?? 0) + (time.frame === options.jump ? 15 : 0), y: 30, width: 42, height: 32,
        fill: (width === 180 ? options.portrait : undefined) ?? options.color ?? "#334455",
        sourceRef: "neighbor.ts#L3" });
      return Frame({ width, height }, ...(options.swap ? [neighbor, tag] : [tag, neighbor]),
        options.unsupported === "html" ? Html({ html: "<em>unsupported</em>" }) : null,
        options.unsupported === "raw" ? h("div", {}, "unsupported") : null,
        options.unsupported === "raster" ? RasterSurface({ source: "pixel-buffer", width: 1, height: 1 }) : null);
    },
  });
}

const original = scene();
const revision = scene({ dx: 8 });
const compare = (after: ReturnType<typeof scene>, options = request) => checkEdit(planOutputs(original), planOutputs(after), options);

describe("checkEdit", () => {
  it("requires an effective, exact target edit and compares ordered collateral operations at recorded precision", () => {
    expect(compare(revision)).toMatchObject({ status: "pass", planned: 12, observed: 12, expectedChanges: 12 });
    expect(compare(original)).toMatchObject({ status: "fail", firstMismatch: {
      frame: 0, id: "badge", field: "leaves.0.ops.0.bounds.x", expected: 32, actual: 24,
      sourceRef: "badge.ts#L9", origin: { file: "badge.ts", line: 9 },
    } });
    expect(compare(scene({ dx: 8, color: "#000" })).firstMismatch).toMatchObject({ id: "neighbor", field: "leaves.0.ops.1.fill.color" });
    expect(compare(scene({ dx: 8, swap: true })).firstMismatch).toMatchObject({ id: "badge", field: "leaves.0.ops.0.id" });
    expect(compare(scene({ dx: 8, ref: "badge.ts#L20", badgeColor: "#ffffff", shift: 0.000001 })).status).toBe("pass");
    expect(compare(original, { ...request, expect: op => ({ ...op }) })).toMatchObject({ status: "incomplete", firstGap: { code: "expectation" } });
    expect(compare(revision, { ...request, target: { id: "absent" } })).toMatchObject({ status: "incomplete", firstGap: { code: "missing-target" } });
  });

  it("gives the expectation an independent copy and checks every operation in the half-open range", () => {
    const after = scene({ dx: 8, jump: 5 });
    const mutatingExpectation: CheckEditOptions["expect"] = op => {
      op.bounds.x += 8;
      return { ...op };
    };
    expect(compare(after, { ...request, frames: { from: 1, until: 5 }, expect: mutatingExpectation })).toMatchObject({
      status: "pass", planned: 4, observed: 4, expectedChanges: 4,
      scope: { renditions: [{ frames: { from: 1, until: 5 }, fps: 12, totalFrames: 12 }] },
    });
    expect(compare(after, { ...request, frames: { from: 4, until: 6 } }).firstMismatch).toMatchObject({ frame: 5, id: "neighbor" });
    expect(compare(revision, { ...request, frames: { from: 0, until: 13 } })).toMatchObject({ status: "incomplete", firstGap: { code: "selection" } });
  });

  it("checks only the selected still frame of an animated rendition", () => {
    const selection = { format: "png", at: "5f" } as const;
    const result = checkEdit(planOutputs(original, selection), planOutputs(scene({ dx: 8, jump: 4 }), selection), request);
    expect(result).toMatchObject({ status: "pass", planned: 1, scope: { renditions: [{ frames: { from: 5, until: 6 } }] } });
  });

  it("records known mismatches alongside a failed frame", () => {
    const result = compare(scene({ dx: 8, fail: 0, jump: 5 }));
    expect(result).toMatchObject({ status: "incomplete", planned: 12, observed: 11,
      firstGap: { code: "render", frame: 0, side: "after", reason: "fixture render unavailable" },
      firstMismatch: { frame: 5, id: "neighbor", sourceRef: "neighbor.ts#L3" },
    });
    expect(compare(scene({ dx: 8, omit: 4 }))).toMatchObject({ status: "fail", firstMismatch: { frame: 4, id: "badge" } });
  });

  it("checks all editions and reports the affected rendition", () => {
    const selection = { editions: ["root", "landscape", "portrait"] };
    const result = checkEdit(planOutputs(original, selection), planOutputs(scene({ dx: 8, portrait: "#0f0" }), selection), request);
    expect(result).toMatchObject({ status: "fail", planned: 36, expectedChanges: 36, firstMismatch: { editionId: "portrait" } });
    expect(result.scope.renditions.map(row => row.editionId).sort()).toEqual(["default", "landscape", "portrait"]);
    expect(checkEdit(planOutputs(original, selection), planOutputs(revision), request)).toMatchObject({
      status: "incomplete", planned: 36, observed: 12, firstGap: { code: "selection", editionId: "landscape" },
    });
  });

  it("allows selected data to express the requested operation change", () => {
    const media = video({ size, fps, duration: "1f", sample: { x: 24 },
      render: ({ data }) => Frame({ ...size }, Fill({ id: "badge", x: data.x, y: 0, width: 8, height: 8, color: "#fff" })) });
    expect(checkEdit(planOutputs(media), planOutputs(media, { data: { x: 32 } }), request).status).toBe("pass");
  });

  it("distinguishes repeated simultaneous and sequential occurrences", () => {
    const pair = (left: typeof original, right: typeof original, sideBySide: boolean) => {
      const entries = [{ id: "left", content: left }, { id: "right", content: right }];
      return planOutputs(time(sideBySide ? together(entries.map((entry, i) => ({
        ...entry, rect: { x: i * 160, y: 0, width: 160, height: 180 }, fit: "contain" as const,
      })), { size, end: "hold" }) : sequence(entries), { size, fps }));
    };
    for (const simultaneous of [true, false]) {
      const baseline = pair(original, original, simultaneous);
      const candidate = pair(original, revision, simultaneous);
      const keepLeft = { ...request, target: { id: "badge", occurrence: "right" } };
      expect(checkEdit(baseline, candidate, keepLeft)).toMatchObject({ status: "pass", expectedChanges: 12 });
      expect(checkEdit(baseline, pair(revision, revision, simultaneous), keepLeft)).toMatchObject({
        status: "fail", firstMismatch: { occurrence: "left", id: "badge" },
      });
      expect(checkEdit(baseline, candidate, request)).toMatchObject({ status: "incomplete", firstGap: { code: "ambiguous-target" } });
    }
  });

  it("abstains for a duplicate, an allocation collision, or browser-only evidence", () => {
    expect(compare(scene({ dx: 8, duplicate: true }))).toMatchObject({ status: "incomplete", firstGap: { code: "ambiguous-target" } });
    for (const unsupported of ["html", "raw", "raster"] as const) {
      expect(compare(scene({ dx: 8, unsupported }))).toMatchObject({ status: "incomplete", firstGap: { code: "unsupported" } });
    }
    const collision = planOutputs(video({ size, fps, duration: "1f", render: () => Frame({ ...size },
      Fill({ width: 20, height: 20, color: "#aaa" }),
      Fill({ id: "fill-1", width: 20, height: 20, color: "#bbb" }),
    ) }));
    expect(checkEdit(collision, collision, { ...request, target: { id: "fill-1" } })).toMatchObject({
      status: "incomplete", firstGap: { code: "ambiguous-target" },
    });
  });

  it("reports transition gaps and verifies other frames of the same occurrence", () => {
    const plan = (content: ReturnType<typeof scene>) => planOutputs(time(sequence([
      { id: "first", content, exit: { type: "fade", duration: "2f" } }, { id: "second", content: original },
    ]), { size, fps }));
    const select = { ...request, target: { id: "badge", occurrence: "first" } };
    expect(checkEdit(plan(original), plan(revision), select)).toMatchObject({ status: "incomplete", firstGap: { code: "transition", occurrence: "first" } });
    expect(checkEdit(plan(original), plan(revision), { ...select, frames: { from: 0, until: 10 } }).status).toBe("pass");
  });

  it("does not treat an observed leaf as coverage of a tree added outside its retained composition", () => {
    const projection = (content: typeof original) => time(sequence([{ id: "shot", content }]), { size, fps });
    const changed = projection(revision);
    const decorated = { ...changed, render: (ctx: Parameters<typeof changed.render>[0]) => Frame({ ...size },
      changed.render(ctx), Fill({ width: 5, height: 5, color: "#f00" }),
    ) };
    expect(checkEdit(planOutputs(projection(original)), planOutputs(decorated), {
      ...request, target: { id: "badge", occurrence: "shot" },
    })).toMatchObject({ status: "incomplete", firstGap: { code: "coverage", side: "after" } });
  });

  it("compares dependency declarations without claiming decoded or resolved evidence", () => {
    const plan = (color: string, byte: number, at: `${number}f`) => planOutputs(video({
      size, fps, duration: "4f", assets: { photo: { bytes: Uint8Array.of(byte), mimeType: "image/png" } },
      audio: { src: "file:///tone.wav", at },
      render: ctx => Frame({ ...size }, Vector({ ...size }, vector.path({ id: "mark", d: "M 0 0 L 60 20", stroke: color })),
        Image({ src: ctx.asset("photo"), width: 6, height: 6 })),
    }));
    const paint: CheckEditOptions = { frames: "all", target: { id: "mark" }, expect(op) {
      if (op.kind !== "path" || !op.stroke) throw new Error("Expected a stroked path");
      return { ...op, stroke: { ...op.stroke, color: "#ff3344" } };
    } };
    const baseline = plan("#ffffff", 0, "0f");
    expect(checkEdit(baseline, plan("#ff3344", 0, "0f"), paint)).toMatchObject({
      status: "pass", scope: { declaredDependencies: "compared", decodedPixels: "unobserved",
        resolvedAssets: "unobserved", resolvedFonts: "unobserved", decodedAudio: "unobserved" },
    });
    expect(checkEdit(baseline, plan("#ff3344", 1, "0f"), paint)).toMatchObject({
      status: "fail", firstMismatch: { field: "declarations.assets.photo.bytes.0", expected: 0, actual: 1 },
    });
    expect(checkEdit(baseline, plan("#ff3344", 0, "1f"), paint)).toMatchObject({
      status: "fail", firstMismatch: { field: "declarations.audio.at", expected: "0f", actual: "1f" },
    });
  });
});
