import { describe, expect, it } from "vitest";
import { browserPlayerCapabilities, hitTestStage, queryStageEntityBounds } from "./player-stage-query.js";
import { programTransitions } from "./program.js";

function makeFakeElement(opts: {
  tag: string;
  attrs: Record<string, string>;
  rect: { left: number; top: number; width: number; height: number };
}) {
  return {
    tagName: opts.tag.toUpperCase(),
    getAttribute: (name: string) => (name in opts.attrs ? opts.attrs[name]! : null),
    getBoundingClientRect: () => opts.rect,
  };
}

describe("player-stage-query", () => {
  it("computes normalized entity bounds and hit-tests innermost first", () => {
    const outer = makeFakeElement({
      tag: "div",
      attrs: { "data-si-entity": "card", "data-si-primitive": "Frame", "data-si-source-ref": "scene.ts:10" },
      rect: { left: 100, top: 100, width: 400, height: 200 },
    });
    const inner = makeFakeElement({
      tag: "p",
      attrs: {
        "data-si-entity": "headline",
        "data-si-primitive": "Text",
        "data-si-origin": JSON.stringify({ file: "scene.ts", line: 14, blockId: "hero" }),
      },
      rect: { left: 150, top: 125, width: 200, height: 50 },
    });
    const zeroSized = makeFakeElement({
      tag: "div",
      attrs: { "data-si-entity": "hidden" },
      rect: { left: 0, top: 0, width: 0, height: 0 },
    });

    const stage = {
      getBoundingClientRect: () => ({ left: 100, top: 100, width: 800, height: 400 }),
      querySelectorAll: () => [outer, inner, zeroSized],
    } as unknown as HTMLElement;

    const bounds = queryStageEntityBounds(stage);
    expect(bounds).toHaveLength(2);
    expect(bounds[0]).toEqual({
      entity: "card",
      sourceRef: "scene.ts:10",
      tag: "Frame",
      bounds: { x: 0, y: 0, width: 0.5, height: 0.5 },
    });
    expect(bounds[1]).toEqual({
      entity: "headline",
      origin: { file: "scene.ts", line: 14, blockId: "hero" },
      tag: "Text",
      bounds: { x: 50 / 800, y: 25 / 400, width: 200 / 800, height: 50 / 400 },
    });

    // Hit inside inner hits both, innermost first
    const hits = hitTestStage(stage, 0.15, 0.1);
    expect(hits.map((h) => h.entity)).toEqual(["headline", "card"]);

    // Hit inside outer only
    const outerOnly = hitTestStage(stage, 0.45, 0.45);
    expect(outerOnly.map((h) => h.entity)).toEqual(["card"]);

    // Miss both
    expect(hitTestStage(stage, 0.9, 0.9)).toEqual([]);
  });

  it("reports truthful browser capabilities", () => {
    const caps = browserPlayerCapabilities(true);
    expect(caps.runtimeProfile).toBe("browser");
    expect(caps.hitTest).toBe(true);
    expect(caps.reducedMotion).toBe(true);
    expect(caps.blendModes).toContain("multiply");
    expect(caps.nativeSurfaces).toBe(false);
  });

  it("exposes declarative programTransitions presets", () => {
    expect(programTransitions.blurCrossfade()).toEqual({ preset: "blurCrossfade", durationMs: 320 });
    expect(programTransitions.wipe(250)).toEqual({ preset: "wipe", durationMs: 250 });
    expect(programTransitions.directional()).toEqual({ preset: "directional", durationMs: 320 });
    expect(programTransitions.materialize()).toEqual({ preset: "materialize", durationMs: 340 });
  });
});
