import { describe, expect, it } from "vitest";
import { image, video } from "@superimg/types";
import { Fill, Frame, Stack, Text, Vector, lowerSvg, vector, walkMediaTree } from "@superimg/stdlib/tree";
import { lower } from "@superimg/stdlib/tree/lower";
import { sequence } from "../composition/sequence.js";
import { time } from "../composition/time.js";
import { describeCapabilities, extractOutlineParts, SUPPORTED_BLEND_MODES } from "./outline.js";

describe("entity, sourceRef, and semantic.origin", () => {
  it("stamps data-si-entity, data-si-source-ref, and data-si-origin in HTML and SVG and preserves them in walkMediaTree", () => {
    const origin = { file: "scenes/intro.ts", line: 12, column: 4, blockId: "hero-title" } as const;
    const tree = Frame(
      { width: 800, height: 600, entity: "stage", sourceRef: "scenes/intro.ts:10" },
      Fill({ color: "#0b1020" }),
      Stack(
        { width: "fill", height: "fill", align: "center", justify: "center" },
        Text(
          {
            entity: "hero-title",
            sourceRef: "scenes/intro.ts:12",
            semantic: { origin, role: "heading" },
            color: "#ffffff",
          },
          "Hello SuperImg",
        ),
        Vector(
          { width: 120, height: 120, entity: "hero-badge", sourceRef: "scenes/intro.ts:18" },
          vector.circle({ cx: 60, cy: 60, r: 40, fill: "#38bdf8", entity: "badge-ring" }),
        ),
      ),
    );

    let purificationNeeded = false;
    const html = lower(tree, {
      width: 800,
      height: 600,
      onPurificationRequired: () => {
        purificationNeeded = true;
      },
    });
    expect(html).toContain('data-si-entity="stage"');
    expect(html).toContain('data-si-source-ref="scenes/intro.ts:10"');
    expect(html).toContain('data-si-entity="hero-title"');
    expect(html).toContain('data-si-source-ref="scenes/intro.ts:12"');
    expect(html).toContain("data-si-origin=");
    expect(html).toContain('data-si-entity="badge-ring"');
    expect(html).not.toContain(' entity="');
    expect(html).not.toContain(' sourceRef="');

    // Pure HTML tree (without Vector) should not require purification for entity/sourceRef/origin
    let htmlOnlyPurification = false;
    lower(
      Frame(
        { width: 400, height: 200, entity: "card", sourceRef: "a.ts:1" },
        Text({ entity: "label", semantic: { origin }, color: "#fff" }, "Hi"),
      ),
      {
        width: 400,
        height: 200,
        onPurificationRequired: () => {
          htmlOnlyPurification = true;
        },
      },
    );
    expect(htmlOnlyPurification).toBe(false);
    expect(purificationNeeded).toBe(true); // Vector sets requirePurification

    const svg = lowerSvg(tree, { width: 800, height: 600 });
    expect(svg).toContain('data-si-entity="stage"');
    expect(svg).toContain('data-si-entity="hero-title"');
    expect(svg).toContain('data-si-source-ref="scenes/intro.ts:12"');
    expect(svg).toContain("data-si-origin=");

    const walked = walkMediaTree(tree, { width: 800, height: 600 });
    const titleNode = walked.find((n) => n.entity === "hero-title");
    expect(titleNode).toBeDefined();
    expect(titleNode?.sourceRef).toBe("scenes/intro.ts:12");
    expect(titleNode?.origin).toEqual(origin);

    const ringNode = walked.find((n) => n.entity === "badge-ring");
    expect(ringNode).toBeDefined();
    expect(ringNode?.tag).toBe("VectorCircle");
  });
});

describe("extractOutlineParts", () => {
  it("extracts parts from a Program sequence and from a time()-compiled MediaDefinition", () => {
    const opener = image({
      size: { width: 1280, height: 720 },
      render: () => Frame({ width: 1280, height: 720 }, Fill({ color: "#111" })),
    });
    const body = video({
      size: { width: 1280, height: 720 },
      duration: "2s",
      fps: 30,
      render: () => Frame({ width: 1280, height: 720 }, Fill({ color: "#222" })),
    });

    const program = sequence([
      { id: "cold-open", content: opener, hold: "1s" },
      { id: "main-beat", content: body },
    ]);

    const fromProgram = extractOutlineParts(program, { fps: 30, width: 1280, height: 720 });
    expect(fromProgram).toEqual([
      { id: "cold-open", label: "Cold Open", startSeconds: 0, endSeconds: 1 },
      { id: "main-beat", label: "Main Beat", startSeconds: 1, endSeconds: 3 },
    ]);

    const timed = time(program, { size: { width: 1280, height: 720 }, fps: 30 });
    const fromTimed = extractOutlineParts(timed);
    expect(fromTimed).toEqual(fromProgram);
  });

  it("extracts director phases from a standalone video", () => {
    const clip = video({
      duration: "4s",
      fps: 30,
      render(ctx) {
        const d = ctx.director({ hook: "1s", demo: "2s", outro: "1s" });
        return Frame(
          { width: ctx.width, height: ctx.height },
          Text({ motion: d.motion({ y: 12 }), color: "#fff" }, "Hi"),
        );
      },
    });

    const parts = extractOutlineParts(clip);
    expect(parts).toEqual([
      { id: "hook", label: "Hook", startSeconds: 0, endSeconds: 1 },
      { id: "demo", label: "Demo", startSeconds: 1, endSeconds: 3 },
      { id: "outro", label: "Outro", startSeconds: 3, endSeconds: 4 },
    ]);
  });

  it("falls back to a single main part for stills", () => {
    const still = image({
      render: () => Frame({ width: 800, height: 600 }, Fill({ color: "#000" })),
    });
    expect(extractOutlineParts(still)).toEqual([
      { id: "main", label: "Main", startSeconds: 0, endSeconds: 0 },
    ]);
  });
});

describe("describeCapabilities", () => {
  it("reports truthful capabilities and allows overrides", () => {
    const caps = describeCapabilities();
    expect(caps.runtimeProfile).toBe("node");
    expect(caps.blendModes).toEqual(SUPPORTED_BLEND_MODES);
    expect(caps.svgLane).toBe(true);
    expect(caps.nativeDisplayList).toBe(true);
    expect(caps.nativeSurfaces).toBe(true);
    expect(caps.hitTest).toBe(true);
    expect(caps.reducedMotion).toBe(true);

    const browserCaps = describeCapabilities({ runtimeProfile: "browser", audioPreview: true });
    expect(browserCaps.runtimeProfile).toBe("browser");
    expect(browserCaps.audioPreview).toBe(true);
    expect(browserCaps.nativeSurfaces).toBe(false);
  });
});
