import { describe, expect, it } from "vitest";
import { Frame, Image, Text, lower } from "./index.js";
import { createDirector } from "../director/create-director.js";

describe("tree lowering — origin, clipPath & tabularNums", () => {
  it("emits transform-origin from BoxProps.origin and omits raw origin attr", () => {
    const html = lower(
      Frame({ id: "card", width: 200, height: 100, origin: "bottom left" }),
      { width: 200, height: 100 },
    );
    expect(html).toContain("transform-origin:bottom left");
    expect(html).not.toContain(' origin="');
  });

  it("overrides hardcoded kenBurns transform-origin when Image.origin is supplied", () => {
    const htmlDefault = lower(
      Image({ src: "/hero.jpg", width: 400, height: 200, kenBurns: 0.5 }),
      { width: 400, height: 200 },
    );
    expect(htmlDefault).toContain("transform-origin:center center");

    const htmlCustom = lower(
      Image({
        src: "/hero.jpg",
        width: 400,
        height: 200,
        origin: "20% 80%",
        kenBurns: 0.5,
      }),
      { width: 400, height: 200 },
    );
    expect(htmlCustom).toContain("transform-origin:20% 80%");
    expect(htmlCustom).not.toContain("transform-origin:center center");
  });

  it("honors origin and clipPath from director motion even when authored style sets opacity", () => {
    const d = createDirector({
      timeline: {
        frame: 0,
        fps: 30,
        progress: 0,
        seconds: 0,
        durationSeconds: 5,
        totalFrames: 150,
      },
    });
    const m = d.motion({
      origin: "top center",
      clip: { from: "bottom" },
    });
    const html = lower(
      Frame({
        width: 200,
        height: 100,
        style: { opacity: 0.5 },
        motion: m,
      }),
      { width: 200, height: 100 },
    );
    expect(html).toContain("transform-origin:top center");
    expect(html).toContain("clip-path:inset(100% 0% 0% 0%)");
  });

  it("emits font-variant-numeric:tabular-nums on Text when tabularNums is true", () => {
    const html = lower(
      Text({ tabularNums: true, color: "#111" }, "12,345"),
      { width: 400, height: 100 },
    );
    expect(html).toContain("font-variant-numeric:tabular-nums");
    expect(html).not.toContain("tabularNums");
  });
});
