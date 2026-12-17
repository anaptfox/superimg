# SuperImg Apple SwiftUI Demo (iOS 18+ & macOS 14+)

A real multiplatform SwiftUI app showcasing one authored SuperImg scene ([`scene/LaunchCard.media.ts`](./scene/LaunchCard.media.ts)) running natively on Apple:

- **120 Hz Metal GPU Canvas** (`SuperImgMetalSurface`) with static-prefix subtree caching
- **Typed Swift Inputs Codegen** (`LaunchCardInputs.swift` generated directly by `superimg build --target native --swift-out`)
- **Interactive Tap Hit-Testing & State Machine** (tap the CTA card to transition `idle` ↔ `celebrate`)
- **Native Video Texture Compositing** (`SuperImgVideoFrameProvider` compositing real H.264 frames inside the `.video` slot)
- **Live Audio & On-Device H.264 + 48 kHz AAC MP4 Export** (`SuperImgAudioEngine` + `SuperImgExporter` with zero FFmpeg)

## Quick Start

### 1. Recompile the scene & regenerate Swift bindings (optional — prebuilt in repo)
```bash
bash examples/apple-swiftui-demo/scripts/build-demo.sh
```

### 2. Run on macOS
```bash
cd examples/apple-swiftui-demo
swift run SuperImgDemoApp
```

### 3. Run automated end-to-end tests (macOS & iOS Simulator)
```bash
# macOS
cd examples/apple-swiftui-demo && swift test

# Booted iOS Simulator (from repo root)
just test-apple-demo
```

Or open `examples/apple-swiftui-demo/Package.swift` directly in Xcode and pick any iOS Simulator or Mac destination.

## Compare Rust and JavaScriptCore playback

On a Mac with Metal, build the render packages with `just build-render` and run this from the repository root.

```sh
bash examples/apple-swiftui-demo/scripts/benchmark-playback.sh 5
```

The script compiles LaunchCard to a temporary Rust program and uses the checked-in Apple artifact for JavaScriptCore. If the scene has changed, regenerate the Apple artifact first. The benchmark requires identical decoded frames for the whole 180-frame animation, including triggers at frames 30 and 108. It exercises the two public Swift sampling APIs in release mode, alternates which one runs first on each frame and uses separate Metal renderers and video caches with the same generated B-roll.

- Provider setup includes finding video timestamps and preloading them. Use `PLAYBACK_PRELOAD=0` to measure on-demand decoding. Preloading trades startup time and memory for lower playback latency. The demo cache holds up to 128 video images for this small two-second clip.
- The first pass is reported separately. The argument controls the number of subsequent measured passes. Sample time includes the bridge and Swift decoding. Render time includes drawing the display list and uploading the texture. Total percentiles use paired observations.
- `over60` and `over120` count frames taking more than 16.67 ms and 8.33 ms. This offscreen test runs as fast as possible. It excludes display presentation, UI scheduling, audio playback and scene loading. LaunchCard is authored at 60 fps.
- The separate Rust microbenchmark counts allocations inside the sampler. Swift, JavaScriptCore and renderer allocations are outside those counts. Swift owned-byte sampling and standalone decoding are separate diagnostics.

The SwiftUI demo continues to use JavaScriptCore for its live editing and interactions. The benchmark loads the optional Rust library directly.

## Compare Metal rendering paths

Set `SUPERIMG_GPU_COMPOSITOR=1` when launching the demo, or pass `useGPUCompositor: true` to `SuperImgMetalSurface`. The canvas uses the existing Core Graphics staging renderer while Metal compiles the shaders and for unsupported frames such as non-normal blends.

The opt-in compositor draws solid and short linear-gradient fills, rounded rectangles, ellipses, supported opaque round strokes and fitted image or video quads in Metal. CoreText shapes runs and rasterizes each new glyph mask into a 2048 × 2048 R8 atlas. Metal draws glyph instances with per-run color, opacity, transforms and clipping. Color fonts, masks, shadows and other complex paint use cropped Core Graphics layers. The layer and image cache holds up to 256 entries within 64 MiB, separate from the glyph atlas and video provider.

On macOS 15+ and iOS 18+, set `preloadMetalBuffers: true` in the async `SuperImgVideoFrameProvider` initializer for short clips. The demo enables this with the compositor. AVAssetReader decodes eligible frames to BGRA IOSurfaces, which Metal samples directly through CVMetalTextureCache. Zero-copy describes the handoff from decoded surface to Metal. The decoder may perform format and color conversion. Preloading is frame-count bounded, so size the cache for the source resolution. Rotated clips and unavailable buffers use the CGImage path. Registered live streams can supply a surface when the operation has no explicit timestamp.

The compositor targets SDR sRGB. It reads the decoded RGB profile and samples sRGB surfaces directly. For other RGB profiles it builds a 52 × 52 × 52 color lookup texture with Core Graphics and interpolates it in the Metal fragment shader. The cache retains up to four profiles. `videoColorTableCount` reports cumulative builds. Missing profiles or failed mappings use the image path. The conversion approximates the reference, especially at gamut boundaries. This benchmark does not qualify HDR playback.

For independent comparisons, `SuperImgGPURenderer` accepts `useGlyphAtlas` and `useVideoBuffers`, both enabled by default. Its `mediaStatistics` counts text operations, glyph instances, glyph rasterizations and mapped video frames.

Run this from the repository root after the same build steps as the playback benchmark.

```bash
GPU_BENCHMARK_DIR="$(mktemp -d)"
export GPU_BENCHMARK_DIR
bash examples/apple-swiftui-demo/scripts/benchmark-playback.sh 5
echo "$GPU_BENCHMARK_DIR"
```

On macOS 15+ this mode rotates five paths through the same display lists and video timestamps. Metal uses the staging renderer. GPU uses the original compositor with cached text layers and image uploads. Glyphs and Video enable each change independently. Both enables them together. The benchmark fails if any expected LaunchCard text operation or video frame falls back.

Timings cover completed offscreen RGBA8 textures, including GPU waits. They exclude sampling, preload, presentation and pixel readback. The direct drawable path submits asynchronously. The benchmark writes chronological timings to `samples.json`. A separate pass compares every channel against Metal and saves the worst frame pairs, including `worst-Both-metal.png` and `worst-Both.png`.

## Measure sustained playback in iOS Simulator

Build the render packages, install the Rust `aarch64-apple-ios-sim` target, and boot a dedicated arm64 iPhone simulator. Run the following from the repository root with its UDID in `SIMULATOR_UDID`.

```bash
results="$(mktemp -d)"
bash examples/apple-swiftui-demo/scripts/benchmark-ios.sh "$SIMULATOR_UDID" "$results" 60
cat "$results/summary.json"
```

The script installs a small UIKit benchmark app on the selected simulator. A 60 Hz CADisplayLink drives the 960 × 540 LaunchCard loop, including triggers at frames 30 and 108. Each callback samples the compiled scene in Rust and submits a drawable to Metal. The benchmark uses preloaded video and excludes startup, three seconds of warmup, SwiftUI updates and audio.

`playback.json` contains raw timings. `summary.json` reports callback gaps, submission and completion counts, resident memory samples and 15-second windows. `throughObservedCompletionMs` includes sampling, drawable acquisition, submission and waiting on a separate queue. `observedAfterTarget` compares the completion observation to the display link's target timestamp. Simulator timings cannot establish physical display presentation or device thermal behavior.

## Compare playback on an iPhone

The same harness supports a paired, unlocked development iPhone on iOS 18 or later. Install the Rust `aarch64-apple-ios` target and build the render packages. Set `IPHONE_UDID` to the physical device UDID, `IOS_PROFILE` to a development provisioning profile path covering that device and `com.superimg.bench.sustained`, and `IOS_IDENTITY` to the matching signing certificate SHA-1 from `security find-identity -v -p codesigning`.

```bash
results="$(mktemp -d)"
bash examples/apple-swiftui-demo/scripts/benchmark-ios.sh "$IPHONE_UDID" "$results/phone" 60 --device
bash examples/apple-swiftui-demo/scripts/benchmark-ios.sh "$SIMULATOR_UDID" "$results/sim" 60
```

The device command installs and launches the benchmark app. Keep it in the foreground through the warmup and measurement. It disables idle sleep during the run, then restores normal sleep behavior. Results are retrieved from the app container using a unique filename per launch.

Compare the scene and source hashes in `build.sha` and the timing distributions in `summary.json`. Both targets sample thermal state and resident memory approximately once per second. The iPhone additionally records Metal drawable presentation times. A positive `presentedTime` counts as a presentation, while an absent or zero value does not. Presentation latency includes waiting for display refresh. A 25 ms gap is 1.5 frame intervals at the requested 60 Hz.

## Test display pacing and 1080p in Simulator

Use a booted arm64 iOS simulator. The following command runs seven sequential measurements, each with three seconds of warmup followed by 20 seconds of recording.

```bash
results="$(mktemp -d)"
bash examples/apple-swiftui-demo/scripts/benchmark-ios.sh "$SIMULATOR_UDID" "$results" 20 --matrix
```

The baseline selects frames by rounding callback arrival time at 60 Hz and 960 × 540. Paced playback uses the display link's target timestamp, skips duplicate or expired work and limits outstanding command buffers to two. The iOS demo uses the same source clock with a newest-only stream of display targets. The benchmark samples Rust directly, outside the SwiftUI update loop.

The matrix tests 960 × 540 and 1920 × 1080 render targets. The 1080p case scales the original composition by 2×, including glyph rasterization, with the original B-roll resolution. For the 120 Hz request the script recompiles a temporary 120 fps variant of LaunchCard with 360 frames and keeps both triggers at the same times.

- `display-*` uses CADisplayLink and Metal drawables. Check `requestedHz`, `maxFPS`, `measured.callbackHz` and `measured.completedPerSecond` separately. A 60 Hz simulator normally advances two source slots per callback on the 120 fps timeline.
- `stress-*` uses an independent 120 Hz timer and waits for a completed offscreen texture on a worker. This measures rendering capacity without presentation. Its submission timestamp marks dispatch to the worker. Use `overRequestedBudget` to count completed renders exceeding 8.33 ms, and `skipReasons` and `skippedSlots` to identify work that was never rendered.
- The benchmark records drawable acquisition and encoding separately for display runs. The simulator cannot establish physical ProMotion cadence, actual presentation latency, or device thermal performance.
