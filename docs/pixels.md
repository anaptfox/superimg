# Indexed pixels

Choose `Pixels(ctx, options)` for an indexed layer on the video clock. Choose `definePixels` for a sampler when the host owns the clock. Both use one byte per cell and up to 256 straight RGBA colors.

## Animate a grid inside a video

This clip holds the drawing still for two seconds while changing the palette. The named point follows the same clock as its surrounding drawing. The camera magnifies that point with nearest-neighbor sampling.

```ts
import { Frame, video } from "@foxworth/superimg";
import { Pixels, palette } from "@foxworth/superimg/pixel";

const light = palette({
  noon: ["#9ce5ff", "#183065", "#ffffac"],
  dusk: ["#411945", "#a63e61", "#ffcc4b"],
}, { lamp: 2 });

export default video({
  size: { width: 640, height: 360 }, fps: 24, duration: "6s",
  render(ctx) {
    const director = ctx.director({ enter: "2s", freeze: "2s", exit: "2s" });
    const colors = light.track(ctx.time.seconds, [
      { at: 2, value: "noon" },
      { at: 4, value: "dusk", ease: "smooth" },
    ]);
    return Frame({ width: 640, height: 360 }, Pixels(ctx, {
      id: "harbor", width: 160, height: 90, scale: 4,
      director, palette: colors, names: light.names,
      render({ draw, camera, time, data }) {
        const world = time.pauseDuring("freeze");
        const x = Math.round(56 + world.seconds * 12);
        data.fill(1, 60 * 160);
        draw.rect(x - 6, 56, 13, 6, 1);
        draw.line(x, 44, x, 56, 1);
        draw.pixel(x, 44, light.color("lamp"), { id: "mast" });
        camera.track("mast", { zoom: [1, 2], progress: world.progress });
        draw.text(80, 76, "HARBOR", 2, { align: "center" });
      },
    }));
  },
});
```

Use a positive integer `scale` for the number of output pixels along each cell edge. The indexed buffer starts at zero for every render. Writes are synchronous. A named phase passed to `pauseDuring` holds the first frame of that phase and removes its duration from the returned clock. Keep using `ctx.time` for animation that should continue through the hold.

The drawing helpers use logical cell coordinates. Use `draw.circle`, `draw.oval`, `draw.polygon` or the raw `data` plane. Stamp a prepared `{width,height,data}` with `draw.sprite(source, {x,y,rotation,scale,transparent:0})`. Rotation uses radians. `transparent` identifies the skipped index. To author static sprites outside the render, use `pixelPen(data,width,height)`. Bitmap text uses a built-in uppercase face and substitutes a question mark for unsupported characters.

Use `draw.anchor(id,x,y)` or `draw.region(id,x,y,width,height)` for additional annotations. Camera transforms apply immediately to prior drawing and visible regions. Use `camera.focus("mast",{zoom:3})` for a single scale or `camera.track` for exponential zoom interpolation. Draw fixed labels afterwards. A tracked name must be visible at the time of the call.

## Inspect an authored frame in a browser

```ts
import { inspectPixels } from "@foxworth/superimg/runtime";
import { createPixelInspector } from "@foxworth/superimg/pixel";

const frame = inspectPixels(film, { id: "harbor", frame: 48 });
const inspector = createPixelInspector(frame);
const view = inspector.mount(canvas, cell => {
  console.log(cell.x, cell.y, cell.index, cell.count, cell.regions);
  view.isolate(cell.index);
});
inspector.recolor(frame.names!.lamp!, "#ff4973");
view.isolate(); // Restore other colors to full brightness.
// When the host unmounts the canvas, call view.dispose().
```

The inspector owns a copy. `setPalette` and `recolor` repaint mounted canvases without changing the authored frame. The host owns layout and controls. Use `reset()` to restore the original palette, `at(x,y)` to query a cell and `region(id)` to locate an annotation.

For ordinary movie export use `exportMedia(planOutputs(film, { format: "mp4" }))`. File-based projects with relative audio or assets should load the value through `loadNodeMediaValue` from `@foxworth/superimg-node/source` first. See the [Afterglow II end-to-end example](../examples/showcase/afterglow/README.md) and [pixel verification guide](pixel-review.md).

To verify a localized color edit on an `inspectPixels()` snapshot before exporting, call `checkPixelLocality(snapshot, { targetId, rgba, scope })` from `@foxworth/superimg/runtime` (`scope: "cell" | "shared"`). It checks authored RGBA8 expansion across the grid and reports `changed`, `collateral`, `affectedRegions`, and `firstMismatch`. After exporting before/after movies, pair it with `checkDeliveredVisibility(before, after, { frames, probes })` from `@foxworth/superimg-node/review` to confirm that target patches visibly changed in decoded H.264 pixels while control patches stayed stable.

## Drive indexed grids from procedural fields, simulations, and timelines

Pure procedural primitives from `@foxworth/superimg/stdlib` compose cleanly with `Pixels()` and `definePixels()`:

- **`field(fn)`**: Compose scalar fields (`field.noise`, `field.fbm`, `field.wave`, `field.gradient`, `field.radial`, `field.hash`, `field.constant`, `field.combine`, plus `.warp()`, `.quantize()`, `.clamp()`) and write directly into an indexed `Uint8Array` via `.sampleInto(data, width, height, t, paletteIndices, mask?)`.
- **`simulation(spec)`**: Step deterministic physics or cellular automata with fixed substeps, automatic checkpoints, and event-tape replay, then render `sim.at(frame)` into the indexed plane on any seek order.
- **`timeline(fps, layout)`**: Use `cut.clock(frame, { pause: ["freeze"] })` to synchronize world holds across indexed layers, `createCamera()` moves, and `synthesizeAudio()` cues, and pass `cut.range(phase)` straight into `checkDeliveredVisibility()`.

## Define a procedural source

Use `definePixels` from the root package or the pixel entry for random access by frame. A sampler owns prepared geometry and scratch. The caller owns the output plane and chooses the clock.

```ts
import { definePixels, Raster } from "@foxworth/superimg";
import { IndexedRaster } from "@foxworth/superimg/pixel";

const wave = definePixels({
  width: 320, height: 180, palette: ["#102035", "#ffb953"],
  prepare: () => Float64Array.from({ length: 320 }, (_, x) => x / 18),
  sampleInto({ frame, data, width }, phase) {
    for (let x = 0; x < width; x++) {
      const y = Math.round(90 + 60 * Math.sin(phase[x]! + frame / 12));
      data[y * width + x] = 1;
    }
  },
});
const sampler = wave.createSampler();
const indices = new Uint8Array(wave.width * wave.height);
const palette = wave.palette;
const live = new IndexedRaster(wave.width, wave.height);
sampler.sampleInto(30, indices);
live.update({ data: indices, palette });
const still = Raster({ ...sampler.snapshot(30), cell: 3 });
```

Supply exactly one byte per cell in row-major order. Each call clears the plane to index zero before invoking the synchronous callback. Use nonnegative safe integer frames and discard the plane on failure. Keep the callback independent of sample order and never retain the output view. A sampler can revisit any frame without advancing a simulation. Use a separate sampler per concurrent consumer. The palette getter returns an owned RGBA8 copy. Cache it for playback. A snapshot owns its data and can be passed to `Raster`.

## Author a portable frame

Save this as `spark.media.ts`. The sprite can be shared. Each render creates its own drawing, so seeking to a frame gives the same result.

```ts
import { Frame, image, Raster } from "@foxworth/superimg";
import { pixels, sprite } from "@foxworth/superimg/pixel";

const spark = sprite({
  rows: [".+.", "+*+", ".+."],
  palette: { ".": "transparent", "+": "#ffc45c", "*": "#fff" },
});

export default image({
  size: { width: 96, height: 72 },
  render() {
    const board = pixels(24, 18, ["#142039"]);
    board.line(0, 15, 23, 15, "#64859a");
    board.stamp(spark, 9, 6, { scale: 2 });
    return Frame({ width: 96, height: 72 }, Raster({ ...board.snapshot(), cell: 4 }));
  },
});
```

- Coordinates start at the top left. Use integer cells and a palette index or a color in hex, RGB, HSL or `transparent`. Each sprite row has the same number of printable ASCII symbols. Transparent sprite cells leave the destination alone. Other cells replace it.
- Use `clear`, `pixel`, `line`, filled `rect` and `circle`, `stamp` and `tile`. Set a clip with `clip(x, y, width, height)` and reset it with `clip()`. Use `remap(index, color)` or `palette(colors)` to recolor existing cells.
- `snapshot()` owns its indices and palette. `diff(before, after)` reports the count and bounding box of changed colors, including palette changes. For a standalone video, reconstruct each frame from recorded input or state and pass its snapshot to the existing `Raster()` helper.

## Present a live buffer

Use one byte per cell in row-major order and 1–256 straight-alpha sRGB palette entries in R, G, B, A byte order. `paletteBytes(colors)` converts a string palette. Optional `stride` is the distance in bytes between row starts. Padding is ignored and the last row needs only its visible cells.

Keep one resource per surface. Successful updates own their data, so the producer can reuse its buffers. An invalid update throws and leaves the previous frame intact. Compare `indexRevision` and `paletteRevision` independently. Use `updatePalette` after the first frame for color changes alone.

### Web player and React

`RasterSurface` is available from the root authoring package and the pixel entry. The composition controls placement, identity and motion. The host binds the changing bytes once per player. Each matching image becomes a canvas at source resolution.

```ts
import { Frame, RasterSurface, video } from "@foxworth/superimg";
import { IndexedRaster } from "@foxworth/superimg/pixel";
import { createDomPlayer } from "@foxworth/superimg/player";
import { captureFrame } from "@foxworth/superimg/browser-export";

const size = { width: 384, height: 288 };
const media = video({
  size, fps: 12, duration: "48f",
  render: () => Frame(size, RasterSurface({
    source: "board", entity: "screen", width: 24, height: 18, cell: 16,
  })),
});

const player = createDomPlayer({ container: "#preview" });
const board = new IndexedRaster(24, 18);
const release = player.bindRaster("board", board);
board.update({ data: new Uint8Array(24 * 18), palette: ["#102035", "#56dfbc"] });
await player.load(media);

// Update the same resource on the host clock, even when the player is paused.
board.updatePalette(["#00334a", "#ffcc00"]);
const frozen = player.snapshotFrame();
if (frozen) {
  const png = await captureFrame(frozen, { smoothing: false });
  console.log(png.size);
}
release();
player.dispose();
```

Some browsers display canvas fallback content inside the default script-disabled iframe even when canvas readback succeeds. The player detects this layout and supplies a source-size PNG inside the canvas. It reuses the image until the binding publishes a change. Browsers that display the canvas bitmap skip this encoding step. The iframe keeps its sandbox settings.

In React, pass `rasters={{ board }}` to the player and keep the resource instance stable across renders. The ref exposes `snapshotFrame()` and `captureStillHtml()`. Replacing or removing a binding releases its subscription. An older release callback cannot detach a replacement.

A live update does not advance media time. Seeking the player alone cannot restore external state. Use recorded frames for reproducible replay. `acceptedFrame` retains the live canvas markup. `snapshotFrame()` freezes the composition with embedded PNG images and throws for missing, uninitialized or mismatched resources. Use `board.snapshot()` for owned indices and colors or `board.toDataURL()` for a source-size PNG. For standalone templates, SVG and static rendering, use `Raster()` with a snapshot.

### Browser canvas

```ts
import { IndexedRaster } from "@foxworth/superimg/pixel";

const surface = new IndexedRaster(24, 18);
function present(ctx: CanvasRenderingContext2D, data: Uint8Array, palette: Uint8Array) {
  surface.update({ data, palette });
  ctx.resetTransform();
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  return surface.draw(ctx);
}
```

`draw` composites one nearest-neighbor image over the canvas. It reuses a scratch canvas and refreshes its pixels only on change. Use `rgba(out)` for a caller-owned RGBA8 buffer. The returned placement maps backing pixels to cells with `cellAt(x, y)`. Convert CSS coordinates to backing pixels first.

### Apple display list

Place a live image in an authored frame with a stable resource key.

```ts
import { RasterSurface } from "@foxworth/superimg/pixel";

const screen = RasterSurface({
  id: "grid", entity: "screen", source: "game-screen",
  width: 24, height: 18, cell: 4,
});
```

This emits one DisplayList v1 image with a 96 × 72 destination. The host must bind the current image under `game-screen` for every render. The display list carries the key and hit bounds. Each host supplies the data. On the web, bind the same key with `bindRaster()`.

```swift
// Keep this across frames.
var surface = try SuperImgRasterSurface(width: 24, height: 18)

// For each frame, indices and rgbaPalette are Data.
let asset = try surface.update(indices: indices, palette: rgbaPalette)
let image = try SuperImgGraphicsRenderer.render(frame, assets: ["game-screen": asset])
```

Pass the same asset dictionary to `metal.renderImage(frame, assets:)` for Metal. Swift expands changes on the CPU into a premultiplied image. Unchanged input reuses the image and earlier snapshots remain valid. Metal checks the image behind the key when reusing cached drawing operations.

For a centered full-screen surface, use `integerFit(width:height:)` in drawable pixels and place the image at the returned bounds. Call `cell(at:)` on that placement for input. Both hosts exclude the letterbox and the right and bottom edges, and return no placement if even 1× cannot fit. For an embedded surface, map input through its actual frame transform first.

For SwiftUI, keep one surface per raster size in the host model. Publish the new image only when its identity changes. Use `surface.updatePalette(rgbaPalette)` to recolor without sending indices again. The view draws the immutable image directly and centers it in the proposed size. It has no clock, gestures or HUD.

```swift
// In the SwiftUI layout, viewport is the available CGSize in points.
SuperImgRasterView(image: asset.image)
    .equatable()
    .frame(width: viewport.width, height: viewport.height)

// In the host, use a point local to that same outer frame.
let hit = surface.aspectFit(in: viewport)?.cell(at: localPoint)
```

`aspectFit(in:)` supports fractional enlargement and reduction. The returned `bounds` are a top-left CGRect in the supplied units. Zero and nonfinite viewports have no placement. Letterbox points and the right and bottom edges have no cell. Mapping is continuous even when multiple cells fall within a single physical pixel. Use the display list when compositing other layers.

### Native video export

Supply `assetProvider` to `SuperImgExporter.exportMP4` to resolve live images for each frame. It receives the frame index and seconds. Overrides last for one frame. Missing keys revert to the static assets, so a missing frame cannot reuse stale pixels. The [MP4 example](../packages/superimg-runtime-conformance/native-pixels/Sources/NativePixels/ExportReplay.swift) keeps one surface in a Swift actor and returns an immutable image for each index.

## Verify

On macOS, `just test-pixels` builds the packages, checks WebKit playback and lossless PNG capture, compares native rendering with the reference palette and decodes H.264 exports. Set `SUPERIMG_PIXEL_OUTPUT` to a fresh folder to keep the three movies and two offline demos, `replays.html` and `gallery.html`. Without it, the movies are temporary and the demo goes to `packages/superimg-runtime-conformance/dist/replays`. For a booted arm64 iOS simulator, set `SUPERIMG_SIMULATOR_UDID` to run native rendering there. The MP4 proof runs on macOS.

The [shared fixtures](../packages/superimg-runtime-conformance/native-pixels/traces.mjs) contain 51 Catch states, 62 Snake states and 48 steps of a two-source heat diffusion simulation. Playback is one recorded state per frame at 12 fps in the demo and MP4s. Set `YGG_ROOT` to a Ygg checkout to compare the committed game traces against fresh simulation, including scores, saves and status. Normal tests need no game checkout. WebKit checks all source pixels and reverse seeks. Native compares full RGBA frames. H.264 checks timestamps and all cell centers with a tolerance of 28 per RGB channel for lossy compression.

### Fine pixel studies

Run `node packages/superimg-runtime-conformance/pixel-replay/build.mjs` after building the packages. Open `packages/superimg-runtime-conformance/dist/replays/gallery.html` to scrub three 320 × 180 studies, switch palettes or save the current source-size PNG. Each study has 240 frames at 24 fps. The interactive clock can skip frames under load. The deterministic sampler in `pixel-replay/studies.js` can address every frame individually.

The examples prepare scene geometry once and write palette indices into a reusable array. Headland layers silhouettes and animated water. Spiral arms adds overlapping contributions before mapping brightness to color. Trefoil keeps the nearest grain at each cell. Both projection and collision rules live in the example. The same `IndexedRaster` and `RasterSurface` present all three. The same definitions drive the browser, a standalone JavaScriptCore bundle for iPad, and the Mac export fixtures.

On macOS run `just test-pixel-studies` with a fresh `SUPERIMG_PIXEL_OUTPUT` directory. WebKit and Node compare the index stream against the original studies. WebKit also checks screenshots in both palettes. The Mac exporter consumes the warm palette, all index planes and an authored DisplayList. It checks decoded H.264 timestamps and compares each frame to the intended frame and its neighbors. Only the center of each 3 × 3 block is sampled for lossy video.

For physical iPad verification, use XcodeGen and the same absolute output directory. Generate the project outside the asset directory.

```sh
src="$PWD/packages/superimg-runtime-conformance/pixel-replay/ipad"
project="$(mktemp -d)"
STUDIES_SOURCE="$src" STUDIES_DIR="$SUPERIMG_PIXEL_OUTPUT" \
  SUPERIMG_SWIFT="$PWD/packages/superimg-swift" \
  xcodegen generate --spec "$src/project.yml" --project "$project"
open "$project/PixelStudies.xcodeproj"
```

Choose a development team and a unique bundle identifier. Run the Release configuration on a Metal-capable iPad with the launch argument `--verify`. The verification app evaluates the bundled definitions on device, checks every index against Node and validates the 960 × 540 Metal readback against the palette. A successful run prints `STUDIES PASS` and exits. Remove the argument to use the interactive gallery. The bundled binary planes are reference data for verification only. Normal playback samples locally through JavaScriptCore. This bridge belongs to the example app.
