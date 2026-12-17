import {
  IndexedRaster,
  paletteBytes,
  type IndexedRasterFrame,
} from "@superimg/stdlib/pixel";

/** A detached snapshot from inspectPixels(), a sampler or a live raster. */
export interface PixelInspectorFrame {
  width: number;
  height: number;
  data: Uint8Array;
  palette: IndexedRasterFrame["palette"];
  regions?: readonly {
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
  }[];
}

/** Inspect a fixed grid. Palette edits and isolation affect only the inspector's copy. */
export function createPixelInspector(frame: PixelInspectorFrame) {
  const { width, height } = frame;
  const surface = new IndexedRaster(width, height);
  surface.update(frame);
  const { data, palette } = surface.snapshot();
  const regions = (frame.regions ?? []).map((r) => ({ ...r }));
  const original = paletteBytes(palette);
  let colors: Uint8Array = original.slice();
  const counts = new Uint32Array(256);
  for (const index of data) counts[index]!++;
  const contains = (r: (typeof regions)[number], x: number, y: number) =>
    x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height;
  function color(index: number) {
    if (!Number.isInteger(index) || index < 0 || index * 4 >= colors.length)
      throw new RangeError("Unknown palette index");
    return {
      index,
      count: counts[index]!,
      rgba: colors.slice(index * 4, index * 4 + 4),
    };
  }
  function at(x: number, y: number) {
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      x < 0 ||
      y < 0 ||
      x >= width ||
      y >= height
    )
      return null;
    return {
      x,
      y,
      ...color(data[y * width + x]!),
      regions: regions.filter((r) => contains(r, x, y)).map((r) => r.id),
    };
  }
  function setPalette(next: IndexedRasterFrame["palette"]) {
    surface.updatePalette(next);
    colors = next instanceof Uint8Array ? next.slice() : paletteBytes(next);
  }
  function rgba(isolate?: number) {
    const bytes = surface.rgba();
    if (isolate !== undefined) {
      color(isolate);
      for (let i = 0; i < data.length; i++)
        if (data[i] !== isolate) {
          for (let j = 0; j < 3; j++)
            bytes[4 * i + j] = bytes[4 * i + j]! >>> 3;
        }
    }
    return bytes;
  }
  return {
    at,
    color,
    setPalette,
    rgba,
    reset: () => setPalette(original),
    region(id: string) {
      const r = regions.find((r) => r.id === id);
      return r ? { ...r } : null;
    },
    recolor(index: number, value: string) {
      color(index);
      const next = colors.slice();
      next.set(paletteBytes([value]), index * 4);
      setPalette(next);
    },
    /** Own the canvas backing size, leaving layout and controls to the host. */
    mount(
      canvas: HTMLCanvasElement,
      onPick: (cell: NonNullable<ReturnType<typeof at>>) => void,
    ) {
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas 2D is unavailable");
      canvas.width = width;
      canvas.height = height;
      const prior = canvas.style.imageRendering;
      canvas.style.imageRendering = "pixelated";
      const image = context.createImageData(width, height);
      function pick(event: MouseEvent) {
        const box = canvas.getBoundingClientRect();
        const cell = at(
          Math.floor(((event.clientX - box.left) * width) / box.width),
          Math.floor(((event.clientY - box.top) * height) / box.height),
        );
        if (cell) onPick(cell);
      }
      let isolated: number | undefined;
      function paint() {
        image.data.set(rgba(isolated));
        context!.putImageData(image, 0, 0);
      }
      paint();
      canvas.addEventListener("click", pick);
      const stop = surface.subscribe(() => {
        if (
          isolated !== undefined &&
          isolated >= surface.snapshot().palette.length
        )
          isolated = undefined;
        paint();
      });
      return {
        isolate(index?: number) {
          if (index !== undefined) color(index);
          isolated = index;
          paint();
        },
        dispose() {
          stop();
          canvas.removeEventListener("click", pick);
          canvas.style.imageRendering = prior;
        },
      };
    },
  };
}
