import { describe, expect, it } from "vitest";
import { critiqueSource, critiqueTemplate } from "./motion-critique.js";
import type { AnyTemplateModule } from "@superimg/types";
import { boxedHtml } from "../__tests__/__test-utils__/index.js";

describe("critiqueTemplate enter/exit names", () => {
  it("does not treat hook/cta as enter/exit", () => {
    const template = {
      config: { fps: 30, duration: "14s", width: 1920, height: 1080 },
      sample: { title: "Relay" },
      render(ctx: { director: (p: Record<string, string>) => unknown }) {
        ctx.director({ hook: "18%", app: "58%", cta: "24%" });
        return boxedHtml("<div>x</div>");
      },
    } as unknown as AnyTemplateModule;
    const report = critiqueTemplate(template);
    expect(report.issues.some((i) => i.code === "EXIT_SLOWER_THAN_ENTER")).toBe(false);
  });
});

describe("critiqueSource expanded rules", () => {
  it("flags SCALE_FROM_ZERO when motion or enter uses scale: 0", () => {
    const issues = critiqueSource(`
      const card = d.motion({ scale: 0, fromOpacity: 0 });
    `);
    expect(issues.some((i) => i.code === "SCALE_FROM_ZERO")).toBe(true);

    const clean = critiqueSource(`
      const card = d.motion({ scale: 0.94, fromOpacity: 0 });
    `);
    expect(clean.some((i) => i.code === "SCALE_FROM_ZERO")).toBe(false);
  });

  it("flags EASE_IN_ON_ENTER and allows easeOut or easeInOut", () => {
    const bad = critiqueSource(`
      const a = d.motion({ y: 20, easing: "easeInCubic" });
    `);
    expect(bad.some((i) => i.code === "EASE_IN_ON_ENTER")).toBe(true);

    const badShort = critiqueSource(`
      const b = d.tween(0, 100, { ease: "inBack" });
    `);
    expect(badShort.some((i) => i.code === "EASE_IN_ON_ENTER")).toBe(true);

    const good = critiqueSource(`
      const a = d.motion({ y: 20, easing: "easeOutCubic", exitEasing: "easeInCubic" });
      const b = d.motion({ x: 40, easing: "easeInOutCubic" });
    `);
    expect(good.some((i) => i.code === "EASE_IN_ON_ENTER")).toBe(false);
  });

  it("flags EASE_OUT_ON_EXIT on exitEasing/exitEase or exit phase", () => {
    const bad = critiqueSource(`
      const a = d.motion({ y: 20, easing: "easeOutCubic", exitEasing: "easeOutQuad" });
    `);
    expect(bad.some((i) => i.code === "EASE_OUT_ON_EXIT")).toBe(true);

    const badExitPhase = critiqueSource(`
      const a = d.motion({ y: 20, during: "exit", ease: "outCubic" });
    `);
    expect(badExitPhase.some((i) => i.code === "EASE_OUT_ON_EXIT")).toBe(true);

    const good = critiqueSource(`
      const a = d.motion({ y: 20, easing: "easeOutCubic", exitEasing: "easeInCubic" });
    `);
    expect(good.some((i) => i.code === "EASE_OUT_ON_EXIT")).toBe(false);
  });

  it("flags UNIFORM_STAGGER on manual index delay math or stagger without delayEase", () => {
    const manual = critiqueSource(`
      const items = list.map((item, i) => d.motion({ y: 12, at: \`\${i * 0.08}s\` }));
    `);
    expect(manual.some((i) => i.code === "UNIFORM_STAGGER")).toBe(true);

    const staggerUniform = critiqueSource(`
      const p = std.stagger(items, d.in("enter"), { each: 0.08 });
    `);
    expect(staggerUniform.some((i) => i.code === "UNIFORM_STAGGER")).toBe(true);

    const withDelayEase = critiqueSource(`
      const p = std.stagger(items, d.in("enter"), { each: 0.08, delayEase: "easeOutQuad" });
      const w = std.stagger.wave(items, d.in("enter"), { each: 0.08 });
    `);
    expect(withDelayEase.some((i) => i.code === "UNIFORM_STAGGER")).toBe(false);
  });

  it("flags DOUBLE_ENTRANCE when parent Frame/Stack and direct child both pass motion", () => {
    const badTree = critiqueSource(`
      return Frame(
        { width: "fill", motion: card },
        Text({ motion: title }, "Hello"),
      );
    `);
    expect(badTree.some((i) => i.code === "DOUBLE_ENTRANCE")).toBe(true);

    const badJsx = critiqueSource(`
      return <Stack motion={card}><Text motion={title}>Hello</Text></Stack>;
    `);
    expect(badJsx.some((i) => i.code === "DOUBLE_ENTRANCE")).toBe(true);

    const goodTree = critiqueSource(`
      return Frame(
        { width: "fill", motion: card },
        Text({}, "Hello"),
      );
    `);
    expect(goodTree.some((i) => i.code === "DOUBLE_ENTRANCE")).toBe(false);
  });

  it("flags BLUR_OVER_BUDGET when animated blur exceeds 20px", () => {
    const bad = critiqueSource(`
      const card = d.motion({ blur: 24 });
    `);
    expect(bad.some((i) => i.code === "BLUR_OVER_BUDGET")).toBe(true);

    const good = critiqueSource(`
      const card = d.motion({ blur: 8 });
    `);
    expect(good.some((i) => i.code === "BLUR_OVER_BUDGET")).toBe(false);
  });

  it("flags JITTERY_TICKER on dynamic numeric formatting in Text without tabularNums or monospace", () => {
    const bad = critiqueSource(`
      return Text({ size: 48 }, \`\${Math.round(count)}%\`);
    `);
    expect(bad.some((i) => i.code === "JITTERY_TICKER")).toBe(true);

    const withTabular = critiqueSource(`
      return Text({ size: 48, tabularNums: true }, count.toFixed(1));
    `);
    expect(withTabular.some((i) => i.code === "JITTERY_TICKER")).toBe(false);

    const withMono = critiqueSource(`
      return Text({ size: 48, fontFamily: "JetBrains Mono" }, formatNumber(val));
    `);
    expect(withMono.some((i) => i.code === "JITTERY_TICKER")).toBe(false);
  });

  it("flags NO_MOTION_HIERARCHY for >=4 identical sibling motions without at/cast/stagger", () => {
    const bad = critiqueSource(`
      const m1 = d.motion({ y: 20 });
      const m2 = d.motion({ y: 20 });
      const m3 = d.motion({ y: 20 });
      const m4 = d.motion({ y: 20 });
    `);
    expect(bad.some((i) => i.code === "NO_MOTION_HIERARCHY")).toBe(true);

    const staggered = critiqueSource(`
      const m1 = d.motion({ y: 20, at: "0s" });
      const m2 = d.motion({ y: 20, at: "0.06s" });
      const m3 = d.motion({ y: 20, at: "0.12s" });
      const m4 = d.motion({ y: 20, at: "0.18s" });
    `);
    expect(staggered.some((i) => i.code === "NO_MOTION_HIERARCHY")).toBe(false);
  });

  it("flags STROBE_VELOCITY when travel per frame exceeds 1/3 canvas width", () => {
    const bad = critiqueSource(
      `const m = d.motion({ x: 1600, for: "2f" });`,
      { width: 1920, fps: 30, duration: 5 },
    );
    expect(bad.some((i) => i.code === "STROBE_VELOCITY")).toBe(true);

    const good = critiqueSource(
      `const m = d.motion({ x: 200, for: "12f" });`,
      { width: 1920, fps: 30, duration: 5 },
    );
    expect(good.some((i) => i.code === "STROBE_VELOCITY")).toBe(false);
  });

  it("flags MISSING_REDUCED_MOTION in interactive/driven templates with raw CSS transform and no reducedMotion or director", () => {
    const bad = critiqueSource(`
      export default defineInteractive({
        render(ctx) {
          return Html({ html: \`<div style="transform: translateX(\${ctx.data.x}px)"></div>\` });
        },
      });
    `);
    expect(bad.some((i) => i.code === "MISSING_REDUCED_MOTION")).toBe(true);

    const handledReduced = critiqueSource(`
      export default defineInteractive({
        render(ctx) {
          const tx = ctx.reducedMotion ? 0 : ctx.data.x;
          return Html({ html: \`<div style="transform: translateX(\${tx}px)"></div>\` });
        },
      });
    `);
    expect(handledReduced.some((i) => i.code === "MISSING_REDUCED_MOTION")).toBe(false);

    const nonInteractive = critiqueSource(`
      export default video({
        duration: "3s",
        render() {
          return Html({ html: '<div style="transform: translateX(10px)"></div>' });
        },
      });
    `);
    expect(nonInteractive.some((i) => i.code === "MISSING_REDUCED_MOTION")).toBe(false);
  });

  it("applies ruleOverrides to silence or change severity in critiqueTemplate and critiqueSource", () => {
    const template = {
      config: { fps: 30, duration: "5s", width: 1920, height: 1080 },
      render(ctx: { director: (p: Record<string, string>) => unknown }) {
        ctx.director({ enter: "0.5s", hold: "4s", exit: "0.5s" });
        return boxedHtml("<div>x</div>");
      },
    } as unknown as AnyTemplateModule;

    const source = `const card = d.motion({ scale: 0, easing: "linear" });`;
    const base = critiqueTemplate(template, { source });
    expect(base.issues.find((i) => i.code === "SCALE_FROM_ZERO")?.severity).toBe("warning");
    expect(base.issues.some((i) => i.code === "LINEAR_POSITIONAL")).toBe(true);

    const overridden = critiqueTemplate(template, {
      source,
      ruleOverrides: {
        SCALE_FROM_ZERO: "error",
        LINEAR_POSITIONAL: "off",
      },
    });
    expect(overridden.issues.find((i) => i.code === "SCALE_FROM_ZERO")?.severity).toBe("error");
    expect(overridden.issues.some((i) => i.code === "LINEAR_POSITIONAL")).toBe(false);
  });
});
