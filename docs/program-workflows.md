# Composing, presenting and reviewing programs

## Name the parts once

```ts
import { sequence, together } from "@foxworth/superimg/compose"

const program = sequence({
  intro: { content: opening, trim: { in: "4f", out: "12f" } },
  main: together({ background, captions }),
})
```

Named children follow property order. Numeric names are rejected to avoid reordering. Trims use source frames with an exclusive end. Named overlays fill the resolved group canvas with contain fit and hide when finished. Pass `{ end: "hold" }` to freeze the last frame. Use arrays for generated IDs, explicit rectangles and per-child placements.

## Control a manual session

```ts
import { present } from "@foxworth/superimg/compose"

const session = present(player, program, {
  mode: "manual", size, fps,
  prepare: prepareMedia,
})
await session.ready
const candidate = await session.preload("main")
await session.go("main")
await session.reload({ preserveTime: true })
```

Preload calls the host's prepare function without loading the player. It requires a prepare callback and rejects direct live interactive parts. Call `candidate.discard()` if plans change. A matching selection consumes prepared media once. Host preparation is responsible for its own resources. Reload uses the committed manual part and defaults to preserving local time. Check load results for errors and superseded commands. Dispose the session and its player when finished.

## Record positions and mirror a view

```ts
import { positionAt, replayPositions } from "@foxworth/superimg/compose"

const mirror = session.mirror(async ({ id, frame }) => {
  if (second.currentId !== id) await second.go(id)
  await audience.seek({ frame })
})
const recording = session.record()
// Navigate or seek on the primary player.
const take = recording.stop()
await mirror.flush()
mirror.dispose()
const opening = positionAt(take, 0)
```

Start after a successful manual load. A slow mirror skips intermediate positions. The recording stores accepted local frames against elapsed time, quantized to the session frame rate. It holds between observations. Keep the original program version with the take.

For direct video parts at a single frame rate with hard cuts, replay accepted positions and add narration on the output clock.

```ts
const movie = replayPositions(sequenceProgram, take, size, {
  narration: [{ src: "/host.wav", at: "0s" }],
})
```

Source clips follow contiguous playback. A held picture plays its first frame of source audio once, then falls silent while narration continues. Replay rejects source loops, fades, transcripts and sync cues. Nested overlays and transitions are outside this subset. Record actions separately when mutable data or interaction affects the picture.

## Separate timing changes from appearance changes

```ts
import { retime } from "@foxworth/superimg/compose"
import { changedRanges, planOutputs } from "@foxworth/superimg/runtime"

const map = retime(210, {
  at: 12, hold: 12, rejoin: 60, locked: [[81, 129]],
})
const report = changedRanges(planOutputs(revised), planOutputs(original), {
  mapFrame: frame => map.picture(frame),
})
```

The map converts output frame indices to source indices. The hold borrows time before the rejoin. Protected intervals cannot overlap that window. The default maximum catch-up rate is 2. The map does not edit media or move audio automatically.

The report compares the first plan at each frame to the second plan at the mapped frame. Only equal clocks and sizes are supported. Inspect each rendition's half-open ranges, observed count and gaps. Equal HTML cannot establish pixel equality or audio equality. Use `revise` to test a specific expected edit.

## Combine movement

```ts
import { channels, reach } from "@foxworth/superimg/stdlib"

const sample = channels({
  walk: t => ({ x: t * 30 }),
  breathing: t => ({ scale: 1 + Math.sin(t) * 0.02 }),
})
const pose = sample(0.5)
const angles = reach({ x: 0, y: 0 }, { x: 3, y: 4 }, 4, 4)
```

Writers must own distinct properties. Reach takes world-space link lengths. It returns the absolute shoulder angle and relative elbow angle in radians. Pass -1 as the fifth argument to reverse the bend. Degenerate and unreachable targets throw.

## Verify an edit against intent

```ts
import { verify } from "@foxworth/superimg/runtime"

const report = verify(media, {
  expect: { van: { visibleBy: 0.5, settledBy: 1, near: { entity: "pin", within: 40 } } },
  motionChecks: true,
  determinism: true,
  budgetMs: 5000,
})
console.log(report.coverage, report.findings)
```

Deadlines use seconds and proximity uses pixels. Check planned and observed samples before interpreting findings. The sampling budget is cooperative. Exhaustion fails verification and cannot interrupt a running render. Explicit sparse samples can miss events between observations.

## Migrate review and host code

Move imports such as `createMemoryTakeStore` from `@foxworth/superimg/takes` to `@foxworth/superimg/review`. The optional Boundary integration stays separate.

Node hosts can import `captureSeekableHtmlDiagnostics` and `VariantReuseCache` from `@foxworth/superimg-node/source`. The caller owns the browser and asset readiness. Check diagnostic gaps and duplicate entity IDs before targeting edits. For reuse, include the program, data and output size in the serialized `source`, identify the renderer version and supply actual asset and font contents keyed by path. Omitted dependencies can cause stale hits.
