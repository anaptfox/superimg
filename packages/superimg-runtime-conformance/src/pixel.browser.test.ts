import { page } from "vitest/browser";
import { expect, it } from "vitest";
import { Frame, Raster, RasterSurface, video } from "@foxworth/superimg";
import { captureFrame } from "@foxworth/superimg/browser-export";
import { IndexedRaster, pixels, sprite } from "@foxworth/superimg/pixel";
import { createDomPlayer } from "@foxworth/superimg/player";
import traces from "./fixtures/pixel-traces.json";

it("draws live indices at whole backing pixels and restores the host's canvas state", () => {
  const output = document.createElement("canvas");
  output.width = 13;
  output.height = 11;
  const ctx = output.getContext("2d")!;
  const live = new IndexedRaster(3, 2);
  const board = pixels(3, 2);
  board.stamp(sprite({ rows: ["R.B", "B.."], palette: {
    R: "#ff0000", B: "#0000ff", ".": "transparent",
  } }), 0, 0);
  live.update(board.snapshot());
  ctx.translate(2, 3);
  function check(palette: number[][], cells: number[]) {
    ctx.clearRect(-2, -3, output.width, output.height);
    const fit = live.draw(ctx)!;
    expect(fit.scale).toBe(4);
    expect(ctx.getTransform().e).toBe(2);
    expect(ctx.imageSmoothingEnabled).toBe(true);
    const result = ctx.getImageData(0, 0, output.width, output.height).data;
    const expected = new Uint8ClampedArray(result.length);
    for (let y = 1; y < 9; y++) {
      for (let x = 0; x < 12; x++) {
        const cell = Math.floor((y - 1) / 4) * 3 + Math.floor(x / 4);
        expected.set(palette[cells[cell]!]!, (y * output.width + x) * 4);
      }
    }
    expect(result).toEqual(expected);
  }
  const original = [[0,0,0,0], [255,0,0,255], [0,0,255,255]];
  const cells = [1,0,2,2,0,0];
  check(original, cells);
  check(original, cells);
  const changed = [[0,0,0,0], [255,0,0,128], [0,255,0,255]];
  live.updatePalette(new Uint8Array(changed.flat()));
  check(changed, cells);
  live.update({ data: new Uint8Array([2,0,1,255,0,0,1]), stride: 4, palette: new Uint8Array(changed.flat()) });
  check(changed, [2,0,1,0,0,1]);
});

const grid = { width: 24, height: 18 };
const palette = ["#102035", "#56dfbc", "#fff1bd", "#ff765b", "#5570a1"];
const source = "game-screen";
const cell = 4;
const size = { width: grid.width * cell, height: grid.height * cell };

// Independent of the raster color parser, snapshot and canvas implementation.
function checkPixels(actual: ImageData, indices: Uint8Array, scale: number, label: string) {
  expect([actual.width, actual.height]).toEqual([grid.width * scale, grid.height * scale]);
  const colors = palette.map(color => Number.parseInt(color.slice(1), 16));
  for (let y = 0; y < actual.height; y++) {
    for (let x = 0; x < actual.width; x++) {
      const i = (actual.width * y + x) * 4;
      const index = indices[Math.floor(y / scale) * grid.width + Math.floor(x / scale)]!;
      const rgb = actual.data[i]! * 65536 + actual.data[i + 1]! * 256 + actual.data[i + 2]!;
      if (rgb !== colors[index] || actual.data[i + 3] !== 255) {
        throw new Error(`${label} pixel (${x}, ${y}) expected ${palette[index]}, got ${actual.data.slice(i, i + 4)}`);
      }
    }
  }
}

async function readPng(blob: Blob) {
  expect(blob.type).toBe("image/png");
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0);
    return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}

for (const name of ["catch", "snake", "diffusion"] as const) {
  const frames = traces[name].map(value => Uint8Array.from(atob(value), c => c.charCodeAt(0)));

  it(`presents every ${name} frame on the DOM player`, async () => {
    expect(new Set(traces[name]).size).toBeGreaterThan(1);
    const container = document.body.appendChild(document.createElement("div"));
    container.style.cssText = `width:${size.width}px;height:${size.height}px`;
    const player = createDomPlayer({ container, audio: false });
    const raster = new IndexedRaster(grid.width, grid.height);
    try {
      const release = player.bindRaster(source, raster);
      raster.update({ data: frames[0]!, palette });
      const loaded = await player.load(video({
        size, fps: 24, duration: "2f",
        render: () => Frame(size, RasterSurface({ ...grid, source, entity: "screen", cell })),
      }));
      expect(loaded.status).toBe("success");
      const root = container.querySelector("iframe")!.contentDocument!;
      const canvas = root.querySelector<HTMLCanvasElement>(`canvas[data-superimg-raster="${source}"]`)!;
      expect(canvas).toBeTruthy();
      expect(getComputedStyle(canvas).imageRendering).toBe("pixelated");
      expect(player.hitTest(0.5, 0.5).some(match => match.entity === "screen")).toBe(true);
      const context = canvas.getContext("2d")!;
      const first = player.snapshotFrame()!;
      frames.forEach((data, frame) => {
        if (frame) raster.update({ data, palette });
        checkPixels(context.getImageData(0, 0, canvas.width, canvas.height), data, 1, `${name} live ${frame}`);
      });
      // Readback alone misses browsers that composite the fallback subtree.
      expect(container.querySelector("iframe")!.sandbox.contains("allow-scripts")).toBe(false);
      for (const data of [frames[0]!, frames.at(-1)!]) {
        raster.update({ data, palette });
        await root.querySelector<HTMLImageElement>("canvas img")?.decode();
        const png = await page.screenshot({ element: container, save: false });
        const blob = await (await fetch("data:image/png;base64," + png)).blob();
        checkPixels(await readPng(blob), data, cell, name + " visible");
      }
      const last = player.snapshotFrame()!;
      release();
      expect(() => player.snapshotFrame()).toThrow(/game-screen/);
      // Frozen snapshots stay portable after later writes and unbinding.
      for (const [frame, snapshot] of [[0, first], [frames.length - 1, last]] as const) {
        const png = await captureFrame(snapshot, { smoothing: false });
        checkPixels(await readPng(png), frames[frame]!, cell, `${name} frozen ${frame}`);
      }
    } finally {
      player.dispose();
      container.remove();
    }
  });

  it(`exports lossless ${name} replay snapshots after reverse seeks`, async () => {
    const container = document.body.appendChild(document.createElement("div"));
    container.style.cssText = `width:${size.width}px;height:${size.height}px`;
    const player = createDomPlayer({ container, audio: false });
    try {
      const replay = await player.load(video({
        size: grid, fps: 24, duration: `${frames.length}f`,
        render: ({ timeline }) => Frame(grid, Raster({ ...grid, data: frames[timeline.frame]!, palette, cell: 1 })),
      }));
      expect(replay.status).toBe("success");
      for (let frame = frames.length - 1; frame >= 0; frame--) {
        await player.seek({ frame });
        const accepted = player.acceptedFrame!;
        expect(accepted.frame).toBe(frame);
        const png = await captureFrame(accepted, { format: "png", scale: cell, smoothing: false });
        checkPixels(await readPng(png), frames[frame]!, cell, `${name} PNG ${frame}`);
      }
    } finally {
      player.dispose();
      container.remove();
    }
  }, 30_000);
}

it("composites dense studies and palette changes inside a script-disabled player", async () => {
  const { studies, width, height } = await import("../pixel-replay/studies.js");
  const container = document.body.appendChild(document.createElement("div"));
  container.style.cssText = `width:${width}px;height:${height}px`;
  const player = createDomPlayer({ container, audio: false });
  const raster = new IndexedRaster(width, height);
  const data = new Uint8Array(width * height);
  try {
    player.bindRaster(source, raster);
    const size = { width, height };
    const loaded = await player.load(video({
      size, fps: 24, duration: "10s",
      render: () => Frame(size, RasterSurface({ ...size, source, cell: 1 })),
    }));
    expect(loaded.status).toBe("success");
    const iframe = container.querySelector("iframe")!;
    expect(iframe.sandbox.contains("allow-scripts")).toBe(false);
    for (const study of studies) {
      study.program.createSampler().sampleInto(67, data);
      raster.update({ data, palette: study.palettes[0] });
      for (const palette of study.palettes) {
        raster.updatePalette(palette);
        await iframe.contentDocument!.querySelector<HTMLImageElement>("canvas img")?.decode();
        const png = await page.screenshot({ element: container, save: false });
        const image = await readPng(await (await fetch("data:image/png;base64," + png)).blob());
        expect([image.width, image.height]).toEqual([width, height]);
        for (let i = 0; i < image.data.length; i++) {
          if (image.data[i] !== palette[4 * data[i >> 2]! + i % 4]) {
            throw new Error(`${study.name} visible byte mismatch at ${i}`);
          }
        }
      }
    }
  } finally {
    player.dispose();
    container.remove();
  }
});

it("reproduces all 720 original index planes in WebKit", async () => {
  const { studies, frames, length } = await import("../pixel-replay/studies.js");
  const { originals } = await import("../pixel-replay/originals.js");
  const batch = new Uint8Array(frames * length);
  for (const study of studies) {
    const sampler = study.program.createSampler();
    for (let frame = 0; frame < frames; frame++) {
      sampler.sampleInto(frame, batch.subarray(frame * length, (frame + 1) * length));
    }
    const digest = await crypto.subtle.digest("SHA-256", batch);
    const hex = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
    expect(hex, study.name).toBe(originals[study.name]);
  }
}, 30000);
