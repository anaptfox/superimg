// @vitest-environment happy-dom
// @vitest-environment-options {"settings":{"enableIframePageLoading":true}}

import { StrictMode, createElement, createRef } from "react";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { video } from "@superimg/types";
import { IndexedRaster, RasterSurface } from "@superimg/stdlib/pixel";
import { PassivePlayer, type PlayerRef } from "./PassivePlayer.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("binds on mount, replaces resources without reloading and freezes the current pixels on demand", async () => {
  const clearRect = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ clearRect } as unknown as CanvasRenderingContext2D);
  const media = video({
    size: { width: 12, height: 6 }, duration: "2f", fps: 10,
    render: () => RasterSurface({ source: "screen", width: 2, height: 1, cell: 6 }),
  });
  function makeRaster() {
    const raster = new IndexedRaster(2, 1);
    vi.spyOn(raster, "draw").mockReturnValue(null);
    raster.update({ data: new Uint8Array([0, 1]), palette: ["#fff", "#000"] });
    return raster;
  }
  const a = makeRaster(), b = makeRaster();
  const ref = createRef<PlayerRef>();
  const view = (raster?: IndexedRaster) => createElement(StrictMode, null, createElement(PassivePlayer, {
    media, ref, playerMode: "dev", ...(raster ? { rasters: { screen: raster } } : {}),
  }));
  const screen = render(view(a));
  await waitFor(() => expect(ref.current?.isReady).toBe(true));
  const accepted = ref.current!.acceptedFrame;
  expect(a.draw).toHaveBeenCalledOnce();
  expect(accepted?.html).toContain("<canvas");
  const still = ref.current!.captureStillHtml();
  expect(still).toContain("data:image/png;base64,");
  expect(ref.current!.snapshotFrame()?.compositeHtml).toBe(still);
  a.updatePalette(["#f00", "#000"]);
  expect(ref.current!.captureStillHtml()).not.toBe(still);
  expect(a.draw).toHaveBeenCalledTimes(2);
  screen.rerender(view(a));
  expect(a.draw).toHaveBeenCalledTimes(2);
  screen.rerender(view(b));
  expect(b.draw).toHaveBeenCalledOnce();
  expect(ref.current!.acceptedFrame).toBe(accepted);
  expect(ref.current!.captureStillHtml()).toBe(still);
  a.updatePalette(["#0f0", "#000"]);
  expect(a.draw).toHaveBeenCalledTimes(2);
  screen.rerender(view());
  expect(() => ref.current!.snapshotFrame()).toThrow(/without a bound frame/);
  screen.rerender(view(b));
  screen.unmount();
  b.updatePalette(["#00f", "#000"]);
  expect(b.draw).toHaveBeenCalledTimes(2);
});
