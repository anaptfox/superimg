---
name: superimg
description: >
  Create deterministic video, image, SVG, Open Graph, collection, responsive,
  interactive, and export workflows with SuperImg *.media.ts programs.
version: 0.4.0
---

# SuperImg

Author media content; select delivery when exporting.

Use `defineLayout()` in `_layout.ts` for folder-wide wrappers or typed entries. A route group such as `(season-1)` is omitted from the route ID. Node hosts can export one route or a collection through `@foxworth/superimg-node/export` and manage take feedback through `@foxworth/superimg-node/takes`. Inspect a cut with `superimg inspect strip <source> --qa` and measure its encoded audio with `superimg inspect loudness <file>`.

## Choose the helper

| Job | Helper | Defaults |
|-----|--------|----------|
| Video | `video()` | 1920×1080, 30 fps, MP4 |
| Still | `image()` | 1920×1080, PNG |
| Vector | `svg()` | 1920×1080, SVG |
| Open Graph | `ogImage()` | 1200×630, PNG |
| Custom contract | `define()` | explicit |

All helpers lower to canonical `MediaDefinition`. Every helper accepts `size: { width, height }` for custom authored dimensions.

```ts
import { video, Frame, Stack, Text } from "@foxworth/superimg";

export default video({
  duration: "5s",
  sample: { title: "Hello" },
  render(ctx) {
    const t = ctx.director({ in: "20%", hold: "80%" });
    return Stack(
      { width: "fill", height: "fill", align: "center", justify: "center" },
      Text({ variant: "display", motion: t.motion({ y: 24 }) }, ctx.data.title),
    );
  },
});
```

`render(ctx)` returns one typed media tree. **Frame vs Stack:** Frame owns its position (`x`/`y`); Stack is laid out by its parent — never pass `x`/`y` to Stack. Omitted size hugs content; `width: "fill"` / `height: "fill"` when you mean fill.

## Director & Multi-Beat Narrative Timing

In timed renders, use `ctx.globalFrame` for the zero-based frame across the entire video and `ctx.timeline.frame` for the scene-local frame.

Never build manual `BEAT` / `T` timestamp tables. Use `ctx.director()` for scene-local phases (`enter` / `hold` / `exit`) and overlapping cue windows, or share a semantic `timeline(fps, layout)` + `storyboard({ question, beats })` from `@foxworth/superimg/stdlib` across multi-beat films, audio cues, and verification ranges:

```ts
import { timeline, storyboard } from "@foxworth/superimg/stdlib";

// Shared semantic timeline (frame-exact cumulative quantization, zero drift)
const cut = timeline(24, { intro: "2s", hold: "1.5s", reveal: "3s" });
const world = cut.clock(ctx.globalFrame, { pause: ["hold"] });
const beatRange = cut.range("reveal", { includeResume: false }); // half-open [from, until)

// Declarative intent companion -> concrete inspection frames
const board = storyboard({
  question: "Does the camera lock on the subject before the reveal?",
  beats: {
    intro: { purpose: "Establish setting", focus: "horizon" },
    hold: { purpose: "Hold motion", invariant: "subject centered" },
    reveal: { purpose: "Highlight detail", focus: "badge", sampleAt: 0.75 },
  },
});
const reviewFrames = board.reviewFrames(cut);

// Scene-local director phases & cues
const d = ctx.director({
  acts: { title: [0, 3.0], happy: [0.8, 12.6], away: [11.8, 20.6] },
  cues: { hop: [1.0, 1.45], lean: [1.5, 2.0] },
});
const hopP = d.span("hop", "outCubic");
const blinkP = d.span([2.2, 2.5], "inOutCubic");
```

Use `cut.edit(...)`, `cut.span(...)`, `cut.at(frame)`, `cut.cue(phase, offset)`, and `cut.mapTo(source, frame)` when re-timing cuts, and `parameters(inputs)` for acyclic derived parameter graphs. Last act holds by default; pass `exit: true` (or an `exit` phase on that motion's `during`) to leave. Screen tours use `t.beats({ during, of, cross })`. Static image/SVG contexts do not expose temporal APIs. See [references/motion-and-review.md](references/motion-and-review.md) for timing, easing, stagger, and safe-area craft rules.

## Stdlib Essentials (`@foxworth/superimg/stdlib`)

**Never re-implement math, easing, color mixing, safe areas, or responsive helpers in template files.** Import them from `@foxworth/superimg/stdlib` (or access via `ctx.std`):

- **Semantic timelines, storyboards & parameters:** `timeline(fps, layout)` (`.edit()`, `.range(phase, { includeResume })`, `.span()`, `.at()`, `.clock({ pause })`, `.cue()`, `.mapTo()`), `storyboard({ question, beats })` (`.reviewFrames(schedule)`), and `parameters(inputs)` for frame-exact multi-beat films and derived parameter graphs.
- **Semantic camera:** `createCamera(viewport)` (`.frame()`, `.focus()`, `.interpolate()`, `.toTransform()`, `.track()`) for logarithmic-zoom framing and multi-segment camera choreography — never write manual 2D affine camera matrices.
- **Procedural worlds, rigs & audio:** `simulation(spec)` (`.at()`, `.record()`, `.recordAll()`, `.tape()`, `.stats()`, `.reset()`) for checkpointed frame-seekable simulations; `field(fn)` (`.plus`, `.times`, `.scale`, `.offset`, `.clamp`, `.warp`, `.quantize`, `.sampleInto`, plus `field.combine`/`noise`/`fbm`/`wave`/`gradient`/`radial`/`hash`/`constant`) for 2D+time scalar fields; `figure(spec)` (`.pose()`, `.instance()`) + `joint()` + `transformPoint()` for 2D articulated rigs; and `synthesizeAudio(spec)` + `encodeWav(audio)` for deterministic synchronized procedural scores.
- **Math & interpolation:** `clamp`, `lerp`, `mapClamp`, `remap`
- **Color:** `mix` (perceptual OKLCH color mixing)
- **Easing:** `easeOutCubic`, `easeInCubic`, `easeInOutCubic` (plus `easeOutExpo`, `easeOutBack`, etc.)
- **Responsive & safe areas:** `createResponsive(ctx)`, `Safe` / `getSafeBox` (broadcast & `social-vertical` 9:16 safe zones)
- **Timing & cascades:** `layoutTimeline`, `readTimeSeconds`, `stagger` (`stagger.ms` for millisecond gaps with automatic `500ms` cascade cap)
- **Frame animation:** `onN`, `exposure`, `noise` / `noise.fbm`, `boil`, and `spring.exact` / `spring.stepped`. See [frame animation helpers](references/api.md#frame-animation-helpers).
- **Spatial layout & path morphing:** `resolveSpatialLayout` (non-overlapping 2D callout/bubble solver inside `getSafeBox`), `measureVectorBounds`, and `morphPath(dA, dB, t)` (arbitrary cubic-bezier path morphing even with mismatched segment counts).
- **Pure interruptible state machines & typed inputs:** `defineInputs()` / `input.{number,boolean,string,enum,color,trigger}` on `video()`/`image()`/`defineInteractive()`, `defineStateMachine()` / `evaluateStateMachine()` for deterministic spring-blended rigs, `recordPath()` to compile scripted trigger paths to `VideoDefinition`, and `generateInputBindings()` (`ts` / `swift` / `kotlin`).

## Vector & Typography (No Raw `<svg>` in `Html()`, No Font Outliners)

**Paint** is `Fill` / `Image` / `Video`. **Vector art** is `Vector(...)` with the typed `vector.*` namespace:

- **Primitives:** `vector.circle`, `vector.rect`, `vector.line`, `vector.ellipse`, `vector.polyline`, `vector.polygon`, `vector.path`, `vector.group`, `vector.text`, `vector.run`
- **Portable vector craft:** `vector.path` supports `trimStart`, `trimEnd`, `trimOffset` (`[0..1]` stroke reveals), and all `VectorPaintProps` support `feather` (soft Gaussian blur edge/glow lowered automatically to deduplicated SVG `<filter><feGaussianBlur/>` and native Apple/Android renderers).
- **Defs, masks, clips, paint & filters:** `vector.defs`, `vector.mask`, `vector.clip`, `vector.linearGradient`, `vector.radialGradient`, `vector.stop`, `vector.pattern`, `vector.filter`, `vector.gaussianBlur`, `vector.turbulence`, `vector.displacementMap`

Use the `vsvg` tagged template inside `Vector()` when SVG syntax is easier to author. The template produces typed Vector children. Use `vector.ref("name")` to scope definitions to each Vector occurrence or Scene part. Keep `std.svg.draw()` and `std.svg.morph()` geometry in `vector.path()`. Set `whiteSpace: "pre"` on monospace labels that need repeated spaces. Use `Raster({ width, height, data, cell, palette })` for pixel grids. For third-party markup set `Html({ id, width, height, html, opaque: true })`. Without that acknowledgement `check` warns with `HTML_REQUIRES_OPAQUE`.

**Typography & native font measurement:**
- `Text`, `Code`, and `vector.text` support `reveal` (`0..1` typewriter/character reveal) natively.
- Local `.ttf`, `.otf`, `.woff`, and `.woff2` files declared in `fonts: [...]` are measured natively — **never write Python `fonttools` scripts to outline fonts into SVG paths.**
- Let one `Text` contain a complete paragraph and let `Stack` flow from its measured height. Avoid character-count wrapping and fixed one-line Frames around text that may wrap. Put highlight paint/padding on a content-sized container. Nonbreaking spaces keep authored quantities/units together.

For developed SVG art files, import `./art.svg?superimg-svg`, call `svgDocument(bytes)`, and place it with `SvgArtwork` or `svgPart` in a Scene. Named edits are bounded; use a unique occurrence id for local definitions. For Canvas or Three, import a typed `NativeSurfaceModule` with `?superimg-surface` and sample it at `ctx.timeline.seconds`. CLI/Node and dev preview support these modules; production Player, browser/edge runtime and schema-0 artifacts refuse them. Opt in to schema 1 when compiling a native Node replay artifact. See [the artwork contract](references/api.md#imported-art-and-native-surfaces) for the limits.

## Charts

For line/time-series and bar charts, import `layout`, `defineChart`, marks and
scales from `@foxworth/superimg/charts`. Return `layout(definition, { id, width, height }).artwork`
inside the media tree. Use explicit mark ids/datum keys; annotations use the
result's points/scales or `pathPoint`, never scraped SVG. Pass explicit director
progress through `motion.lineReveal` / `motion.barsGrow`; do not mount a chart
animation loop. When authoring charts, read [the chart contract](references/api.md#typed-charts)
for typography, supported paint, identity, and legacy helper migration.

## Shared visual scenes

For characters, split scenery, attached props or process diagrams, use `visual()` → `Instance()` → `Scene()`. Supply accepted data and explicit placement; named anchors bind props. Use `entityId` for persistent identity and `id` for the current visual occurrence. Inspect the resolved packet via `@foxworth/superimg/scene`. Read [the shared scene contract](references/api.md#shared-visual-scenes) before authoring projection, camera, semantic hits, or boxed artwork.

## Responsive media

The root render responds to `ctx.width` and `ctx.height` (and `createResponsive(ctx)`). Add an edition only for an exact aspect ratio that needs different art direction:

```ts
video({
  duration: "12s",
  render: renderResponsive,
  editions: {
    square: {
      size: { width: 1080, height: 1080 },
      render: renderSquare,
    },
  },
});
```

Root `variants` are shallow data patches. They never contain size, fps, duration, format, codec, path, or filename.

## Render clocks, state, and facts

Use `ctx.time.frame` and `ctx.time.seconds` for discrete frame sampling.
Use `ctx.timeline` and `ctx.director()` for choreography. `loop: true` wraps
`time.prev` and `time.next`. Declare pure `state.init` and `state.step` callbacks
for simulations, then read `ctx.state` and `ctx.history(offset)` in render.
Use `ctx.report()` for structured per-frame measurements and
`superimg facts --json` to capture a baseline. See the
[clock, state, and facts contract](references/api.md#render-clocks-state-and-facts).

## Reusable compositions

Use a `Program` when a named part must remain inspectable or be used in another work. `sequence()` orders parts, `together()` places them on one clock, and `choose()` names alternatives. `time()` makes a deterministic video with an explicit canvas, fps, and route for each choice.

```ts
import { sequence, time } from "@foxworth/superimg/compose";

const story = sequence([
  { id: "opener", content: openerImage, hold: "1s" },
  { id: "chapter", content: chapterProgram },
]);
export default time(story, { size: { width: 1920, height: 1080 }, fps: 25 });
```

IDs are stable path segments (`chapter/demo`). Stills need a hold in a timed sequence. A child of a different size needs `fit: "contain"` or `fit: "cover"`. Keep the original Program for another projection; the timed media definition is a final output. For host-controlled selection, pass a Program to `present()` from `@foxworth/superimg/compose` with `mode: "manual"`; the host owns navigation. See [references/api.md](references/api.md#retained-composition) for placement, routes, scoped collection data, and current resource limits.
Child asset names stay local: two children may each use `ctx.asset("logo")` when they declare portable bytes or an absolute HTTP(S) URL. `time()` gives each occurrence a qualified resource key. Imported child modules cannot use relative asset paths after bundling.
Child audio clips get qualified IDs and root clock offsets; placement ends within the child's authored duration. Use portable audio sources and matching child mix settings. See [references/api.md](references/api.md#retained-composition) for the accepted audio timing rules.

## Collections

Collections batch-materialize deterministic media:

```ts
import { collection, video } from "@foxworth/superimg";
import { loadClips } from "./clips.server";

export default collection({
  entries: loadClips,
  media: video<Clip>({
    duration: "12s",
    render: (ctx) => renderClip(ctx.data),
  }),
});
```

Providers are zero-argument sync/async functions returning complete arrays. Static readonly arrays work too. A required string `id` is automatic; otherwise provide `entryId` as a string-valued key or resolver. Do not infer identity from names, titles, numeric ids, or array positions.

Provider code stays server-only. Never place secrets, Node imports, or large static datasets in the media projection.

## Trust

CLI `check` / `export` / `dev` compile first-party `*.media.ts` in-process. Browser-framework hosts compile those files with their own Rolldown/OXC. Trusted Node hosts use `compileNodeMediaSource` from `@foxworth/superimg-node/source`. Collection providers run in a child Node with an allowlisted env. Native export rejects executable HTML and custom browser surfaces. Production Player (`render-only`) strips scripts. Untrusted templates are out of scope — see `SECURITY.md`.

Helpers (`video`, `image`, `svg`, `ogImage`, `define`, `collection`) are `@superimg/types` re-exports on `@foxworth/superimg`. Tree nodes (`Frame`, `Stack`, `Text`, `Html`, `Plate`) come from the root `@foxworth/superimg` entry. `defineInteractive` and `createInteractivePlayer` live on `@foxworth/superimg/interactive`. Pure helpers (`clamp`, `lerp`, `span`, `env`, `seededRandom`, `easeOutCubic`, `mix`, `onN`, `getSafeBox`) live on `@foxworth/superimg/stdlib`. `createDirector` is `@foxworth/superimg/stdlib` / `ctx.director()`, not a root export. `@superimg/core` is rasterize / IR, not the authoring helpers.

## Interactive media

Interactive media is singular and host-driven:

```ts
import { defineInteractive } from "@foxworth/superimg/interactive";

export default defineInteractive<Lesson>({
  guide: lessonGuide,
  render: (ctx) => renderLesson(ctx.data),
});
```

Do not wrap interactive definitions in collections. Author and mount framework-neutral controllers from `@foxworth/superimg/interactive`, and import `InteractivePlayer` from `@foxworth/superimg/react`.

## Dev preview

`superimg dev source.media.ts --variant ID --edition ID` selects one content
projection; the browser also provides variant and edition selectors. Explicit
Default overrides startup selections. HMR keeps the selected projection and the
last accepted output on compile failure. Stills hide playback controls.

Singular interactive media mounts its controller with guide navigation and JSON
root-data patches. Reset preview restores authored sample data and frame zero,
paused. Live interactive state is not an export. Collection preview holds the
selected CLI snapshot; its dev export is disabled until exact snapshot delivery
is supported. Use explicit collection export instead.

## Zero-FFmpeg Visual Review, Debug & Export Loop

**Never shell out to `ffmpeg` or `magick montage` to extract frames or build contact sheets** — `--review` does this deterministically in one command. Run this 3-step loop:

```bash
# 1. Check layout, contrast, SVG usage, and motion craft at target dimensions
superimg check foo.media.ts --for 1080x1920 --craft

# 2. Pre-encode visual review -> generates contact-sheet.png + frame PNGs in .superimg/reviews/...
#    (Omit --at to automatically sample every director act/phase hold!)
superimg inspect report foo.media.ts --for 1080x1920 --at 0.8s,1.9s,6.2s --review

# 3. Direct file export + post-encode contact-sheet.png decoded from actual MP4 frames
superimg export foo.media.ts --for 1080x1920 --review -o foo-9x16.mp4
```

In this repo use `just cli` (builds the render stack first). Elsewhere: `npm i @foxworth/superimg` and `npm i -D @foxworth/superimg-cli`, then `npx superimg <cmd>`. One-off: `npx @foxworth/superimg-cli <cmd>`.

Run `just cli doctor --json` before export to check native rendering and codecs.

`check` goes red on layout and authoring issues (`ZERO_BOX`, `EMPTY_CONTAINER`, `TEXT_OUTSIDE_PARENT`, `FLOW_TEXT_LINE_OVERLAP`, `IDENTITY_FLICKER`, `UNPAINTED_STAGE`, `LOW_CONTRAST_TEXT`, `SPARSE_FOCAL`) as well as empty/NaN HTML. Uncolored Text on an unpainted stage fails `UNPAINTED_STAGE` / `LOW_CONTRAST_TEXT` — paint a `Fill` and set Text color (default ink `#111827`). Square chat stills (`1080x1080`, `instagram-square`) fail `MISSING_EDITION` unless the root is already square or `editions.square` exists — do not letterbox landscape art. Tiny ink on a square stage fails `SPARSE_FOCAL`.

`--for` on `check`, `inspect`, and `export` accepts organic destination ids (`youtube`, `instagram-square`, `tiktok`, `linkedin`, `facebook`, `x`, `pinterest`, `threads`, `reddit`) or `WIDTHxHEIGHT[.format]`. Pass `-o <path>` on single-artifact exports to write directly to a file path while keeping atomic bundle publication. Collections export all entries by default; repeat `--entry` to restrict them. Animated-to-still requires `--poster` or `--at TIME` in **seconds** (`0s`, `1.5s`, `1500ms`). The CLI requires units on every inspect/check `--at` sample. Use `0.5s`, `500ms`, `12f`/`f:12`, or `50%`.

Attaching a picture to a message is a different job: `superimg check spec.json` then `--for 1080x1080.png` renders a perceptual arrangement straight from JSON, no `*.media.ts` needed. See the `superimg-arrangements` skill.

Use focused pixel inspection when comparing poses or measuring motion.

```bash
superimg inspect still foo.media.ts --at 2s --crop 20,30,240,160
superimg inspect strip foo.media.ts --from 0s --to 2s --step 6 --cols 4
superimg inspect onion foo.media.ts --at 2s --ghosts 3
superimg inspect changed foo.media.ts --at 2s --threshold 8
superimg inspect motion foo.media.ts --from 1s --to 2s --region 20,30,240,160 --json
```

The PNG commands print the path and a short summary. Use `--json` for structured
output. Motion measures the full canvas and any repeated regions. Changed %
uses the full pixel count. Ink moved % uses the current non-background pixel
count and can exceed 100%. Use `--bg` when the modal color is an unsuitable
background. Use `inspect report` for semantic diffs and authored review packets.

For particles, camera travel, or procedural material, use `inspect report <media> --review --review-clips --json` and a co-located `*.review.ts` plan. Read [references/motion-and-review.md](references/motion-and-review.md) for the complete timing, easing, stagger, safe-area, and critique reference, and [references/api.md](references/api.md) for the full public contract.

## Explore candidates & check a revision

Before committing to a cut, screen bounded parameter choices with `explore(spec)` and `describeExploreAxes(axes)` from `@foxworth/superimg/runtime`: poster writes (`savePoster`) deduplicate by SHA-256 fingerprint while every candidate's `evaluate` decision stays independent.

Give editable drawings a stable `id`. Add `entity` for tracking or explicit source attribution when useful. Use `planOutputs` from `@foxworth/superimg/runtime` with the same edition and variant selection on both cuts, then verify with `revise()` (or `checkEdit()`), replay failures with `explainMismatch()`, and verify indexed-pixel edits with `checkPixelLocality()`:

```ts
import {
  checkPixelLocality,
  explainMismatch,
  planOutputs,
  revise,
} from "@foxworth/superimg/runtime";
import { checkDeliveredVisibility, openMovie } from "@foxworth/superimg-node/review";

const report = revise(planOutputs(before, selection), planOutputs(after, selection), {
  frames: cut.range("reveal"), // or "all"
  target: { id: "badge" },
  expect: op => ({ ...op, bounds: { ...op.bounds, x: op.bounds.x + 8 } }),
});
if (report.mismatch) {
  const replay = explainMismatch(
    planOutputs(before, selection),
    planOutputs(after, selection),
    report.mismatch,
    { before: 1, after: 1 },
  );
  console.log(replay.focusBounds, replay.frames);
}
```

Require `status === "pass"` for drawing preservation. Read `mismatch` (`kind: "target" | "collateral" | "scope"`) and `gap` on failure or incomplete coverage. For indexed-pixel edits on an `inspectPixels()` snapshot, call `checkPixelLocality(snapshot, { targetId, rgba, scope })` (`scope: "cell" | "shared"`). `diffTrajectories` reports `unchanged-at-samples` for matching sampled measurements and can miss a paint edit.

For delivery evidence, verify both decoded pixels and audio:
- Call `await checkDeliveredVisibility(beforeReceipt, afterReceipt, { frames: cut.range("reveal"), probes })` from `@foxworth/superimg-node/review` with `"target"` and `"control"` probes to prove an edit visibly survived H.264/MP4 encoding without disturbing control regions.
- Open the single-movie `export --review --json` receipt with `openMovie` from `@foxworth/superimg-node/review`. Inspect `await movie.window({ from: 24, until: 43 })` for frames 24 through 42 and audio coverage. With matching trusted source, `await movie.locate({ frame: 37, x: 25, y: 20 }, source)` suggests bounds and source sites. Check shared calls before editing. Always `await movie.dispose()` in a finally block. Keep visual sign-off separate.

## Library runtime

Use `@foxworth/superimg/runtime` when code already has an authored media value:

```ts
import launch from "./launch.media";
import { init, check, inspect, render, exportMedia, shutdown } from "@foxworth/superimg/runtime";

await check(launch);
await inspect(launch);
const html = await render(launch, { as: "html" });
await html.bytes();
const bundle = await exportMedia(launch, {
  for: ["youtube", "instagram-square"],
});
try {
  for (const artifact of bundle.artifacts) {
    // artifact.path is relative; artifact.stream() is a byte stream.
    await artifact.bytes();
  }
} finally {
  await bundle.dispose();
}
await shutdown();

const runtime = await init();
await render(launch, { runtime, as: "png" });
await runtime.dispose();
```

Calls are media-first. Omit `runtime` to use one shared runtime. Node disposes
that runtime after 2 seconds with no in-flight call. `shutdown()` disposes it
immediately. Pass `options.runtime` for a runtime from `init()`. `data` is a
partial of the media value's data type. `render` `as` is `html`, `svg`, `png`,
`jpeg`, `webp`, `mp4`, `webm`, `mov`, or `gif`. Animated formats return one
artifact's bytes. Results and artifacts expose `stream()`, `bytes()`, `blob()`,
and `text()`. `text()` rejects with `NOT_TEXT` for a non-text MIME type.
`renderResponse()` returns a `Response` with content-type, content-length, and
an etag of the SHA-256.

`check` and `inspect` do not execute collection providers by default. `render`
produces one exact result. `exportMedia` performs its own complete preflight.
The portable bundle owns unpublished artifacts and remains readable after the
runtime is disposed; dispose it separately.

## Host interactions

Node project hosts use `await createNodeMediaInteractionSession({ projectRoot })`
from `@foxworth/superimg-interactions` (the `@foxworth/superimg-interactions` package). Use `session.mount`
for dispatch and `await session.dispose()` after admitted work finishes. The session
pairs the mount and its runtime in one kernel; do not pass a runtime from
`@foxworth/superimg/runtime.init()` to the lower-level source mount. Its interaction ids
are `media.project.discover`, `media.source.describe`, `media.source.check`,
`media.source.inspect`, `media.collection.snapshot`, `media.artifact.compile`,
and `media.export`. Discovery, description, check, and inspect never run
providers. Snapshot freezes one provider execution; compile publishes one
schema-0 Media IR artifact; export consumes that snapshot and the runtime bundle
before returning a durable publication receipt. Boundary control, durable
recovery, public URLs, and deployment stay host-owned.

Exact source edits dispatch the Edit Program, not a file rewrite:

```bash
just cli edit bindings launch.media.ts --json
just cli edit set-node-transform --command command.json
just cli edit trim-scene-end --command command.json
just cli edit set-phase-boundary --command command.json
```

Ids are `media.edit.bindings`, `media.edit.set-node-transform`,
`media.edit.trim-scene-end`, and `media.edit.set-phase-boundary`. Bindings
first; mutating commands carry the current intent hash and source hashes.
Trusted CLI uses `createNodeEditInteractionMount()`. Expressions, spreads, and
imported targets stay inspect-only.

For long exports, `ExportOptions.onProgress` observes portable
`ExportProgressEvent` values at the `runtime.render` stage. Interaction hosts use
`MediaInteractionProgressOptions`, `MediaInteractionProgressRecord`, and
`createMediaInteractionProgressReporter()` to add execution identity, ordering,
elapsed time, stages, items, and exact work. Totals are optional; show a
heartbeat when unknown and never invent a percentage or `/0`. Progress is
observation only: cancellation remains an `AbortSignal`, while authority,
retry, uncertain-effect reconciliation, and schema-0 receipts remain separate.

## Driven playback (omakase)

**Live browser inspection:** when selecting frames, navigating a preview, or
capturing browser evidence, read [references/api.md#browser-inspection](references/api.md#browser-inspection).
Use the host's `@foxworth/superimg/inspection` surface; enter persistent inspection mode,
await the accepted frame and resources, capture, and verify the same revision.
For persistent edit-and-inspect work and comparable evidence, read
[references/live-browser.md](references/live-browser.md). In this repository,
`just browser-inspect` uses the same capture procedure as the acceptance tests.

Author the motion. One geometry, many materials. Teach the lockup (draw-on → hold) before a comic tour. If the mark jumps, it is a montage.

- `drive="scroll"` — page story. Sticky player, tall parent. We measure travel.
- `drive="pointer"` — follow or scrub. X across the player box.
- Do not ask about springs, atlas vs chroma, fps, or scroll length.
- `Plate({ src })` only when a real short clip must be the subject. `superimg plate <file>`. Page owns the background.
- Never put `drive` on `InteractivePlayer` or stills.
- Examples: `examples/apps/lockup-scroll`, `examples/apps/lockup-pointer`.
