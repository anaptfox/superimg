# SuperImg for Swift

Native Apple player and on-device exporter for **iOS 18+**, **iPadOS 18+**, and **macOS 13+** powered by system `JavaScriptCore`, `CoreGraphics`, `CoreText`, `CoreAnimation`, and `AVFoundation` — zero WebView, zero Chromium, zero Bare.

## Swift Package Manager

For a local checkout, add `.package(path: "../superimg-public/packages/superimg-swift")` to your package dependencies. Adjust the relative path for your checkout. Link `.product(name: "SuperImg", package: "superimg-swift")` in your target dependencies.

## Running SuperImg natively

### 1. Load a compiled `.superimg/` artifact (cross-OS `video()` / `image()` / `svg()`)

Compile any native-portable `*.media.ts` project once and open the exact same bundle on Web, macOS, iPadOS, and iOS:

```sh
superimg check examples/basics/hello-world/hello-world.media.ts --target native
superimg compile examples/basics/hello-world/hello-world.media.ts --target native -o HelloWorld.superimg
```

Keep `HelloWorld.superimg` as a directory. Use a folder reference in your app bundle or declare `.copy("HelloWorld.superimg")` in SwiftPM target resources and pass `in: .module` to `load`. Run the following code on the main actor.

```swift
import SuperImg

struct Patch: Encodable { let title: String }
let artifact = try await SuperImgArtifact.load(named: "HelloWorld")
let player = try SuperImgTimelinePlayer(artifact: artifact, patch: Patch(title: "First edition"))
try player.setDataPatch(encodable: Patch(title: "Second edition"))
player.seek(toSeconds: 2.5)
```

Mount the player in `SuperImgMacCanvas` or `SuperImgMacSurface` on macOS, or `SuperImgCanvas` or `SuperImgSurface` on iOS and iPadOS. For Metal, `frame.hitTest(point, in: view.bounds.size, entityOnly: true)` uses the same centered aspect fit as the canvas and ignores the letterbox margins.

### 2. Export from the player

Each request captures the selected edition and data patch when it starts. The PNG defaults to the current playhead. The MP4 covers the full timeline.

```swift
let png = try await player.renderPNG()
let mp4URL = try await player.exportMP4(to: destinationURL)
```

### 3. Live app-driven `Scene` with atomic anchors (e.g. Sunday Meadow)

Existing `SuperImgScene<State>`, `SuperImgPlayer<State>`, `SuperImgCanvas`, and `SuperImgSurface` APIs remain 100% supported. Use `installSuperImgSampler` or `installSuperImgDisplayListSampler` from [authoring.ts](authoring.ts) when a scene is driven by live host state and needs `onFrameApplied` anchors synced in the same `CATransaction`.

## Supported DisplayList v1 Paint

Rendered via shared sRGB `SuperImgGraphicsRenderer` (`CoreGraphics` + `CoreText`):
- `rect` (solid fill, linear/radial gradients, corner radius, borders/strokes)
- `ellipse` (solid/gradient fill, stroke)
- `path` (full SVG `d` parser including elliptical arcs, fillRule, dashed strokes)
- `image` (`cover`, `contain`, `fill`, `pixelArt` nearest-neighbor, rounded clip)
- `text` (pre-wrapped lines from shared pure-JS `parseFontMetrics`, CoreText rendering with vendored `.ttf`/`.otf` registration)
- Nested `clips`, 2D affine `matrix`, `opacity`, `blendMode` (`normal`, `multiply`, `screen`, `overlay`), and spatial `anchors`.

Use `SuperImgBenchmark` / `SuperImgFrameMetrics` to measure per-frame sample + render times against 60fps/120fps budgets.

## Rebuilding the bundled JSC runtime & running checks

```sh
node packages/superimg-core/scripts/build-jsc-runtime.mjs
swift test --package-path packages/superimg-swift
pnpm exec vitest run packages/superimg-stdlib/src/tree/display-list.test.ts packages/superimg-runtime-conformance/src/cross-os.test.ts
```
