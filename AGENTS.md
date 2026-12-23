# SuperImg — Agent Kernel Card

SuperImg is a **deterministic media kernel and verification runtime**: one authored media program compiles across **Web/DOM, Edge, MP4/PNG/SVG, Apple (Metal), and Android (Skia)** via `MediaIR` + `DisplayList v1`, with causal verification (`verify()`, `diffTrajectories()`) and a zero-coupling compiler seam (`defineMediaLib()`) for genre frameworks.

## 1. The 4 Primary Entrypoints & 7-Primitive Kernel

| Entrypoint | Role | Core Primitives |
|---|---|---|
| `@foxworth/superimg` | **Authoring** | `video()`, `image()`, `svg()`, `ogImage()`, `collection()`, `Frame`, `Stack`, `Text`, `Fill`, `Image`, `Video`, `Plate`, `Pixels`, `palette`, `Vector`/`vector.*`, `measureVectorBounds`, `entity`/`sourceRef`/`semantic.origin` |
| `@foxworth/superimg/runtime` | **Verify & Export** | `planOutputs()`, `checkEdit()`, `revise()`, `checkPixelLocality()`, `explainMismatch()`, `explore()`, `describeExploreAxes()`, `verify()`, `checkCraft()`, `inspectTrajectories()`, `diffTrajectories()`, `inspectMotion()`, `renderContactSheet()`, `extractOutlineParts()`, `check()`, `inspect()`, `render()`, `exportMedia()`, `init()`, `shutdown()` |
| `@foxworth/superimg/player` | **Live Playback** | `createDomPlayer()` (`load(..., { preserveTime })`, `setReducedMotion()`, `hitTest()`, `getEntityBounds()`), `MediaSession`, `MediaClock` |
| `@foxworth/superimg/protocol` | **Zero-Dep Wire & Coordination** | `SUPERIMG_HARNESS_OPERATIONS`, `SuperImgProtocolEnvelope<T>` (aligned to `@foxworth/boundary/harness`), `SpatialPin`, `OriginPatchProposal`, `describeCapabilities()` |

**Focused companions:** `@foxworth/superimg/compose` (`sequence`, `together`, `choose`, `time`, `present`, `programTransitions`), `@foxworth/superimg/scene` (`visual`, `Instance`, `Scene`, `resolveSpatialLayout`), `@foxworth/superimg/interactive` (`defineInteractive`, `recordPath`), `@foxworth/superimg/stdlib` (`timeline`, `parameters`, `storyboard`, `createCamera`, `simulation`, `field`, `figure`, `joint`, `transformPoint`, `synthesizeAudio`, `encodeWav`, `clamp`, `lerp`, `mix`, `spring`, `stagger`, `getSafeBox`, `resolveSpatialLayout`), `@foxworth/superimg/review`, `@foxworth/superimg/ir`, `@foxworth/superimg-node/source` (`compilePreparedScene`), `@foxworth/superimg-node/review` (`openMovie`, `checkDeliveredVisibility`), `@foxworth/superimg-node/plugins` (`defineMediaLib`, Sigil packs & sealed plugins), `@foxworth/superimg-node/config` (`defineConfig({ libs })`).

## 2. Core Authoring Rules (High-Signal Only)

- **Pure `render(ctx)` & Timing:** Never mutate state or shell out in `render`. Use `ctx.director()` for scene-local phases or shared semantic `timeline(fps, layout)` + `storyboard()` for multi-beat films, cues, and verification ranges — never manual timestamp tables.
- **Camera & Procedural Worlds:** Use `createCamera(viewport)` for semantic framing/tracks instead of manual matrix math. Use `simulation()`, `field()`, `figure()`, and `synthesizeAudio()`/`encodeWav()` for deterministic procedural worlds, articulated rigs, and synchronized scores.
- **Frame vs. Stack:** `Frame` owns `x`/`y`; `Stack` is laid out by its parent (never pass `x`/`y` to `Stack`). Use `resolveSpatialLayout()` for non-overlapping 2D callouts/bubbles inside `getSafeBox()`.
- **Vector & Typography:** Use typed `Vector`/`vector.*` (never raw `<svg>` inside `Html()`) and declared `fonts: [...]` (never font outliners). Reserve `Html()` / `NativeSurface` strictly for third-party embeds (they opt out of `DisplayList v1` native portability).
- **Identity:** Give editable drawings stable `id` values. Use `entity` for subject tracking and optional `sourceRef` or `semantic.origin` for explicit attribution. A constructor inferred from captured source is a navigation hint.
- **Interactive ↔ Video:** Author live interactive pieces with `defineInteractive()`, and compile scripted/recorded paths to deterministic `VideoDefinition` via `recordPath()`.
- **Media Libs:** Build genre compilers above SuperImg via `defineMediaLib()` + `superimg.config.ts` (`libs: [...]`) — never add domain-specific knowledge to SuperImg core.

For file-based projects, use `defineLayout()` in `_layout.ts`. Node hosts can use `@foxworth/superimg-node/export` and `@foxworth/superimg-node/takes`. Review sampled frames with `inspect strip --qa` and encoded audio with `inspect loudness`.

## 3. Zero-FFmpeg Verify, Inspect & Export Loop

Never shell out to `ffmpeg` or `magick montage` for review frames or contact sheets.

```bash
just cli check foo.media.ts --for 1080x1920 --craft
just cli inspect foo.media.ts --for 1080x1920 --review
just cli export foo.media.ts --for 1080x1920 --review -o foo-9x16.mp4
```

- Screen parameter choices with `explore()` / `describeExploreAxes()` before committing to a cut. Use `verify()` for diagnostics; `diffTrajectories()` reports `unchanged-at-samples` for matching sampled measurements.
- Verify authored revisions with `revise(before, after, { target, expect, frames })` (or `checkEdit()`), replay failures with `explainMismatch()`, and verify indexed-pixel edits with `checkPixelLocality()`. Require a pass and review gaps.
- Inspect delivered pixels and audio with `openMovie(receipt)` and `checkDeliveredVisibility(before, after, options)` from `@foxworth/superimg-node/review`. Use `window({ from, until })` with an exclusive end, optional `locate(point, trustedSource)`, and `dispose()` in a finally block. See [the revision workflow](docs/api.md#check-a-revision-and-inspect-the-delivered-movie).
- Compile finite videos for zero-JS Rust native playback with `superimg compile <file> --target native --prepared [--prepared-options <file>]` (or `compilePreparedScene()` from `@foxworth/superimg-node/source`).
- Do not pass `-o` unless the user asks for a specific path.
- Freeze `NodeEditEngine` (literal-only AST edits); prefer `SpatialPin` + `OriginPatchProposal` + Sigil request-only `proposeEdit`.

## 4. Monorepo Build, Chromium & Browser Workflow

| Recipe | When |
|---|---|
| `just build-render` | After any change under `types` / `core` / `playwright` / `node` / `cli` |
| `just rebuild-render` | Clean + full render stack when behavior looks stale |
| `just cli <args…>` | Prefer over raw `node …/cli.js` (builds stack first) |
| `just check-canary` | Pack release tarballs and verify strict downstream `.d.ts` + runtime execution |
| `just test-prepared` | Verify Rust prepared-scene runtime, 1,867-frame parity, CLI `--prepared` bundles, Swift GPU & Kotlin JVM |

- **Chromium:** Run `just cli doctor --json` before setup/export. Run `npx superimg setup` only on `CHROMIUM_MISSING`. `CHROMIUM_LAUNCH_DENIED` means leave the OS sandbox — do not re-install.
- **Browser inspection:** Follow [docs/browser-workflow.md](docs/browser-workflow.md). Reuse one task-owned `session.json` across edits, capture via `just browser-inspect`, verify changed source reached the page, and compare identical frames/viewports with `--compare`.

## 5. Deep References & Skills (Load On Demand)

- **Glossary & contracts:** [CONTEXT.md](CONTEXT.md), [docs/api.md](docs/api.md), [docs/cross-os-architecture.md](docs/cross-os-architecture.md), [docs/motion-vocabulary.md](docs/motion-vocabulary.md), [docs/inspection.md](docs/inspection.md), [docs/agent-distribution.md](docs/agent-distribution.md).
- **Repo skills (`skills/`):** `superimg` (full authoring manual), `superimg-pipeline`, `superimg-brief`, `animator`, `video-designer`, `superimg-review`, `superimg-variants`, `superimg-ship`, `superimg-arrangements`. Regenerate plugin adapters with `pnpm --filter @superimg/agent-plugins build`.
