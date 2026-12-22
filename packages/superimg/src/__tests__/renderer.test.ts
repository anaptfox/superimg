import { expect, it } from "vitest";
import { googleFont, video } from "@superimg/types";
import { Text } from "@superimg/stdlib/tree";
import { createRenderer, describeEdgeStdlib, prepareEdgeStdlib, renderToHtml } from "../runtime.html.js";
import { sequence } from "../index.compose.js";
import { lottiePack } from "../index.stdlib.lottie.js";
import { mermaidPack } from "../index.stdlib.mermaid.js";
import { rough } from "../index.stdlib.rough.js";
import { date } from "../index.stdlib.date.js";
import { code } from "../index.stdlib.code.js";
import { viz } from "../index.stdlib.viz.js";
import { katex } from "../index.stdlib.katex.js";

const path = "M0 0 L100 0 L100 50 Z";
const sketch = video({
  duration: "2s", fps: 12, requires: { stdlib: ["rough"] },
  render({ std: s, director }) {
    const { rough: pen } = s.svg;
    const ink = pen.path(path, { seed: 7 });
    director({ intro: "100%" });
    return Text({}, String(ink.length));
  },
});

it("preflights hidden requirements without rendering, then probes using that renderer", () => {
  const base = createRenderer();
  expect(base.check(sequence([{ id: "sketch", content: sketch }])).missing).toContain("rough");
  expect(base.check(sketch)).toMatchObject({ ok: false, missing: ["rough"], complete: false });
  expect(base.describe(sketch, { probePhases: true })).toMatchObject({
    phaseProbe: { status: "unavailable", capability: "rough" },
  });
  expect(() => base.html(sketch)).toThrow(/stdlib\/rough/);
  const host = createRenderer({ packs: [rough] });
  expect(host.check(sketch).ok).toBe(true);
  expect(host.describe(sketch, { probePhases: true })).toMatchObject({
    phaseProbe: { status: "ok" }, phases: [{ name: "intro", startSeconds: 0, endSeconds: 2 }],
  });
  expect(host.html(sketch)).toContain(String(rough.path(path, { seed: 7 }).length));
  expect(host.stdlib.svg.rough.path(path, { seed: 7 })).toBe(rough.path(path, { seed: 7 }));
  expect(() => base.html(sketch)).toThrow(/not prepared/);
});

it("reports installed capabilities and never substitutes blank metadata", () => {
  const base = prepareEdgeStdlib(["math"]);
  expect(describeEdgeStdlib(base)).toContain("interpolate");
  expect(describeEdgeStdlib(base)).not.toContain("color");
  expect(() => base.viz.katexCss).toThrow(/katex/);
  expect(() => base.viz.LOTTIE_VERSION).toThrow(/lottie/);
  const std = prepareEdgeStdlib({ packs: [date, code, viz, katex, lottiePack, mermaidPack] });
  expect(std.viz.LOTTIE_VERSION).toBe(lottiePack.LOTTIE_VERSION);
  expect(std.viz.mermaid("<svg></svg>")).toContain("<svg");
  expect(std.date.toISO(0)).toContain("1970");
  expect(std.code.highlight("const x = 1", { lang: "ts" })).toContain("const");
  expect(std.viz.scale.linearScale([0, 1], [0, 4])(0.5)).toBe(2);
  expect(std.viz.katexCss).toBe(katex.css);
  expect(std.viz.equation("x")).toContain("katex");
});

it("resolves canvas, poster, assets, fonts and motion with one render per request", () => {
  let calls = 0;
  const media = video({
    duration: "10s", fps: 30, poster: "2s", fonts: [googleFont("Inter")],
    assets: { logo: { url: "/logo.png" } },
    editions: { card: { size: { width: 400, height: 200 } } },
    render(ctx) {
      calls++;
      return Text({}, [ctx.timeline.seconds, ctx.asset("logo"), ctx.assets.logo?.url, ctx.reducedMotion].join("|"));
    },
  });
  const host = createRenderer({
    reducedMotion: true, assetResolver: name => "/static/" + name,
    assets: { logo: { type: "image", width: 10, height: 10, url: "/logo.png", mimeType: "image/png", size: 12 } },
  });
  expect(host.check(media)).toMatchObject({ assets: ["logo"], fonts: ["Inter"] });
  const poster = host.poster(media, { sampling: "exact", edition: "card", label: "A & B" });
  expect(poster).toContain("aspect-ratio:400/200");
  expect(poster).toContain("A &amp; B");
  expect(poster).toContain("2|/static/logo|/logo.png|true");
  expect(calls).toBe(1);
  const result = host.render(media, { at: { seconds: 9.95 }, sampling: "exact", edition: "card" });
  expect(result).toMatchObject({ canvas: { width: 400, height: 200 }, fonts: ["Inter"] });
  expect(result.html).toContain("9.95|");
  expect(host.html(media, { at: { seconds: 9.95 } })).toContain("10|");
  expect(() => renderToHtml({ media, at: { frame: 1 }, seconds: 2 })).toThrow(/exactly one/);
  expect(() => host.html(media, { at: { frame: -1 } })).toThrow(RangeError);
});

it("reports partial phase evidence and preserves missing-pack error fields", () => {
  const media = video({
    duration: "1s", render(ctx) {
      ctx.director({ hold: "100%" });
      return Text({}, ctx.std.code.getThemes().join(","));
    },
  });
  const host = createRenderer();
  expect(host.describe(media, { probePhases: true })).toMatchObject({
    phaseProbe: { status: "partial", capability: "code" }, phases: [{ name: "hold" }],
  });
  expect(() => host.html(media)).toThrow(expect.objectContaining({
    code: "SUPERIMG_STDLIB_MISSING", capability: "code", remediation: expect.stringContaining("stdlib/code"),
  }));
});
