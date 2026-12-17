package dev.superimg

import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlinx.serialization.json.Json
import kotlin.test.*

class PreparedSceneTest {
    private val fixture get() = File(System.getProperty("preparedFixture"))
    private val program get() = fixture.readBytes()

    @Test fun stackMovesWhenTitleWraps() {
        PreparedScene(fixture.resolveSibling("copy.json").readBytes()).use { scene ->
            fun sample(title: String) = scene.sample(PreparedRequest(
                frame = 0, text = mapOf("title" to title, "price" to "$11.75"),
            )).ops.associateBy { it.id }
            val short = sample("Soup")
            val long = sample("Vegetable soup with bread and butter")
            val delta = long.getValue("title").bounds.height - short.getValue("title").bounds.height
            assertTrue(delta > 0.0)
            for (id in listOf("detail", "rule")) {
                assertEquals(delta, long.getValue(id).bounds.y - short.getValue(id).bounds.y, 0.0001)
            }
            assertEquals("$11.75", (long.getValue("price") as DisplayOp.Text).lines.single().text)
            assertEquals(short, sample("Soup"))
        }
    }

    @Test fun matchesEveryReferenceRequest() {
        for (name in listOf("pulse", "copy", "card", "layout", "lower", "cover", "transforms")) compare(name)
    }

    private fun compare(name: String) {
        val requests = Json.decodeFromString<List<PreparedRequest>>(
            fixture.resolveSibling("$name.requests.json").readText(),
        )
        val reference = ByteBuffer.wrap(fixture.resolveSibling("$name.node.bin").readBytes())
            .order(ByteOrder.LITTLE_ENDIAN)
        assertTrue(requests.isNotEmpty())
        PreparedScene(fixture.resolveSibling("$name.json").readBytes()).use { scene ->
            requests.forEachIndexed { index, request ->
                val expected = ByteArray(reference.int)
                reference.get(expected)
                val actual = scene.sampleBinary(request)
                assertContentEquals(expected, actual, "request $index")
                DisplayListBinaryDecoder.decode(actual)
            }
        }
        assertFalse(reference.hasRemaining())
    }

    @Test fun textReflowsAndResets() {
        PreparedScene(program).use { scene ->
            val request = PreparedRequest(frame = 45, events = listOf(PreparedEvent(30, "tap:cta")))
            val before = scene.sampleBinary(request)
            val title = "A new title 🦊 that wraps across several lines"
            val changed = scene.sample(request.copy(text = mapOf("headline" to title)))
            val headline = changed.ops.single { it.id == "headline" } as DisplayOp.Text
            assertEquals(title, headline.lines.joinToString(" ") { it.text })
            assertTrue(headline.lines.size > 1)
            assertTrue(headline.lines.zipWithNext().all { (a, b) -> b.baselineY > a.baselineY })
            assertTrue(headline.bounds.height > headline.fontSize)
            assertEquals("State: Celebrate!", (changed.ops.single { it.id == "cta-label" } as DisplayOp.Text).lines.first().text)
            assertFailsWith<IllegalArgumentException> { scene.sample(request.copy(text = mapOf("unknown" to title))) }
            assertContentEquals(before, scene.sampleBinary(request))
        }
    }

    @Test fun sampleSeekAndClose() {
        assertFailsWith<IllegalArgumentException> { PreparedScene("{}".encodeToByteArray()) }
        val scene = PreparedScene(program)
        val idle = PreparedRequest(0)
        scene.use {
            val bytes = scene.sampleBinary(idle)
            val frame = scene.sample(PreparedRequest(45, inputs = mapOf("speed" to 1.3),
                events = listOf(PreparedEvent(30, "tap:cta"))))
            assertEquals(13, frame.ops.size)
            assertEquals("State: Celebrate!", (frame.ops.single { it.id == "cta-label" } as DisplayOp.Text).lines.first().text)
            assertEquals("ACTIVE · ", (frame.ops.single { it.id == "runs-caption" } as DisplayOp.Text).lines.first().runs!!.first().text)
            assertNotNull(frame.ops.single { it.id == "cta-card" }.shadow)
            assertNotNull(frame.ops.single { it.id == "emblem" }.mask)
            assertTrue(frame.ops.filterIsInstance<DisplayOp.Video>().single().atSeconds!! > 0)
            assertFailsWith<IllegalArgumentException> { scene.sample(idle.copy(frame = 180)) }
            assertFailsWith<IllegalArgumentException> { scene.sample(idle.copy(inputs = mapOf("speed" to 999.0))) }
            assertContentEquals(bytes, scene.sampleBinary(idle))
        }
        scene.close()
        assertFailsWith<IllegalStateException> { scene.sample(idle) }
    }

    @Test fun statefulZeroJsonMatchesFullRequest() {
        PreparedScene(program).use { scene ->
            val state = PreparedState(
                inputs = mapOf("speed" to 1.3),
                events = listOf(PreparedEvent(30, "tap:cta")),
                text = mapOf("headline" to "Zero-JSON JNI"),
            )
            scene.setState(state)
            for (frame in listOf(0, 15, 30, 45, 90, 179)) {
                val zeroJsonBytes = scene.sampleFrameBinary(frame)
                val zeroJsonFrame = scene.sampleFrame(frame)
                val fullRequest = PreparedRequest(
                    frame = frame,
                    inputs = state.inputs,
                    events = state.events,
                    text = state.text,
                )
                assertContentEquals(zeroJsonBytes, scene.sampleBinary(fullRequest))
                assertEquals(DisplayListBinaryDecoder.decode(zeroJsonBytes), zeroJsonFrame)
            }
            assertFailsWith<IllegalArgumentException> { scene.sampleFrame(-1) }
            assertFailsWith<IllegalArgumentException> { scene.sampleFrame(180) }
        }
    }

    @Test fun loadFromArtifactBundleWhenProvided() {
        val bundlePath = System.getProperty("preparedBundle") ?: return
        val (scene, artifact) = PreparedScene.loadFromArtifact(bundlePath)
        scene.use {
            assertEquals(180, artifact.media.clock.totalFrames)
            assertTrue(artifact.manifest.files.any { f -> f.path == "prepared.json" })
            val frame = it.sample(
                PreparedRequest(
                    frame = 45,
                    inputs = mapOf("speed" to 1.3),
                    text = mapOf("headline" to "Bundle Kotlin"),
                    events = listOf(PreparedEvent(30, "tap:cta")),
                ),
            )
            assertEquals("Bundle Kotlin", (frame.ops.single { op -> op.id == "headline" } as DisplayOp.Text).lines.single().text)
            assertEquals("State: Celebrate!", (frame.ops.single { op -> op.id == "cta-label" } as DisplayOp.Text).lines.first().text)
        }

        // Unified playback source auto-selects Rust prepared backend when prepared.json is present
        SuperImgPlaybackSource.load(bundlePath).use { source ->
            assertEquals(SuperImgPlaybackBackend.RUST_PREPARED, source.backend)
            val rustSource = assertIs<SuperImgPlaybackSource.RustPrepared>(source)
            rustSource.scene.setState(PreparedState(text = mapOf("headline" to "Unified Source")))
            val frame = rustSource.scene.sampleFrame(0)
            assertEquals("Unified Source", (frame.ops.single { op -> op.id == "headline" } as DisplayOp.Text).lines.single().text)
        }

        // Opting out selects JS VM fallback cleanly on the same verified artifact
        SuperImgPlaybackSource.load(bundlePath, preferRustPrepared = false).use { source ->
            assertEquals(SuperImgPlaybackBackend.JS_VM, source.backend)
            assertIs<SuperImgPlaybackSource.JsVm>(source)
        }
    }
}
