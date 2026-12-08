# RFC: SuperImg Developer Code Studio (`@foxworth/superimg/code`)

- **Status:** Phase 1 implemented and verified (structured `Code` lowering, multi-language lexers, 16 themes, Magic Move, semantic folding, queryable `layout()`, `Terminal` ANSI/asciinema engine, bundled JetBrains Mono, `ctx.measureText`, 7 developer demos); Phases 2–4 planned.
- **Date:** 2026-11-28
- **Design Targets:** High-density code walkthroughs, modal systems editing & terminal benchmarks, synchronized algorithm-to-diagram execution traces, and single-source interactive essays.
- **Breaking Changes:** Explicitly approved where they collapse legacy debt, eliminate divergent code paths, or unify fragmented primitives.

---

## 1. Executive Summary & Synthesis of the 4 Specialist Reviews

Auditing the live monorepo revealed that our current `Code` story isn't merely underpowered—it is structurally broken across every layer:
- **Syntax lexer ([code.ts:71-146](../../packages/superimg-stdlib/src/code.ts#L71-L146)):** `highlight()` ignores `options.lang`, shares one global keyword bag across all languages, treats `#` as a comment in CSS/JS/Rust/Markdown, and hardcodes `<pre class="shiki" style="background-color:...">`.
- **HTML/DOM lowering ([lower.ts:22,111,370-432,880-894](../../packages/superimg-stdlib/src/tree/lower.ts#L880-L894)):** Emits nested `<pre><pre><code>`, silently drops `pad: 16`, forces **DOMPurify on every frame** (0% cache hit under animation), and regex-slices HTML strings for `reveal`.
- **Layout, SVG & DisplayList ([layout.ts:262-267](../../packages/superimg-stdlib/src/tree/layout.ts#L262-L267), [lower-svg.ts:19-21,334-363](../../packages/superimg-stdlib/src/tree/lower-svg.ts#L334-L363), [display-list.ts:733-799](../../packages/superimg-stdlib/src/tree/display-list.ts#L733-L799)):** Hardcode `14px / 1.45`, ignore `lang`, collapse blank lines in SVG (`<tspan dy>` bug), have zero bundled monospace `.ttf` for Edge `resvg`, and strip all syntax colors to monochrome in `display-list.ts`.
- **Bundler & validation traps:** `@foxworth/superimg/code` isn't wired into `plugin.shared.ts` / `@rolldown/browser`; `scanners.ts:84-104` false-positives `UNDEFINED_IN_OUTPUT`/`NULL_IN_OUTPUT` on JS/TS code mentioning `null`/`undefined`; `tree-paint.ts:7` omits `"Code"` from `FOCAL_TAGS`; `video()` requires static `duration` even when `resolve()` computes it.

Running our initial proposal through four specialist reviewers (**Tooling**, **DX**, **Domain**, **DOM & Rendering**) surfaced four transformative architectural learnings:

1. **Cut 21+ shallow exports down to 5–6 deep primitives** (DX + Domain):
   - Unify `codeSteps`, `editorTape`, `codeTrace`, `fromDiff`, and `fromMarkdown` into **one dual-addressable `CodeTimeline`** (addressable by clock `at: seconds` *and* continuous `step: 1.35` / `"step-id"`).
   - Collapse `layoutCode` / `layoutEditor` / `layoutTerminal` into **one polymorphic `layout()`** (mirroring `@foxworth/superimg/charts`), with declarative `Code()` and `Terminal()` as thin wrappers over `layout().artwork`.
   - Delete `EditorWindow`, `TmuxSplit`, `Callout`, `TypePopup`, `KeycapHud`, `InlineSlider`, `fromVhsTape`, `CodeCamera`, `TokenLink`, `TokenFlight`, and `*.walkthrough.md`—absorb them into cohesive options (`chrome`, `annotations`, `hud`, `params`, `camera`) or SuperImg's canonical shared primitives (`SpatialCamera`, `VisualAnchor`/`EntityHandoff`, `SceneHitRegion`, `*.script.md`).
2. **Use a Structured `MediaElement<"Code">` (`StructuredCodeProps`) with ZERO `props.html` and ZERO lexer in lowerers** (DOM + Tooling reconciliation):
   - Pure `Vector` (`Option A1`) would force DOMPurify on every frame in browser Player (`lower.ts:499-500,634`), break `xml:space="preserve"` indentation in HTML `<svg>`, and cause software SVG repaint overhead for 400 tokens.
   - Structured `MediaElement<"Code">` (`Option B`) added to `ESCAPED_PRIMITIVES` (`lower.ts:111`):
     - Achieves **0ms DOMPurify** in production `render-only` Player at 60fps (`morphdom` patches stably prefixed `id="si-code-..."` tokens).
     - **Shrinks eager `createDomPlayer` by ~2 KB gzip** by deleting static `../code.js` imports from `lower.ts`, `lower-svg.ts`, and `display-list.ts`.
     - Lowers natively to **Edge `resvg` SVG** (bundled monospace `.ttf`, explicit `x`/`y` `<text>`, geometric `<path>` box-drawing & squigglies) AND **full-color DisplayList** (Swift/Kotlin/native) with viewport clip + affine camera matrix.
     - Eliminates 400 false `LOW_CONTRAST_TEXT` / `IDENTITY_FLICKER` / `FLOW_TEXT_LINE_OVERLAP` validator failures on dimmed lines, Dracula/Nord comments, and Magic Move tokens.
     - Exposes `layout().toVisualFrame()` / first-class `Scene` integration so code participates in shared-world `SpatialCamera`, `AnchorLink`, `EntityHandoff`, and `SceneHitRegion`.
3. **Bake keystroke SFX into ONE deterministic WAV clip per tape** (Tooling + Domain):
   - `resolve()` already supports `audio?: AudioValue` (`packages/superimg-types/src/resolve.ts:90`), and both `Player` and `NodeVideoEncoder` support `data:audio/wav;base64,...` while keeping `portability: "self-contained"`.
   - Emitting 300 separate `AudioClip`s would explode `resources.ts`, Media IR tracks/assets, and WebAudio voices. Pre-mixing seeded procedural/sampled keystrokes into **one** deterministic WAV clip (`role: "sfx"`, `showInTimeline: false`) keeps IR/WebAudio $O(1)$ and passes `resolveMediaIR({ verify: true })` bit-for-bit.
4. **Unify SuperImg's shared spatial, interactive, and script primitives instead of forking them** (Domain):
   - Unify `SpatialCamera` + `SceneCameraPatch` + `film.closeOn()` into one camera contract supporting instance/anchor/rect `fit`, stage clamping, and smooth Van Wijk–Nuij log-zoom interpolation.
   - Upgrade `VisualAnchor` with optional `bounds` + `baselineY`; promote cross-panel connectors/flights (`AnchorLink` / `EntityHandoff` / `Connect`) to work across `Code` ↔ `Terminal` ↔ `Charts` ↔ `Vector`.
   - Upgrade `InteractivePlayerController` to support `hover-enter`/`hover-leave`/`focus`/`scrub` triggers alongside `click`, and stop stripping `semantic.hit` on non-`Scene` nodes (`definition.ts:300`).
   - Demonstrate a shared lesson authored in ordinary TypeScript and rendered with existing media APIs.

---

## 2. Canonical API Surface (`@foxworth/superimg/code` + Shared Scene Primitives)

### `@foxworth/superimg/code` — 5 Core Exports (+ Types)

```ts
// 1. Declarative MediaElements (80% happy path)
export function Code<TState = unknown>(props: CodeProps<TState>): MediaElement;
export function Terminal(props: TerminalProps): MediaElement;

// 2. Unified Timeline Builders (clock-driven AND step-driven; implements TapePlan / .resolve())
export const code: {
  steps<TState = unknown>(steps: readonly CodeStepInput<TState>[], opts?: CodeTimelineOptions): CodeTimeline<TState>;
  tape(initial?: string, opts?: CodeTapeOptions): CodeTapeBuilder;
  fromDiff(unifiedDiff: string, opts?: FromDiffOptions): CodeTimeline;
  fromMarkdown(markdown: string, opts?: FromMarkdownOptions): CodeTimeline<{ prose: string }>;
};

export const terminal: {
  tape(opts?: TerminalTapeOptions): TerminalTapeBuilder;
  fromCast(asciinemaV2: string, opts?: FromCastOptions): TerminalTimeline;
};

// 3. Polymorphic Queryable Geometry Engine (20% precision path, mirrors @foxworth/superimg/charts)
export function layout<TState = unknown>(source: CodeLayoutInput<TState>, opts: CodeLayoutOptions): CodeLayout<TState>;
export function layout(source: TerminalLayoutInput, opts: TerminalLayoutOptions): TerminalLayout;
```

### Shared Spatial Primitives (`@foxworth/superimg/scene`, usable with Code, Charts, Vector, Terminal)
- Unified `SpatialCamera` (`fit` by instance id, qualified anchor id, or `SceneBounds`; `clampTo`, `align`, `maxZoom`, `interpolateCamera()`).
- `VisualAnchor` upgraded with `{ x, y, angle?, bounds?, baselineY? }`.
- `Connect` / `AnchorLink` & `EntityHandoff` (`mode: "arc" | "flight"`) bridging any two resolved anchors/bounds across `Code`, `Terminal`, `Charts`, and `Vector`.

### Structured Lowering Contract (`StructuredCodeProps` on `MediaElement<"Code">`)
- Zero `props.html`, zero lexer imports in `lower.ts` / `lower-svg.ts` / `display-list.ts`.
- Carries deterministic pre-measured monospace grid geometry: `fontFamily`, `fontSize`, `lineHeight`, `ligatures`, `background`, `foreground`, optional `camera: { x, y, zoom }`, `gutter`, layered `rects` (`under`/`over`), geometric `paths` (wavy diagnostics, seamless terminal box-drawing & block elements), `lines` (compact inline colored runs for static/line mode), `tokens` (stably keyed Magic Move tokens with `id`, `x`, `y`, `tx`, `ty`, `scale`, `opacity`, `color`), and `hitRegions` (wired into `SceneSnapshot` / `data-si-node` + `data-si-actions`).
- All token DOM ids strictly prefixed (`si-code-${scope}-${key}`) to satisfy `escapedId()` (`lower.ts:119-128`) and stay 100% DOMPurify-free.

---

## 3. Approved Breaking Changes (Complete Inventory)

| # | Breaking Change | Files Affected | Why It Pays Off |
|---|---|---|---|
| **BC-1** | **Delete `@foxworth/superimg/stdlib/code`, remove `ctx.std.code` from `Stdlib` & `STDLIB_CAPABILITIES`, remove stale `Code` from `template-runtime.ts` / `template-public.ts`; consolidate everything into `@foxworth/superimg/code`.** | `packages/superimg/package.json`, `tsdown.shared.ts`, `stdlib-capability-*.ts`, `template-runtime.ts`, `template-public.ts`, `check-platform-self-contained.mjs`, `plugin.shared.ts`, `build-browser-virtuals.mjs` | One canonical entrypoint (matching `/charts`); wires browser/workerd virtual bundling via `bundleEntry()`. |
| **BC-2** | **Replace `Code.props.html` with `StructuredCodeProps`; add `"Code"` to `ESCAPED_PRIMITIVES`; delete `sliceHighlightedCodeHtml` and remove `../code.js` imports from `lower.ts`, `lower-svg.ts`, and `display-list.ts`.** | `packages/superimg-stdlib/src/tree/{code-node,layout,lower,lower-svg,display-list}.ts`, `packages/superimg-core/src/rendering/render-frame.ts` | Kills nested `<pre><pre>`, fixes monochrome DisplayList & dropped `pad`, achieves 0ms DOMPurify at 60fps, shrinks eager Player by ~2 KB gzip. |
| **BC-3** | **Replace the single-regex `tokenize()` in `stdlib/src/code.ts` with real language-aware synchronous tokenizers + 15+ themes + optional pre-tokenized `HighlightedCode` IR input.** | `packages/superimg-stdlib/src/code/*` | Real per-language grammar highlighting (TS/TSX/JS, Rust, Python, Go, Swift, CSS, HTML, JSON, Bash, SQL, Diff, MD) with zero Player bloat + Shiki/Twoslash build-time hook. |
| **BC-4** | **Bundle compact monospace SFNT `.ttf` (JetBrains Mono Regular/Bold/Italic) alongside `bundled-inter.ts`; expose `ctx.measureText` on render contexts; fix `OS/2.fsSelection` bit 7 check in `font-metrics.ts`.** | `packages/superimg-core/src/rendering/bundled-*.ts`, `create-render-context.ts`, `packages/superimg-stdlib/src/svg/font-metrics.ts`, `packages/superimg-types/src/types.ts` | Pixel-exact baselines and monospace cell metrics across DOM, Chromium, Edge `resvg`, and DisplayList; fixes `charts.layout()` metric accuracy too. |
| **BC-5** | **Make `VideoInput.duration` optional when `resolve` is provided.** | `packages/superimg-types/src/define.ts` | Lets `video({ resolve: () => tape.resolve(), render })` work without dummy durations. |
| **BC-6** | **Fix `scanHtmlIssues` false positives on `null`/`undefined` in `Code` content; add `"Code"` to `FOCAL_TAGS`; update `dom-presenter.ts` to skip `domRevision` bumps for non-target spans.** | `packages/superimg-core/src/validation/{scanners,tree-paint}.ts`, `packages/superimg-media/src/dom-presenter.ts` | Zero false `check` warnings on JS/TS snippets, proper square-card focal scoring, zero wasted DOM queries during Magic Move. |
| **BC-7** | **Unify `SpatialCamera` / `SceneCameraPatch` / `film.closeOn()` into one camera contract; add `bounds`/`baselineY` to `VisualAnchor`; generalize `Connect`/`EntityHandoff`.** *(Phase 3)* | `packages/superimg-types/src/scene.ts`, `packages/superimg-stdlib/src/tree/scene.ts`, `packages/superimg-interactive/src/scene-helpers.ts`, `packages/superimg-film/src/camera.ts` | Eliminates 3-way camera fragmentation; makes code/charts/diagrams share one camera & anchor truth. |
| **BC-8** | **Enable part-level `semantic.hit` + `hover-enter`/`hover-leave`/`focus`/`scrub` triggers in `InteractivePlayerController`; upgrade `SceneGuideStep` with `data`/`note`/derived duration.** *(Phase 4)* | `packages/superimg-interactive/src/{contracts,definition,controller}.ts` | Unlocks live hover-linked & scrubbable interactive essays without a React/DOM widget hack. |

---

## 4. Domain Invariants (Locked Before Implementation)

1. **Token identity precedence (no Magic Move spaghetti):** (1) Explicit author `entityId` (duplicates throw `CodeLayoutError`); (2) line-level LCS anchor pass → intra-line identifier/literal matching by token kind + proximity (punctuation & whitespace crossfade in place, never fly across distant lines); (3) deterministic left-to-right tie-break.
2. **Fold stability & source-line monotonicity:** Folding lines `10..25` keeps source numbering `9, …, 26`. Querying a folded line/token returns `{ folded: true, foldId, bounds: foldPillBounds }` (never throws or `NaN`), smoothly interpolating as fold progress `0→1` animates.
3. **Deterministic random-access scrubbing:** `editorTape` and `terminalTape` compile once into frozen event logs + periodic keyframes for pure $O(\log N)$ `stateAt(seconds)`. Seeded PRNG (`std.alea`) only — zero `Math.random()`. Passes `resolveMediaIR({ verify: true })` bit-for-bit.
4. **Single monospace grid truth:** Tabs expanded before layout (`tabSize`, default 2); grapheme + UAX #11 East Asian Width (`0`/`1`/`2` cells); terminal box-drawing (`U+2500–U+257F`) and block elements (`U+2580–U+259F`) lowered to crisp geometric `paths`/`rects` spanning full cells so TUI boxes have zero seams at any `lineHeight`.
5. **Dual-clock hygiene:** `TapePlan` supports `mode: "natural"` (integer microsecond accumulation for `resolve()`) and `mode: "fixed"` (`fit: "scale"` or explicit `TAPE_OVERFLOW` finding). Every `CodeTimeline` supports both `at: seconds` and continuous `step: number | string`.
6. **Zoom crispness & AA stability:** Set `-webkit-font-smoothing: antialiased; text-rendering: geometricPrecision` on `Code` root (no subpixel/grayscale AA pop on start/stop); keep fractional `round4` deltas during motion; omit `will-change: transform` when `zoom > 1.05` so Blink re-rasterizes vector text cleanly at zoomed scale.

---

## 5. Phased Execution Plan & Verification Gates

### Phase 1: Structured Engine, Multi-Lang Lexer, Queryable `layout()`, Magic Move, Annotations & `Terminal`
**Goal:** Replace the broken `Code` foundation end-to-end, wire bundling/validation/lowering parity, and ship a working `Code` + `Terminal` + `Magic Move` + `Annotations` + `layout()` engine that rewrites our existing developer examples from 200–340 lines down to ~35–60 lines.

- **1A. Rendering, Typography & Bundling Foundation (BC-1, BC-2, BC-4, BC-5, BC-6)**
  - Bundle JetBrains Mono Regular/Bold/Italic `.ttf` alongside `bundled-inter.ts`; fix `OS/2.fsSelection` bit 7 in `font-metrics.ts`; expose `ctx.measureText` on render contexts.
  - Define `StructuredCodeProps` on `MediaElement<"Code">`; add `"Code"` to `ESCAPED_PRIMITIVES`; rewrite `layout.ts`, `lower.ts`, `lower-svg.ts`, and `display-list.ts` for `Code` (zero `props.html`, zero `../code.js` import, full color, camera transform + clip, geometric paths, prefixed `si-code-*` ids).
  - Decouple `render-frame.ts:1` from `@superimg/stdlib/tree` barrel; remove `stdlib/code`, `ctx.std.code`, stale `template-runtime.ts` `Code` export; wire `@foxworth/superimg/code` into `plugin.shared.ts`, `plugin.ts`, `plugin.browser.ts`, and `build-browser-virtuals.mjs` (`bundleEntry()`).
  - Make `VideoInput.duration` optional when `resolve` is present; fix `scanners.ts` (`null`/`undefined` inside `Code`), `tree-paint.ts` (`FOCAL_TAGS`), and `dom-presenter.ts` (`targetMembership` check).
- **1B. Real Tokenization, Themes & Annotation Directives (BC-3)**
  - Language-aware synchronous lexers (TS/TSX/JS, Rust, Python, Go, Swift, CSS, HTML, JSON, Bash, SQL, Diff, Markdown) + `HighlightedCode` pre-tokenized input contract.
  - 15+ themes (`tokyo-night`, `catppuccin-mocha`, `catppuccin-latte`, `rose-pine`, `gruvbox-dark`, `vitesse-dark`, `vitesse-light`, `one-dark-pro`, `night-owl`, `kanagawa`, `midnight`, plus existing 5 themes) + open custom `CodeTheme` object.
  - Directive parser (`// !focus`, `!mark`, `!diff`, `!callout`, `!error`, `!type`, `!fold`, `!endfold`, `!anchor`, `!concept`, `# !...` for Python/Bash) + explicit prop-based `annotations`.
- **1C. Queryable `layout()`, `code.steps()` (Magic Move + Folding + `fromDiff` + `fromMarkdown`), & `Terminal` (`terminal.tape` + `fromCast`)**
  - Monospace cell grid (`wcwidth` + tab expansion + `fontSize: "auto"` fitting) returning `{ artwork, bounds, line(), range(), token(), match(), anchor(), cursor, state, diagnostics }`.
  - 3-tier Magic Move token differ + spring FLIP interpolation + in-place semantic fold/unfold + auto-collision-avoiding callouts & type/error popups + built-in viewport `camera` (`"auto"` / `{ focus, padding, zoom }` with log-zoom interpolation).
  - `Terminal` + `terminal.tape()` (full ANSI SGR 16/256/truecolor, `\r` overwrite, braille spinners, progress bars, shell command highlighting, smooth scrollback, geometric box-drawing/block elements) + `terminal.fromCast()` (asciinema v2).
- **1D. Rewrite Examples + Verification Gate**
  - Rewrite `before-after-code`, `code-focus`, `code-reveal`, and `terminal` in `examples/developer/`.
  - **Gate:** Unit tests (`stdlib`, `core`, `player`, `interactive`), `pnpm --filter @foxworth/superimg run verify` (including `check-player-bundle-size.mjs` ≤ 38 KB / 45 KB / 65 KB, `check-workerd-compat`, `check-platform-self-contained`, `publint`, `attw`), `just cli check --craft`, and `just cli inspect report --review` at both `1920x1080` and `1080x1920` (visual pixel audit).

---

### Phase 2: `code.tape()` (Human Typing + Real Vim Mode + Single-Clip Keystroke Audio) & Build-Time Shiki/Twoslash
**Goal:** Deliver a full deterministic live-coding simulation workflow—authentic modal Vim editing, natural seeded cadence with typos/autocomplete, synthesized mechanical keystroke SFX in O(1) audio clips, and optional build-time VS Code/TypeScript accuracy.

- `code.tape()` deterministic compiler (`EditorTapePlan` with frozen event log + keyframe snapshots for $O(\log N)$ `sample(t)`): `.type()`, `.backspace()`, `.pause()`, `.autocomplete()`, `.morph()`, `.trace()`, `.mark()`, `.hold()`, and real **Vim modal state machine** (`vim: true` — `NORMAL`/`INSERT`/`VISUAL`, motions `h/j/k/l/w/b/e/f/t/%/gg/G`, text objects `ciw`/`di"`/`dd`/`yy`/`p`/`o`, `:w` command bar, relative line numbers, `chrome: "nvim"`, `hud: "keys"`).
- Deterministic **1-clip WAV audio synthesizer** (`tape.resolve({ audio: { profile: "tactile-switch" | "topre" | "soft-laptop" } })`) mixing seeded keyclicks/spacebar/enter/error chimes into one self-contained `data:audio/wav;base64,...` `AudioClip` (`role: "sfx"`, `showInTimeline: false`).
- Optional build-time Node/Vite plugin (`?superimg-code` / `?twoslash`) with content-addressed `.superimg/cache/code/<sha256>.json` cache + CLI `superimg code snapshot-diff <revA>..<revB>` for deterministic git-diff fixtures (wired across all 5 compiler surfaces: `bundler.ts`, `vite.ts`, `source-graph.ts`, `native-surface-imports.d.ts`, browser fallback).

---

### Phase 3: Unified `SpatialCamera`, `Connect` / `EntityHandoff` & Synchronized Execution Traces (BC-7)
**Goal:** Unify SuperImg's spatial camera and anchor/entity model so code, math, charts, and memory diagrams compose seamlessly as one pedagogical world.

- Unify `SpatialCamera`, `SceneCameraPatch`, and `film.closeOn()` into one `Camera` contract (`focus`/`fit` supporting instance ids, qualified anchors, and `SceneBounds`, plus `clampTo`, `align`, `maxZoom`, and Van Wijk–Nuij `interpolateCamera()`).
- Upgrade `VisualAnchor` with `bounds?` + `baselineY?`; expose `CodeLayout.toVisualFrame()` so `Code` mounts cleanly inside `Scene()` without `<foreignObject>`.
- Ship `Connect` / `AnchorLink` & `EntityHandoff` (`mode: "arc" | "flight"`) across `Code`, `Terminal`, `Charts`, and `Vector`.
- First-class execution traces (`activeLine`, inline `values` lenses, typed `state`, shared variable-to-diagram color palettes) with a flagship algorithm + live data-structure showcase.

---

### Phase 4: Interactive Essays and Live `params` Scrubbing (BC-8)
**Goal:** Add interactive primitives and demonstrate how an example can reuse lesson data in an essay, film, and stills.

- Stop stripping `semantic.hit` on non-`Scene` elements (`definition.ts:300`); support part/token-level `SceneHitRegion` registration for `Code` tokens, `concept` ids, and `params`.
- Extend `InteractivePlayerController` (`controller.ts`) with delegated `hover-enter`, `hover-leave`, `focus`, `blur`, and pointer `scrub` actions (coalesced cleanly with `MediaSession` latest-wins updates).
- Upgrade `SceneGuideStep<TData>` to accept `data`, `note`/prose, checkpoint prompts, and `TapePlan`-derived durations.
- The cache-key example builds the essay, film, and stills from one TypeScript lesson using interactive, video, and collection definitions.
