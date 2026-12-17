import { describe, expect, it } from "vitest";
import { createSuperimgPlugin as browserPlugin } from "./plugin.browser.js";
import { createSuperimgPlugin as nodePlugin } from "./plugin.js";
import { buildSuperimgPlugin, STDLIB_NOOP_ID } from "./plugin.shared.js";

describe("pixel authoring imports", () => {
  it("resolves the packaged module and executes the standalone browser virtual module", async () => {
    const name = "@foxworth/superimg/pixel";
    expect(nodePlugin().resolveId(name)).toMatch(/pixel\.js$/);
    const browser = browserPlugin();
    const source = browser.load(browser.resolveId(name)!);
    expect(source).toBeTruthy();
    const api = await import(`data:text/javascript;base64,${Buffer.from(source!).toString("base64")}`);
    const drawing = api.pixels(2, 1);
    drawing.pixel(1, 0, "#ff0000");
    expect([...drawing.snapshot().data]).toEqual([0, 1]);
    expect(api.RasterSurface({ source: "board", width: 2, height: 1, cell: 4 }).props)
      .toMatchObject({ src: "board", pixelArt: true, width: 8, height: 4 });
  });

  it.each(["@foxworth/superimg", "@foxworth/superimg/pixel"])("samples procedural frames from %s", async name => {
    const browser = browserPlugin();
    const source = browser.load(browser.resolveId(name)!);
    expect(source).toBeTruthy();
    const api = await import(`data:text/javascript;base64,${Buffer.from(source!).toString("base64")}`);
    expect(typeof api.Pixels).toBe("function");
    expect(api.palette({ day: ["#fff"] }).at("day")).toEqual(Uint8Array.of(255, 255, 255, 255));
    const sampler = api.definePixels({
      width: 2, height: 1, palette: ["#000", "#fff"],
      sampleInto({ data, frame }: { data: Uint8Array; frame: number }) { data[frame % 2] = 1; },
    }).createSampler();
    expect([...sampler.snapshot(1).data]).toEqual([0, 1]);
  });

  it("diagnoses a missing pixel module", () => {
    const plugin = buildSuperimgPlugin({
      resolveSuperimg: () => "root",
      resolveInteractive: () => "interactive",
      resolveStdlibSubpath: () => STDLIB_NOOP_ID,
    });
    expect(() => plugin.resolveId("@foxworth/superimg/pixel")).toThrow(/pixel is unavailable/);
  });
});
