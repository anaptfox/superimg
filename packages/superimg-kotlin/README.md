# SuperImg for Kotlin & Android

Native Kotlin Multiplatform & Jetpack Compose renderer for SuperImg `DisplayList v1` frames and `.superimg/` compiled artifacts.

## What this package provides

- **`DisplayList.kt`** (`commonMain`): Canonical `@Serializable` models for `@foxworth/superimg/display-list` (`schemaVersion = 1`), strict `validate()`, hex `#rrggbb[aa]` color parsing, and JSON serialization.
- **`ArtifactManifest.kt`** (`commonMain` + `jvmMain`/`androidMain`): `.superimg/` directory loader and cryptographic SHA-256 verifier (`artifact.json`, `media.json`, `job.json`, `program.mjs`, `assets/`, `fonts/`, path-traversal guard).
- **`JsRuntime.kt`** (`commonMain`): `SuperImgJsEngine` / `QuickJsEngineAdapter` contract, `SuperImgArtifactSession` driving `globalThis.__superimgNative.{loadArtifact, sampleArtifact, disposeArtifact}`, `CoalescedFrameScheduler` (single-in-flight, latest-pending discipline), and `SuperImgBenchmark` frame timing collector.
- **`SvgPathParser.kt`** (`commonMain`): Pure-Kotlin SVG `d` path parser (`M/L/H/V/C/S/Q/T/A/Z`) with W3C elliptical-arc-to-cubic conversion.
- **`SuperImgCanvas.kt`** (`androidMain`): Jetpack Compose composable rendering `DisplayListFrame` via Android `Canvas` (solid/linear/radial gradients, rounded rects, ellipses, SVG paths, `cover`/`contain`/`fill` images + `pixelArt` nearest-neighbor sampling, pre-wrapped text with vendored `Typeface`, nested clips, 2D affine matrices, opacity, `multiply`/`screen`/`overlay` blend modes, and `onFrameApplied` anchor callbacks).
- **`SuperImgMediaCodecExporter.kt`** (`androidMain`): Offscreen hardware-accelerated H.264/MP4 exporter using `MediaCodec` + `MediaMuxer` + `Surface`.

## Quick Start (Jetpack Compose + QuickJS/Hermes)

1. Compile your portable SuperImg template into a `.superimg/` artifact bundle and place it in Android `assets/` or app files directory.
2. Implement `QuickJsEngineAdapter` with your preferred Android JS VM (`quickjs-kt`, `zipline`, or Hermes):

```kotlin
class MyQuickJsEngine(private val quickJs: QuickJs) : QuickJsEngineAdapter() {
    override suspend fun evalRawOnVmThread(script: String, sourceName: String): String? =
        withContext(vmDispatcher) { quickJs.evaluate(script, sourceName)?.toString() }

    override fun close() = quickJs.close()
}
```

3. Load the verified artifact and mount `SuperImgCanvas`:

```kotlin
val artifact = ArtifactLoader.loadDirectory(artifactDir.absolutePath)
val sprites = artifact.decodeImageSprites()
val typefaces = SuperImgTypefaceRegistry.fromArtifact(artifact, context.cacheDir)
val session = SuperImgArtifactSession.load(engine, artifact)

SuperImgCanvas(
    session = session,
    playback = SuperImgPlayback.Automatic(framesPerSecond = 60),
    sprites = sprites,
    typefaces = typefaces,
    onFrameApplied = { applied ->
        val talkAnchor = applied.anchor(entity = "nell", named = "talk")
        // Position Compose overlay controls at talkAnchor
    },
)
```

## On-Device MP4 Export

```kotlin
val exporter = SuperImgMediaCodecExporter()
val result = exporter.exportMp4(
    session = session,
    outputFile = File(context.cacheDir, "export.mp4"),
    options = MediaCodecExportOptions(
        sprites = sprites,
        typefaces = typefaces,
        onProgress = { done, total -> /* update progress UI */ },
    ),
)
```

## Tests

```sh
gradle :jvmTest
```

See [Cross-OS Architecture](../../docs/cross-os-architecture.md) for the full `DisplayList v1` schema, `__superimgNative` bridge specification, portability rules, and profiling playbook.

## Prepared scenes on JVM and Android

`PreparedScene` loads trusted prepared JSON from the [Rust scene compiler](../superimg-rust/README.md). Its optional JNI library is loaded on first use. Each call serializes access to one Rust scene, copies the borrowed SIDL bytes into JVM storage, and decodes a regular `DisplayListFrame`. Supply the full trigger history on each seek. Omitted inputs return to their compiled defaults.

```kotlin
PreparedScene(programBytes).use { scene ->
    val frame = scene.sample(PreparedRequest(
        frame = 45,
        inputs = mapOf("speed" to 1.3),
        events = listOf(PreparedEvent(30, "tap:cta")),
        text = mapOf("headline" to "Live text"),
    ))
    // Pass frame to SuperImgCanvas(frame = frame) or retain it for later.
}
```

Keep one scene open for the playback session. Call `close()` when the session ends. Use `sampleBinary(request)` for owned SIDL bytes. The decoder preserves masks, shadows, styled text runs and video timestamps. Android Canvas draws styled runs and clips masks to their path. It does not yet draw shadows or decode video. Supply a sprite keyed by the video asset for its sampled timestamp.

From the repository root after `just build-render`, generate the reference fixture and run the JVM integration tests with `JAVA_HOME` set to a JDK. The JVM build script supports macOS and Linux.

```sh
fixtures=$(mktemp -d)
node packages/superimg-rust/tests/parity.mjs "$fixtures"
cd packages/superimg-kotlin
./build-prepared.sh jvm
gradle jvmTest -PpreparedFixture="$fixtures/card.json"
```

Other JVM applications can pass `-Djava.library.path=/absolute/path/to/build/prepared/jvm`. For an Android ARM64 AAR, set `ANDROID_NDK_HOME`, install the Rust `aarch64-linux-android` target and run `./build-prepared.sh android` before `gradle assembleRelease`. Rebuild after a clean or Rust source change. Gradle packages the generated shared object from `build/prepared/android/arm64-v8a`.

For [responsive prepared scenes](../superimg-rust/README.md#font-metrics-and-responsive-layout), set `viewport = PreparedViewport(320.0, 420.0)` on the request. Supply the matching font faces to the drawing host. The prepared data includes measurements only.
