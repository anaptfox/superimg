# Changelog

## 0.3.0 (2026-12-07)

- The SDK, CLI, Node runtime and interactions packages ship together at 0.3.0. Existing configuration, inspection and timeline compatibility APIs remain available.
- Media projects can select sources by route or collection, share folder layouts through `_layout.ts`, and export directly from Node with an in-memory project configuration.
- Inspection adds multi-scale QA strips and encoded audio loudness measurements. Takes now share a project-level store.

## 0.2.0 (2026-12-06)

### Breaking Changes

- **Consolidated `@foxworth/superimg` export map (38 → 29 JS subpaths, 0 duplicate pairs):**
  - Replaced partial `./stdlib/{math,easing,text,code,arrange}` sub-slices with a single tree-shakeable `@foxworth/superimg/stdlib` barrel (pure math, windowing, easings, color, safe-area, exposure, noise, stagger, spring, timing, motion presets).
  - Consolidated playback onto `@foxworth/superimg/player` (absorbed `./player/dom` and `./player/scrubber`) and React onto `@foxworth/superimg/react` (absorbed `./react/player`, `./react/interactive`, and `./react/session`; `./react/compile` remains opt-in).
  - Consolidated interactive authoring & controllers onto `@foxworth/superimg/interactive` (absorbed `./interactive/define` and `./interactive/player`).
  - Consolidated retained composition onto `@foxworth/superimg/compose` (absorbed `./player/program` `present` and `./composition/prepare` `prepareProgram`).
  - Moved spatial scenes (`visual`, `Instance`, `Scene`) onto `@foxworth/superimg/scene`.
  - Consolidated `describeMedia` onto `@foxworth/superimg/runtime/html` (removed `./runtime/describe`), `fontStylesheetLinks` onto `@foxworth/superimg/inspection`, and portable takes onto `@foxworth/superimg/review` (removed `./takes`).
- **Deleted legacy HTML-string stdlib:** Removed `css`, `reveal`, `carousel`, `stack`, `backgrounds`, and `montage` modules from `@superimg/stdlib` and `ctx.std`. Use typed `Frame`/`Stack`/`Text`/`Vector` trees and `Html()` as the sole opaque markup escape.
- **Version alignment:** All 4 public packages (`@foxworth/superimg`, `@foxworth/superimg-cli`, `@foxworth/superimg-node`, `@foxworth/superimg-interactions`) are now version-locked at `0.2.0`.

See [docs/migration-0.2.md](docs/migration-0.2.md) for the complete before → after migration table.

### New Features & Ergonomics

- **First-party framework subpaths:** Folded Next.js, Astro, React Router, TanStack Start, and Docusaurus adapters directly into `@foxworth/superimg/{next,astro,react-router,tanstack-start,docusaurus}` with optional peer dependencies, plus `superimgSubpathVite()` / `superimgVite()` on `@foxworth/superimg/vite`.
- **New authoring primitives:**
  - `span(t, start, end, easing?)`, `env(t, inStart, inEnd, outStart, outEnd)`, and `seededRandom(seed)` in `@foxworth/superimg/stdlib`.
  - `svgFragment(markup)` and `vector.colorMatrix()` (`feColorMatrix`) + `blendMode` on vector paint props.
  - Inline rich text `runs` (`TextRun[]`) on `Text`, `aspectRatio` on box primitives, and equal-column CSS grid `columns` on `Stack`.
  - Zero-JS responsive `<MediaFrame>` (`@foxworth/superimg/react`) and `renderMediaFrameHtml()` (`@foxworth/superimg/runtime/html`, `@foxworth/superimg/player`).
  - `edition?: string` support on `renderToHtml` / `renderStillHtml`.
- **Frame clock, state, facts, and cel animation:**
  - Discrete `ctx.time` clock (`frame`, `seconds`, `progress`, `fps`, `total`, `loop`, `dt`, `prev`, `next`), checkpointed `state: { init, step }` + `ctx.history(offset)`, and `ctx.report()` + `superimg facts`.
  - `onN`, `exposure`, `noise`, `boil`, and `spring.exact` / `spring.stepped` (lazy-loaded capabilities in the browser Player to keep first-play budgets lean).
  - `vsvg` tagged template, `Raster()`, and `inspect still|strip|onion|changed|motion`.
- **Host, bundler, and player seams:**
  - Optional `superimg.config.{ts,mjs,js}` (`defineSuperimgConfig`) supporting custom Rolldown `plugins` (spliced before input snapshotting), shared `assetsDir`, `authoringFacades`, and `defaults`.
  - In-memory `overrides?: Map<string, string> | Record<string, string>` on `compileNodeMediaSource` / `loadNodeMediaValue` (no temp-directory copies for IDE/Electron hosts).
  - Serialized latest-wins `seekLatest(to)` on `DomPlayer` and `Player`.
  - `codecWorker?: "auto" | "inline" | "subprocess"` on `InitOptions` (auto-isolates native codecs via `ELECTRON_RUN_AS_NODE=1` under Electron).
- **CLI & Takes hygiene:**
  - Grouped `superimg --help` into `Core Authoring`, `Media & Takes`, and `Advanced & Host`.
  - Streamlined `superimg export --help` to 17 core flags plus repeatable `--codec-option key=value` (legacy tuning flags remain supported).
  - Hardened `takes` source scoping to canonicalize symlinks and exclude `dist/`, `node_modules/`, and `.superimg/`.
  - Added zero-drift doc snippet verification (`scripts/verify-doc-snippets.mjs --strict`) to `pnpm verify:docs` and `just check`.

### Bug Fixes

- Fixed `director.span()` misinterpreting phase names ending in `s` (e.g. `"focus"`, `"stats"`, `"cards"`) as duration strings.
- Calibrated `SPARSE_FOCAL` to include `VectorImage`, `Raster`, and `SvgArtwork` as focal nodes and report as a warning instead of a hard error.
- Emitted SVG `opacity="..."` presentation attribute cleanly on non-motion SVG nodes.
- Isolated `resolveSceneTree`, `spring-curve`, `player-resolve`, and lazy `exposure`/`noise` capabilities to keep first-play browser Player bundles under 65 KB gzipped.

## 0.1.x (Previous Pre-Release History)

- Added semantic vector authoring with `Vector` and `vector.group/path/defs/mask/clip/text/run`, namespace-aware lowering, geometry/reference diagnostics, and versioned inspect-tree coverage. `render()` roots are now MediaElement trees; use boxed `Html()` for deliberately opaque markup. Removed the shallow `Card`, `LowerThird`, and `Caption` primitives in favor of local `Frame`/`Stack`/`Text` compositions.
- Added omakase input-driven playback: `drive: "scroll" | "pointer"` on `Player` / `PassivePlayer` seeks the authored timeline. `Plate({ src })` plus `superimg plate` compile a short photoreal clip to a seekable atlas.
- Added concise `video`, `image`, `svg`, and `ogImage` authoring helpers over canonical `MediaDefinition`, deterministic `collection()`, responsive editions, root data variants, organic destinations, schema-0 discovery, and atomic export receipts.
