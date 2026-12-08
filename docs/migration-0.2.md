# Migrating to SuperImg 0.2.0

SuperImg `0.2.0` consolidates the package export surface, removes the legacy HTML-string stdlib, folds first-party framework adapters into `@foxworth/superimg`, and version-locks all 4 public packages (`@foxworth/superimg`, `@foxworth/superimg-cli`, `@foxworth/superimg-node`, `@foxworth/superimg-interactions`).

## 1. Import Path Changes

| Before (`0.1.x`) | After (`0.2.0`) |
|---|---|
| `@foxworth/superimg/stdlib/math`, `/stdlib/easing`, `/stdlib/text` | `@foxworth/superimg/stdlib` |
| `@foxworth/superimg/stdlib/code` | `@foxworth/superimg/code` |
| `@foxworth/superimg/stdlib/arrange` | `@foxworth/superimg/arrange` |
| `sequence`, `together`, `choose`, `time` from `@foxworth/superimg` | `@foxworth/superimg/compose` |
| `present` from `@foxworth/superimg/player/program` | `@foxworth/superimg/compose` |
| `prepareProgram` from `@foxworth/superimg/composition/prepare` | `@foxworth/superimg/compose` |
| `visual`, `Instance`, `Scene` from `@foxworth/superimg` | `@foxworth/superimg/scene` |
| `@foxworth/superimg/player/dom`, `/player/scrubber` | `@foxworth/superimg/player` |
| `@foxworth/superimg/interactive/define`, `/interactive/player` | `@foxworth/superimg/interactive` |
| `@foxworth/superimg/react/player`, `/react/interactive`, `/react/session` | `@foxworth/superimg/react` |
| `describeMedia` from `@foxworth/superimg/runtime/describe` | `@foxworth/superimg/runtime/html` |
| `fontStylesheetLinks` from `@foxworth/superimg/runtime/describe` | `@foxworth/superimg/inspection` |
| `@foxworth/superimg/takes` | `@foxworth/superimg/review` |
| Separate `@superimg/next`, `@superimg/astro`, `@superimg/react-router`, `@superimg/tanstack-start`, `@superimg/docusaurus` | `@foxworth/superimg/next`, `/astro`, `/react-router`, `/tanstack-start`, `/docusaurus` |

> Note: `@foxworth/superimg/react/compile` remains an explicit opt-in subpath so default React playback never pulls in `@rolldown/browser`.

## 2. Removed Legacy HTML-String Stdlib

The deprecated HTML-string helpers `css`, `reveal`, `carousel`, `stack`, `backgrounds`, and `montage` have been removed from `@superimg/stdlib` and `ctx.std`.

- Replace HTML strings + `std.css(...)` with typed layout primitives (`Frame`, `Stack`, `Text`, `Fill`, `Image`, `Video`, `Vector`) from `@foxworth/superimg`.
- Use `Html({ id, width, height, html })` when embedding third-party HTML/Canvas/Lottie markup.
- Use `svgFragment(markup)` inside `Vector(...)` when embedding authored SVG snippets without triggering `RAW_SVG_IN_HTML`.

## 3. New Authoring & Runtime Helpers

```ts
import { video, Stack, Text, Vector, svgFragment } from "@foxworth/superimg";
import { span, env, seededRandom, clamp, easeOutCubic, mix } from "@foxworth/superimg/stdlib";
import { renderToHtml, renderMediaFrameHtml } from "@foxworth/superimg/runtime/html";
import { MediaFrame, Player, InteractivePlayer } from "@foxworth/superimg/react";
```

- `Stack({ columns: 3, gap: 16 }, ...)` renders an equal-column CSS Grid.
- `Text({ runs: [{ text: "Bold ", fontWeight: 700 }, { text: "and tinted", color: "#38bdf8" }] })` renders inline styled text spans.
- `renderToHtml({ media, edition: "square" })` selects a named edition during synchronous SSR HTML rendering.
- `player.seekLatest({ frame })` provides a serialized latest-wins seek queue for sliders/scrubbing without throwing `PLAYER_PRESENTATION_SUPERSEDED`.

## 4. Host, Bundler & CLI Changes

- **Project config:** Create `superimg.config.ts` using `defineSuperimgConfig({ plugins, assetsDir, defaults })` from `@foxworth/superimg-node/source` instead of monkey-patching Node module hooks.
- **Live IDE editing:** Pass `overrides: Map<string, string> | Record<string, string>` directly to `compileNodeMediaSource()` / `loadNodeMediaValue()`.
- **Electron hosts:** `init({ codecWorker: "auto" })` (default) automatically isolates native codecs in a child Node process (`ELECTRON_RUN_AS_NODE=1`) under Electron.
- **Vite hosts:** Use `superimgSubpathVite()` or `superimgVite()` from `@foxworth/superimg/vite` instead of parsing `package.json` `exports`.
- **CLI:** `superimg --help` is grouped into `Core Authoring`, `Media & Takes`, and `Advanced & Host`. `superimg export` exposes core flags prominently plus repeatable `--codec-option key=value` for advanced encoder tuning (existing individual flags remain accepted).
