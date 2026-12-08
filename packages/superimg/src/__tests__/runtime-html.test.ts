import { describe, expect, it } from "vitest";
import { googleFont, image, video, type JsonObject } from "@superimg/types";
import { Frame, Fill, Html, Image, Text } from "@superimg/stdlib/tree";
import {
  prepareEdgeStdlib,
  renderToHtml,
  type NativeRenderOptions,
} from "../runtime.html.js";
import { buildContactSheetHtml } from "../index.inspection.js";

describe("runtime/html", () => {
  it("renders an already-realized media module synchronously", () => {
    const media = image<JsonObject>({
      size: { width: 320, height: 180 },
      sample: { greeting: "sample" },
      render: (ctx) =>
        Html({
          width: "fill",
          height: "fill",
          html: `<main data-width="${ctx.width}">${ctx.data.greeting}</main>`,
        }),
    });

    const html = renderToHtml({
      media,
      data: { greeting: "runtime" },
    });

    expect(html).toContain("runtime");
    expect(html).toContain('data-width="320"');
  });

  it("provides pure edge-safe stdlib helpers synchronously without throwing", () => {
    const media = video({
      duration: "4s",
      fps: 30,
      size: { width: 320, height: 180 },
      temporal: "loop",
      render: (ctx) => {
        const clamped = ctx.std.math.clamp(2.5, 0, 1);
        const tinted = ctx.std.color.alpha("#3b82f6", 0.5);
        const osc = ctx.std.oscillate(ctx.timeline.seconds, { period: "2s", min: 0, max: 100 });
        const lp = ctx.std.loop(ctx.timeline.seconds, { period: "4s" });
        const pp = ctx.std.pingpong(ctx.timeline.seconds, { period: "2s" });
        const wig = ctx.std.wiggle(ctx.timeline.seconds, { seed: 7 });
        const shape = ctx.std.svg.shape.circle(20, 20, 10);
        return Frame(
          { width: "fill", height: "fill" },
          Fill({ color: tinted }),
          Image({ src: "/decor.png" }),
          Text(
            { color: "#fff", size: 16 },
            `${clamped}|${osc.toFixed(1)}|${lp.toFixed(2)}|${pp.toFixed(2)}|${wig.toFixed(2)}|${shape.length}`,
          ),
        );
      },
    });

    const html = renderToHtml({ media, seconds: 1 });
    expect(html).toContain("1|");
    expect(html).toContain('alt=""');
  });

  it("supports narrowing capabilities via prepareEdgeStdlib", () => {
    const media = image({
      size: { width: 100, height: 100 },
      render: (ctx) => Text({ color: ctx.std.color.alpha("#000", 0.5) }, "hi"),
    });

    expect(() =>
      renderToHtml({ media, stdlib: prepareEdgeStdlib(["math"]) }),
    ).toThrow(/was not prepared/u);
    expect(renderToHtml({ media, stdlib: prepareEdgeStdlib(["color"]) })).toContain("hi");
  });

  it("renders exact timestamps without end-of-loop snapping when snapToFrame is false", () => {
    const media = video({
      duration: "10s",
      fps: 30,
      size: { width: 200, height: 100 },
      temporal: "loop",
      render: (ctx) =>
        Text(
          { color: "#fff", size: 16 },
          `t=${ctx.timeline.seconds.toFixed(4)}|p=${ctx.timeline.progress.toFixed(4)}`,
        ),
    });

    const snapped = renderToHtml({ media, seconds: 9.95, composite: false });
    expect(snapped).toContain("t=10.0000|p=1.0000");

    const exact = renderToHtml({ media, seconds: 9.95, snapToFrame: false, composite: false });
    expect(exact).toContain("t=9.9500|p=0.9950");

    const preWrap = renderToHtml({
      media,
      seconds: 10 - 1 / 30,
      snapToFrame: false,
      composite: false,
    });
    expect(preWrap).toContain("t=9.9667|p=0.9967");

    const boundary = renderToHtml({ media, seconds: 10, snapToFrame: false, composite: false });
    expect(boundary).toContain("t=10.0000|p=1.0000");
  });

  it("builds a self-contained HTML contact sheet for editions and timestamps", () => {
    const media = video({
      duration: "4s",
      fps: 30,
      size: { width: 640, height: 360 },
      fonts: [googleFont("Inter:wght@400;700")],
      editions: {
        square: {
          size: { width: 400, height: 400 },
          render: (ctx) => Text({ color: "#fff", size: 20 }, `sq:${ctx.timeline.seconds.toFixed(2)}`),
        },
      },
      render: (ctx) => Text({ color: "#fff", size: 20 }, `w:${ctx.timeline.seconds.toFixed(2)}`),
    });

    const doc = buildContactSheetHtml(media, { times: [0, 1.5, 3.95], edition: "square" });
    expect(doc).toContain("<!DOCTYPE html>");
    expect(doc).toContain("fonts.googleapis.com/css2?family=Inter");
    expect(doc).toContain('data-edition="square"');
    expect(doc).toContain("sq:0.00");
    expect(doc).toContain("sq:1.50");
    expect(doc).toContain("sq:3.95");

    const fragment = buildContactSheetHtml(media, { times: [0, 2], document: false });
    expect(fragment).not.toContain("<!DOCTYPE html>");
    expect(fragment).toContain("w:0.00");
    expect(fragment).toContain("w:2.00");
  });

  it("preserves bare-frame output", () => {
    const media = image<JsonObject>({
      size: { width: 64, height: 32 },
      render: () => Html({ html: "<span>bare</span>" }),
    });

    const html = renderToHtml({ media, composite: false });

    expect(html).toContain("<span>bare</span>");
    expect(html).not.toContain("<!DOCTYPE html>");
  });

  it("renders a named edition directly when edition option is passed", () => {
    const media = image<JsonObject>({
      size: { width: 1920, height: 1080 },
      render: (ctx) => Html({ html: `<span>wide:${ctx.width}x${ctx.height}</span>` }),
      editions: {
        square: {
          size: { width: 1080, height: 1080 },
          render: (ctx) => Html({ html: `<span>sq:${ctx.width}x${ctx.height}</span>` }),
        },
      },
    });

    const squareHtml = renderToHtml({ media, edition: "square", composite: false });
    expect(squareHtml).toContain("sq:1080x1080");
    expect(squareHtml).not.toContain("wide:");

    expect(() => renderToHtml({ media, edition: "missing" })).toThrow(/Unknown edition "missing"/u);
  });

  it("forwards onReport so hosts observe ctx.report() facts without monkey-patching ctx", () => {
    const media = video<JsonObject>({
      size: { width: 320, height: 180 },
      fps: 25,
      duration: "2.2s",
      render(ctx) {
        ctx.report("shot", "opening");
        ctx.report("frame", ctx.timeline.frame);
        return Html({ html: `<span>f:${ctx.timeline.frame}/${ctx.timeline.totalFrames}</span>` });
      },
    });
    const observed: Array<[string, unknown]> = [];
    const html = renderToHtml({
      media,
      seconds: 0,
      composite: false,
      onReport: (key, value) => observed.push([key, value]),
    });
    expect(html).toContain("f:0/55");
    expect(observed).toEqual([
      ["shot", "opening"],
      ["frame", 0],
    ]);
  });

  it("rejects author source instead of loading a compiler", () => {
    expect(() =>
      renderToHtml({
        media: "export default image({})" as unknown as NativeRenderOptions["media"],
      }),
    ).toThrow(/already-realized media module/u);
  });
});

const media = image({ render: () => Html({ html: "typed" }) });
const moduleInput: NativeRenderOptions["media"] = media;
void moduleInput;

// Source compilation belongs to compiler-enabled hosts, not runtime/html.
// @ts-expect-error runtime/html accepts only already-realized media modules.
const sourceInput: NativeRenderOptions["media"] = "export default image({})";
void sourceInput;
