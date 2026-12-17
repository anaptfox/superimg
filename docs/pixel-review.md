# Verify a palette animation

In [Afterglow](../examples/showcase/afterglow/afterglow.media.ts), a second whale becomes visible when the light changes. Did the drawing move, or did its colors reveal what was already there?

The [ocean drawing](../examples/showcase/afterglow/ocean.ts) assigns different palette entries to the calf and the background. Those entries initially show the same colors. During the hold, the scene clock pauses while the palette clock advances. The captions occupy a separate grid.

## Check every frame in the hold

Run this TypeScript from the repository root after building the packages.

```ts
import film from "./examples/showcase/afterglow/afterglow.media";
import { inspectPixels, planOutputs, verify } from "@foxworth/superimg/runtime";

const plan = planOutputs(film);
const review = verify(plan, {
  pixels: {
    id: "ocean",
    frames: { from: 264, until: 481 },
    unchanged: ["indices", "geometry"],
  },
});

for (const { target, report } of review.results) {
  const check = report.pixels!;
  console.log(target.editionId, check.observed, check.paletteChanges);
  if (!check.ok || check.observed !== 217 || check.paletteChanges === 0) {
    throw new Error(JSON.stringify(check));
  }
}

const ocean = inspectPixels(film, { id: "ocean", frame: 264 });
const slot = ocean.names!.glint!;
const light = ocean.colors[slot]!;
console.log(slot, light.count, light.regions);
for (const id of ["whale.eye", "boat.lantern"]) {
  if (!light.regions.includes(id)) throw new Error("Missing glint at " + id);
}
```

At 24 fps, frame 264 is the start of the hold and frame 480 is the instant the world resumes. The exclusive end of 481 includes that boundary frame. Each of the 217 samples compares against the first drawing. For multi-output plans, each rendition gets its own baseline. Check the overall `review.ok` as well if other craft or loop findings should block delivery.

## Read the result

- `indices` protects the grid dimensions and every row-major palette index. An index mismatch includes the frame, zero-based logical cell `x` and `y`, expected value and actual value.
- `geometry` protects the cell scale, grid dimensions, placement, clip, hidden state, camera and visible semantic regions. The author names these regions, including one-cell anchors such as `whale.eye`.
- `palette` protects the RGBA bytes. Leave it out for a recolor. The default checks are `indices` and `geometry`. To require the palette to change, also assert that `paletteChanges` is positive. This counts transitions between successive observations, including updates to unused entries.
- `firstGap` records an unavailable observation, such as a render error or a missing or ambiguous grid. `firstMismatch` identifies the earliest observed difference from the baseline. Either makes the pixel check fail. The report keeps counting successful observations after a failure.

Use `frames: "all"` (the default), a half-open range or an increasing array of at least two distinct frame numbers. Sparse lists establish only the requested observations. The craft options `times` and `sampleCount` do not reduce pixel coverage.

## Inspect a single drawing

`inspectPixels` returns an owned snapshot of the authored grid after the pixel camera. Its `data` holds one index per cell, and `palette` contains straight RGBA8 bytes. Region coordinates use logical cells. The placement `bounds` uses canvas pixels. Color counts include every cell, and region membership records whether that color appears anywhere inside the region rectangle.

The check covers the selected [indexed drawing](pixels.md). Other layers, downstream composition and compression can all change the delivered picture. Use [movie review](api.md#check-a-revision-and-inspect-the-delivered-movie) to check encoded frames and audio.
