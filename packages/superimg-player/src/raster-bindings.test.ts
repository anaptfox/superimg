/** @vitest-environment happy-dom */

import { afterEach, describe, expect, it, vi } from "vitest";
import { video } from "@superimg/types";
import { RasterSurface } from "@superimg/stdlib/pixel";
import { createDomPlayer } from "./dom-player.js";
import { Player } from "./player.js";

const source = "tile #1 [slot]";
const clip = (width = 2) => video({
  size: { width: 12, height: 6 }, duration: "3f", fps: 10,
  render: ({ timeline }) => RasterSurface({
    source: timeline.frame === 1 ? "other" : source, width, height: 1, cell: 6,
  }),
});

function resource() {
  const callbacks = new Set<() => void>();
  return {
    width: 2, height: 1, ready: true,
    draw: vi.fn(() => null),
    toDataURL: vi.fn(() => "data:image/png;base64,AAAA"),
    subscribe(callback: () => void) {
      callbacks.add(callback);
      return () => callbacks.delete(callback);
    },
    update() { callbacks.forEach(fn => fn()); },
    callbacks,
  };
}

function mount(kind: "dom" | "player") {
  const host = document.body.appendChild(document.createElement("div"));
  const options = { container: host, playerMode: "dev" as const };
  const player = kind === "dom" ? createDomPlayer(options) : new Player(options);
  const clearRect = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ clearRect } as unknown as CanvasRenderingContext2D);
  return { host, player, clearRect };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe.each(["dom", "player"] as const)("%s live raster bindings", kind => {
  it("paints resources across clip changes, seeks and same-frame updates, then releases them", async () => {
    const { player, clearRect } = mount(kind);
    const raster = resource();
    try {
      player.bindRaster(source, raster);
      expect(player.snapshotFrame()).toBeNull();
      expect((await player.load(clip())).status).toBe("success");
      expect(raster.draw).toHaveBeenCalledOnce();
      const revision = player.acceptedFrame?.revision;
      raster.update();
      expect(raster.draw).toHaveBeenCalledTimes(2);
      expect(player.acceptedFrame?.revision).toBe(revision);
      await player.seek({ frame: 1 });
      expect(clearRect).toHaveBeenLastCalledWith(0, 0, 2, 1);
      raster.update();
      expect(raster.draw).toHaveBeenCalledTimes(2);
      expect(() => player.snapshotFrame()).toThrow(/other/);
      await player.seek({ frame: 2 });
      expect(raster.draw).toHaveBeenCalledTimes(3);
      expect((await player.load(clip())).status).toBe("success");
      expect(raster.draw).toHaveBeenCalledTimes(4);
      expect(raster.toDataURL).not.toHaveBeenCalled();
      const snapshot = player.snapshotFrame()!;
      expect(snapshot.html).toContain("data:image/png;base64,AAAA");
      expect(snapshot.compositeHtml).toContain("pixelated");
      expect(snapshot.compositeHtml).not.toContain("<canvas");
      expect(raster.toDataURL).toHaveBeenCalledOnce();
      expect(player.acceptedFrame?.html).toContain("<canvas");
      raster.toDataURL.mockReturnValue("data:image/png;base64,BBBB");
      raster.update();
      expect(snapshot.compositeHtml).toContain("AAAA");
      expect(player.snapshotFrame()?.compositeHtml).toContain("BBBB");
    } finally { player.dispose(); }
    expect(raster.callbacks.size).toBe(0);
    expect(() => player.bindRaster(source, raster)).toThrow(/disposed/);
  });

  it("updates and clears the visible image when the browser lays out canvas children", async () => {
    const { player, host } = mount(kind);
    const raster = resource();
    try {
      expect((await player.load(clip())).status).toBe("success");
      const doc = host.querySelector("iframe")!.contentDocument!;
      const canvas = doc.querySelector("canvas")!;
      vi.spyOn(doc.defaultView!.HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(1);
      const release = player.bindRaster(source, raster);
      expect(canvas.querySelector("img")?.src).toContain("AAAA");
      await player.seek({ frame: 1 });
      await player.seek({ frame: 2 });
      expect(raster.toDataURL).toHaveBeenCalledOnce();
      raster.toDataURL.mockReturnValue("data:image/png;base64,BBBB");
      raster.update();
      expect(canvas.querySelector("img")?.src).toContain("BBBB");
      release();
      expect(canvas.querySelector("img")).toBeNull();
    } finally { player.dispose(); }
  });

  it("validates dimensions before replacing a load or resource and ignores stale unbinds", async () => {
    const { player, host, clearRect } = mount(kind);
    const first = resource();
    const next = resource();
    try {
      expect((await player.load(clip())).status).toBe("success");
      const iframe = host.querySelector("iframe");
      expect(() => player.bindRaster(" ", first)).toThrow(/nonempty/);
      const release = player.bindRaster(source, first);
      expect(() => player.bindRaster(source, { ...next, width: 3 })).toThrow(/2×1/);
      expect((await player.load(clip(3))).status).toBe("error");
      expect(host.querySelector("iframe")).toBe(iframe);
      first.update();
      expect(first.draw).toHaveBeenCalledTimes(2);
      next.ready = false;
      const off = player.bindRaster(source, next);
      expect(first.callbacks.size).toBe(0);
      expect(() => player.snapshotFrame()).toThrow(/without a bound frame/);
      release();
      next.ready = true;
      next.update();
      expect(next.draw).toHaveBeenCalledOnce();
      clearRect.mockClear();
      off();
      off();
      expect(clearRect).toHaveBeenCalledOnce();
      expect(next.callbacks.size).toBe(0);
      expect(() => player.snapshotFrame()).toThrow(/without a bound frame/);
    } finally { player.dispose(); }
  });
});
