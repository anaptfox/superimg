package dev.superimg

import java.io.Closeable
import java.nio.ByteBuffer
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

@Serializable
public data class PreparedEvent(val frame: Int, val trigger: String)

@Serializable
public data class PreparedViewport(val width: Double, val height: Double)

@Serializable
public data class PreparedState(
    val variant: String = "default",
    val inputs: Map<String, Double> = emptyMap(),
    val events: List<PreparedEvent> = emptyList(),
    val text: Map<String, String> = emptyMap(),
    val viewport: PreparedViewport? = null,
)

@Serializable
public data class PreparedRequest(
    val frame: Int,
    val variant: String = "default",
    val inputs: Map<String, Double> = emptyMap(),
    val events: List<PreparedEvent> = emptyList(),
    val text: Map<String, String> = emptyMap(),
    val viewport: PreparedViewport? = null,
) {
    public fun toState(): PreparedState = PreparedState(
        variant = variant,
        inputs = inputs,
        events = events,
        text = text,
        viewport = viewport,
    )
}

/**
 * Runtime backend selected when loading a verified `.superimg/` bundle.
 */
public enum class SuperImgPlaybackBackend {
    /** Zero-JS Rust prepared runtime (`prepared.json` verified in `artifact.json`). */
    RUST_PREPARED,
    /** Fallback JS VM runtime (`program.js` executed via `SuperImgSession`). */
    JS_VM,
}

/**
 * Unified verified `.superimg/` bundle source. Automatically prefers the Rust
 * prepared runtime when `prepared.json` is manifest-hashed in `artifact.json`
 * and the JNI library is available, falling back cleanly to the JS VM artifact.
 */
public sealed class SuperImgPlaybackSource : Closeable {
    public abstract val artifact: LoadedSuperImgArtifact
    public abstract val backend: SuperImgPlaybackBackend

    public class RustPrepared(
        public val scene: PreparedScene,
        override val artifact: LoadedSuperImgArtifact,
    ) : SuperImgPlaybackSource() {
        override val backend: SuperImgPlaybackBackend = SuperImgPlaybackBackend.RUST_PREPARED
        override fun close() {
            scene.close()
        }
    }

    public class JsVm(
        override val artifact: LoadedSuperImgArtifact,
    ) : SuperImgPlaybackSource() {
        override val backend: SuperImgPlaybackBackend = SuperImgPlaybackBackend.JS_VM
        override fun close() = Unit
    }

    public companion object {
        /**
         * Verify a `.superimg/` directory on disk and select the fastest available runtime.
         */
        public fun load(
            directoryPath: String,
            preferRustPrepared: Boolean = true,
        ): SuperImgPlaybackSource = fromArtifact(
            artifact = ArtifactLoader.loadDirectory(directoryPath),
            preferRustPrepared = preferRustPrepared,
        )

        /**
         * Select the fastest available runtime from an already-verified [LoadedSuperImgArtifact].
         */
        public fun fromArtifact(
            artifact: LoadedSuperImgArtifact,
            preferRustPrepared: Boolean = true,
        ): SuperImgPlaybackSource {
            if (preferRustPrepared && artifact.rawFiles.containsKey("prepared.json")) {
                val scene = try {
                    PreparedScene.fromArtifact(artifact)
                } catch (_: UnsatisfiedLinkError) {
                    null
                }
                if (scene != null) {
                    return RustPrepared(scene = scene, artifact = artifact)
                }
            }
            return JsVm(artifact = artifact)
        }
    }
}

private class DirectByteBufferSidlSource(
    private val buffer: ByteBuffer,
    override val size: Int,
) : SidlByteSource {
    override fun byteAt(index: Int): Byte = buffer.get(index)

    override fun copyRange(start: Int, length: Int): ByteArray {
        val out = ByteArray(length)
        for (i in 0 until length) {
            out[i] = buffer.get(start + i)
        }
        return out
    }
}

/**
 * One Rust playback context. Use [use] or call [close] when finished.
 *
 * Steady-state playback caches the active [PreparedState] in Rust via [setState] and samples
 * subsequent frames through [sampleFrame] / [sample] with zero per-frame JSON encoding and
 * zero per-frame `ByteArray` copies (reusing a native `DirectByteBuffer`).
 */
public class PreparedScene(program: ByteArray) : Closeable {
    private var handle = PreparedNative.open(program).also {
        require(it != 0L) { PreparedNative.error().decodeToString() }
    }
    private var activeState: PreparedState? = null
    private var scratchBuffer: ByteBuffer = ByteBuffer.allocateDirect(INITIAL_BUFFER_CAPACITY)

    /**
     * Update the active variant, inputs, events, text overrides, and viewport once in Rust.
     * Subsequent [sampleFrame] calls reuse this state with zero JSON serialization.
     */
    @Synchronized
    public fun setState(state: PreparedState) {
        check(handle != 0L) { "Prepared scene is closed" }
        if (activeState == state) return
        val json = stateJson.encodeToString(state).encodeToByteArray()
        if (!PreparedNative.setState(handle, json)) {
            throw IllegalArgumentException(PreparedNative.error().decodeToString())
        }
        activeState = state
    }

    /**
     * Sample a frame using the previously configured [PreparedState], decoding directly from
     * a reusable `DirectByteBuffer` with zero per-frame JSON or frame-buffer allocations.
     */
    @Synchronized
    public fun sampleFrame(frame: Int): DisplayListFrame {
        check(handle != 0L) { "Prepared scene is closed" }
        require(frame >= 0) { "Frame index must be non-negative: $frame" }
        val size = sampleFrameIntoScratch(frame)
        return DisplayListBinaryDecoder.decode(DirectByteBufferSidlSource(scratchBuffer, size))
    }

    /**
     * Sample raw SIDL binary bytes for a frame using the previously configured [PreparedState]
     * without encoding JSON.
     */
    @Synchronized
    public fun sampleFrameBinary(frame: Int): ByteArray {
        check(handle != 0L) { "Prepared scene is closed" }
        require(frame >= 0) { "Frame index must be non-negative: $frame" }
        return PreparedNative.sampleFrame(handle, frame)
            ?: throw IllegalArgumentException(PreparedNative.error().decodeToString())
    }

    /**
     * Sample a full [PreparedRequest], automatically syncing state only when changed and
     * decoding via the zero-JSON, zero-copy `DirectByteBuffer` fast path.
     */
    @Synchronized
    public fun sample(request: PreparedRequest): DisplayListFrame {
        check(handle != 0L) { "Prepared scene is closed" }
        require(request.frame >= 0) { "Frame index must be non-negative: ${request.frame}" }
        val state = request.toState()
        if (activeState != state) {
            setState(state)
        }
        return sampleFrame(request.frame)
    }

    /**
     * Sample raw SIDL binary bytes for a [PreparedRequest], automatically skipping JSON
     * serialization whenever [PreparedRequest.toState] is unchanged from the prior frame.
     */
    @Synchronized
    public fun sampleBinary(request: PreparedRequest): ByteArray {
        check(handle != 0L) { "Prepared scene is closed" }
        require(request.frame >= 0) { "Frame index must be non-negative: ${request.frame}" }
        val state = request.toState()
        if (activeState != state) {
            setState(state)
        }
        return sampleFrameBinary(request.frame)
    }

    private fun sampleFrameIntoScratch(frame: Int): Int {
        var result = PreparedNative.sampleFrameInto(handle, frame, scratchBuffer)
        if (result < -1) {
            val required = -(result + 2)
            val nextCapacity = maxOf(required, scratchBuffer.capacity() * 2)
            scratchBuffer = ByteBuffer.allocateDirect(nextCapacity)
            result = PreparedNative.sampleFrameInto(handle, frame, scratchBuffer)
        }
        if (result < 0) {
            throw IllegalArgumentException(PreparedNative.error().decodeToString())
        }
        return result
    }

    @Synchronized
    override fun close() {
        if (handle != 0L) {
            PreparedNative.dispose(handle)
            handle = 0L
            activeState = null
        }
    }

    public companion object {
        private const val INITIAL_BUFFER_CAPACITY = 64 * 1024

        /**
         * Open `prepared.json` from an already-verified [LoadedSuperImgArtifact] without a JS engine.
         */
        public fun fromArtifact(artifact: LoadedSuperImgArtifact): PreparedScene {
            val bytes = artifact.rawFiles["prepared.json"]
                ?: throw ArtifactIntegrityException(
                    "artifact_integrity",
                    "Artifact does not contain prepared.json",
                )
            return PreparedScene(bytes)
        }

        /**
         * Verify a `.superimg/` directory on disk and open its `prepared.json` sidecar alongside the artifact.
         */
        public fun loadFromArtifact(directoryPath: String): Pair<PreparedScene, LoadedSuperImgArtifact> {
            val artifact = ArtifactLoader.loadDirectory(directoryPath)
            return fromArtifact(artifact) to artifact
        }
    }
}

private val stateJson = Json { encodeDefaults = true }

private object PreparedNative {
    init { System.loadLibrary("superimg_jni") }

    external fun open(program: ByteArray): Long
    external fun sample(handle: Long, request: ByteArray): ByteArray?
    external fun setState(handle: Long, state: ByteArray): Boolean
    external fun sampleFrame(handle: Long, frame: Int): ByteArray?
    external fun sampleFrameInto(handle: Long, frame: Int, directBuffer: ByteBuffer): Int
    external fun error(): ByteArray
    external fun dispose(handle: Long)
}
