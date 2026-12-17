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

## Optional Rust playback for prepared scenes

Use the [prepared compiler](../superimg-rust/README.md) to build a trusted program. The Apple package can also run without the Rust library. When requested, Rust playback reports a loading error if the symbols are missing.

On macOS, run `cargo build --locked --release --manifest-path ../superimg-rust/Cargo.toml` from this directory. Pass a local URL for the resulting `../superimg-rust/target/release/libsuperimg_rust.dylib`. On iOS, build for `aarch64-apple-ios` or `aarch64-apple-ios-sim` and link the corresponding `libsuperimg_rust.a` into the app. Export and retain all four C symbols with these app linker flags and omit the library URL.

```text
-Wl,-export_dynamic,-u,_si_scene_new,-u,_si_scene_sample,-u,_si_scene_error,-u,_si_scene_free
```

Prepare LaunchCard with these compiler options to expose numeric speed and a plain text headline.

```json
{"inputs":{"speed":{"min":0.25,"max":2.5,"default":1}},"text":{"headline":"headline"}}
```

Sample and render the resulting program as follows. Use a nil `libraryURL` for the linked archive. A longer title wraps within the prepared text box. Reserve room for additional lines because fixed siblings keep their authored positions.

```swift
let scene = try SuperImgPreparedScene(program: programData, libraryURL: libraryURL)
let frame = try await scene.sample(.init(
    frame: 45,
    inputs: ["speed": 1.5],
    text: ["headline": "Swift playback"],
    events: [.init(frame: 30, trigger: "tap:cta")]
))
let image = try SuperImgGraphicsRenderer.render(frame)
await scene.close()
```

Each request supplies all overrides and the ordered event history. Omitting an override restores its prepared value. Use `sample(at:)` to seek by seconds and `sampleBinary(_:)` for an owned SIDL buffer. The actor serializes calls and releases the sampler on close or deallocation. Use the decoded frame with the existing renderers, hit testing and export APIs. Video and image assets remain the host's responsibility.

Set `SUPERIMG_RUST_LIBRARY` to the macOS library path and `SUPERIMG_RUST_CARD` to the prepared LaunchCard JSON path, then run `swift test --filter PreparedSceneTests` to include the Rust integration check.

For complete byte comparisons, run `node packages/superimg-rust/tests/parity.mjs "$fixtures"` from the repository root with an existing scratch directory. Set `SUPERIMG_RUST_PARITY` to its absolute path, `SUPERIMG_RUST_CARD` to its `card.json` and `SUPERIMG_RUST_LIBRARY` to the release dylib before running the Swift tests. The stacked text fixture also checks position changes for content following a wrapped title.

For a scene compiled with [responsive layout and font metrics](../superimg-rust/README.md#font-metrics-and-responsive-layout), pass `viewport: .init(width: 320, height: 420)` on the request to reflow the scene. Register the same font files with Core Text for drawing. The parity test directory must also include the generated layout fixture.
