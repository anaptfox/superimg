import { describe, it, expect } from "vitest";
import type { ResolvedTransition } from "@superimg/types";
import {
  renderWithTransition,
  renderSvgWithTransition,
  transitions,
} from "./transitions.js";

function toResolved(t: ReturnType<typeof transitions.fade> | ResolvedTransition): ResolvedTransition {
  return {
    ...t,
    duration: typeof t.duration === "number" ? t.duration : 0.5,
  };
}

describe("new transition factories", () => {
  it("builds blurCrossfade preset with defaults and overrides", () => {
    expect(transitions.blurCrossfade("400ms")).toEqual({
      type: "blur-crossfade",
      duration: "400ms",
      blur: 4,
      scale: 0.98,
    });
    expect(
      transitions.blurCrossfade("600ms", {
        blur: 10,
        scale: 0.92,
        easing: "easeOutCubic",
      }),
    ).toEqual({
      type: "blur-crossfade",
      duration: "600ms",
      blur: 10,
      scale: 0.92,
      easing: "easeOutCubic",
    });
  });

  it("builds wipe preset with default left and custom directions", () => {
    expect(transitions.wipe("500ms")).toEqual({
      type: "wipe",
      duration: "500ms",
      from: "left",
    });
    expect(transitions.wipe("500ms", { from: "iris", easing: "easeInOutCubic" })).toEqual({
      type: "wipe",
      duration: "500ms",
      from: "iris",
      easing: "easeInOutCubic",
    });
  });

  it("builds directional preset with direction, distance, and blur", () => {
    expect(transitions.directional("350ms")).toEqual({
      type: "directional",
      duration: "350ms",
      direction: 1,
      distance: "100%",
    });
    expect(
      transitions.directional("350ms", {
        direction: -1,
        distance: 48,
        blur: 3,
        easing: "easeOutCubic",
      }),
    ).toEqual({
      type: "directional",
      duration: "350ms",
      direction: -1,
      distance: 48,
      blur: 3,
      easing: "easeOutCubic",
    });
  });

  it("builds materialize preset with defaults and overrides", () => {
    expect(transitions.materialize("450ms")).toEqual({
      type: "materialize",
      duration: "450ms",
      blur: 8,
      scale: 0.94,
    });
    expect(
      transitions.materialize("450ms", {
        blur: 12,
        scale: 0.9,
        easing: "easeOutExpo",
      }),
    ).toEqual({
      type: "materialize",
      duration: "450ms",
      blur: 12,
      scale: 0.9,
      easing: "easeOutExpo",
    });
  });
});

describe("renderWithTransition (upgraded transitions)", () => {
  const html = "<div>scene</div>";

  it("renders blur-crossfade with opacity, scale, and blur", () => {
    const preset = toResolved(transitions.blurCrossfade("500ms"));
    const start = renderWithTransition(html, preset, 0, "enter");
    expect(start).toContain("opacity:0");
    expect(start).toContain("scale(0.98)");
    expect(start).toContain("blur(4px)");

    const mid = renderWithTransition(html, preset, 0.5, "enter");
    expect(mid).toContain("opacity:0.5");
    expect(mid).toContain("scale(0.99)");
    expect(mid).toContain("blur(2px)");

    const end = renderWithTransition(html, preset, 1, "enter");
    expect(end).not.toContain("opacity:");
    expect(end).not.toContain("scale(");
    expect(end).not.toContain("blur(");
  });

  it("renders wipe with clip-path across all directions", () => {
    const leftStart = renderWithTransition(html, toResolved(transitions.wipe("500ms", { from: "left" })), 0, "enter");
    const leftEnd = renderWithTransition(html, toResolved(transitions.wipe("500ms", { from: "left" })), 1, "enter");
    expect(leftStart).toContain("clip-path:inset(0 100% 0 0)");
    expect(leftEnd).toContain("clip-path:inset(0 0% 0 0)");

    const rightStart = renderWithTransition(html, toResolved(transitions.wipe("500ms", { from: "right" })), 0, "enter");
    expect(rightStart).toContain("clip-path:inset(0 0 0 100%)");

    const topStart = renderWithTransition(html, toResolved(transitions.wipe("500ms", { from: "top" })), 0, "enter");
    expect(topStart).toContain("clip-path:inset(0 0 100% 0)");

    const bottomStart = renderWithTransition(html, toResolved(transitions.wipe("500ms", { from: "bottom" })), 0, "enter");
    expect(bottomStart).toContain("clip-path:inset(100% 0 0 0)");

    const irisMid = renderWithTransition(html, toResolved(transitions.wipe("500ms", { from: "iris" })), 0.5, "enter");
    expect(irisMid).toContain("clip-path:circle(37.5% at 50% 50%)");
  });

  it("renders directional enter and exit with direction awareness and optional blur", () => {
    const forward = toResolved(
      transitions.directional("400ms", { direction: 1, distance: 80, blur: 6 }),
    );
    const enterStart = renderWithTransition(html, forward, 0, "enter");
    expect(enterStart).toContain("opacity:0");
    expect(enterStart).toContain("translateX(80px)");
    expect(enterStart).toContain("blur(6px)");

    const enterEnd = renderWithTransition(html, forward, 1, "enter");
    expect(enterEnd).toContain("translateX(0px)");
    expect(enterEnd).not.toContain("blur(");

    const exitStart = renderWithTransition(html, forward, 0, "exit");
    expect(exitStart).toContain("translateX(0px)");
    expect(exitStart).not.toContain("opacity:");

    const exitEnd = renderWithTransition(html, forward, 1, "exit");
    expect(exitEnd).toContain("opacity:0");
    expect(exitEnd).toContain("translateX(-80px)");
    expect(exitEnd).toContain("blur(6px)");

    const backward = toResolved(transitions.directional("400ms", { direction: -1 }));
    expect(renderWithTransition(html, backward, 0, "enter")).toContain("translateX(-100%)");
    expect(renderWithTransition(html, backward, 1, "exit")).toContain("translateX(100%)");
  });

  it("renders materialize with blur, scale, and opacity", () => {
    const preset = toResolved(transitions.materialize("450ms"));
    const enterStart = renderWithTransition(html, preset, 0, "enter");
    expect(enterStart).toContain("opacity:0");
    expect(enterStart).toContain("scale(0.94)");
    expect(enterStart).toContain("blur(8px)");

    const exitEnd = renderWithTransition(html, preset, 1, "exit");
    expect(exitEnd).toContain("opacity:0");
    expect(exitEnd).toContain("scale(0.94)");
    expect(exitEnd).toContain("blur(8px)");
  });
});

describe("renderSvgWithTransition (graceful fallback)", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="20"/></svg>';

  it("applies opacity and centered scale for blur-crossfade and materialize", () => {
    const blurOut = renderSvgWithTransition(
      svg,
      toResolved(transitions.blurCrossfade("400ms")),
      0.5,
      "enter",
      100,
      100,
    );
    expect(blurOut).toContain('opacity="0.5000"');
    expect(blurOut).toContain("scale(0.9900)");

    const matOut = renderSvgWithTransition(
      svg,
      toResolved(transitions.materialize("400ms")),
      0,
      "enter",
      200,
      100,
    );
    expect(matOut).toContain('opacity="0.0000"');
    expect(matOut).toContain("translate(100.00 50.00) scale(0.9400) translate(-100.00 -50.00)");
  });

  it("applies opacity fallback for wipe and translate+opacity for directional", () => {
    const wipeOut = renderSvgWithTransition(
      svg,
      toResolved(transitions.wipe("400ms", { from: "iris" })),
      0.25,
      "enter",
      100,
      100,
    );
    expect(wipeOut).toContain('opacity="0.2500"');

    const dirOut = renderSvgWithTransition(
      svg,
      toResolved(transitions.directional("400ms", { direction: 1, distance: "50%" })),
      0,
      "enter",
      1000,
      500,
    );
    expect(dirOut).toContain('opacity="0.0000"');
    expect(dirOut).toContain('transform="translate(500.00 0.00)"');
  });
});
