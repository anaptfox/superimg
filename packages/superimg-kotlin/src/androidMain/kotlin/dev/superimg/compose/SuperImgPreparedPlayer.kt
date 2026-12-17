package dev.superimg.compose

import android.content.Context
import android.graphics.Color
import android.graphics.Path
import android.graphics.PorterDuff
import android.os.Handler
import android.os.HandlerThread
import android.os.Process
import android.util.AttributeSet
import android.view.Choreographer
import android.view.SurfaceHolder
import android.view.SurfaceView
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import dev.superimg.BoundedReuseCache
import dev.superimg.PreparedScene
import dev.superimg.PreparedState
import dev.superimg.SuperImgFramePacer
import dev.superimg.SuperImgRenderGate

/**
 * Off-main-thread Android [SurfaceView] player for Rust [PreparedScene] playback.
 *
 * Mirrors Apple's `SuperImgMetalPlayerView`:
 * - A dedicated [HandlerThread] owns its own [Choreographer], [SuperImgFramePacer],
 *   and hardware-accelerated [SurfaceHolder.lockHardwareCanvas] draw loop.
 * - UI-thread work or Compose recomposition never blocks frame pacing or rendering.
 * - Steady-state frames invoke [PreparedScene.sampleFrame] with zero per-frame JSON
 *   encoding and zero `ByteArray` allocations.
 */
public class SuperImgPreparedSurfaceView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
) : SurfaceView(context, attrs), SurfaceHolder.Callback {

    private data class RenderTicket(
        val frame: Int,
        val state: PreparedState,
    )

    private val stateLock = Any()
    private var scene: PreparedScene? = null
    private var fps: Double = 60.0
    private var totalFrames: Int = 1
    private var loop: Boolean = true
    private var playing: Boolean = true
    private var currentFrame: Int = 0
    private var preparedState: PreparedState = PreparedState()
    private var sprites: Map<String, SuperImgSprite> = emptyMap()
    private var typefaces: SuperImgTypefaceRegistry = SuperImgTypefaceRegistry.Empty
    private var videoProvider: SuperImgVideoFrameProvider? = null
    private var onError: ((Throwable) -> Unit)? = null

    private var surfaceReady: Boolean = false
    private var surfaceWidth: Int = 0
    private var surfaceHeight: Int = 0

    private val renderGate = SuperImgRenderGate<RenderTicket>(maxInFlight = 1)
    private var pacerThread: HandlerThread? = null
    private var pacerHandler: Handler? = null
    private var renderThread: HandlerThread? = null
    private var renderHandler: Handler? = null
    private var pacer: SuperImgFramePacer = SuperImgFramePacer(60.0)
    private var choreographerRunning: Boolean = false
    private val pathCache = BoundedReuseCache<String, Path>(DisplayListAndroidRenderer.PATH_CACHE_CAPACITY)

    private val frameCallback = object : Choreographer.FrameCallback {
        override fun doFrame(frameTimeNanos: Long) {
            if (!choreographerRunning) return
            val ticket = synchronized(stateLock) {
                if (!playing || !surfaceReady || scene == null || totalFrames <= 0) {
                    null
                } else {
                    val slot = pacer.nextSlot(frameTimeNanos / 1_000_000_000.0)
                    if (slot != null) {
                        val nextFrame = if (loop) {
                            slot % totalFrames
                        } else {
                            minOf(slot, totalFrames - 1)
                        }
                        currentFrame = nextFrame
                        RenderTicket(frame = nextFrame, state = preparedState)
                    } else {
                        null
                    }
                }
            }
            if (ticket != null) {
                when (val outcome = renderGate.submit(ticket)) {
                    is SuperImgRenderGate.SubmitOutcome.Start -> {
                        renderHandler?.post { runWorker(outcome.ticket) }
                    }
                    is SuperImgRenderGate.SubmitOutcome.Coalesced,
                    SuperImgRenderGate.SubmitOutcome.InFlight -> Unit
                }
            }
            if (choreographerRunning) {
                Choreographer.getInstance().postFrameCallback(this)
            }
        }
    }

    init {
        holder.addCallback(this)
    }

    public fun configure(
        scene: PreparedScene,
        fps: Double,
        totalFrames: Int,
        state: PreparedState = PreparedState(),
        isPlaying: Boolean = true,
        loop: Boolean = true,
        sprites: Map<String, SuperImgSprite> = emptyMap(),
        typefaces: SuperImgTypefaceRegistry = SuperImgTypefaceRegistry.Empty,
        videoProvider: SuperImgVideoFrameProvider? = null,
        onError: ((Throwable) -> Unit)? = null,
    ) {
        val safeFps = if (fps.isFinite() && fps > 0.0) fps else 60.0
        val safeTotal = maxOf(1, totalFrames)
        val resetPacer: Boolean
        synchronized(stateLock) {
            resetPacer = this.scene !== scene || this.fps != safeFps || this.playing != isPlaying
            this.scene = scene
            this.fps = safeFps
            this.totalFrames = safeTotal
            this.preparedState = state
            this.playing = isPlaying
            this.loop = loop
            this.sprites = sprites
            this.typefaces = typefaces
            this.videoProvider = videoProvider
            this.onError = onError
            if (this.currentFrame >= safeTotal) {
                this.currentFrame = safeTotal - 1
            }
        }
        if (resetPacer) {
            pacerHandler?.post { pacer = SuperImgFramePacer(safeFps) }
        }
        updatePlaybackLoop()
        requestSingleFrame()
    }

    public fun updateState(state: PreparedState) {
        val changed = synchronized(stateLock) {
            if (preparedState == state) false
            else {
                preparedState = state
                true
            }
        }
        if (changed) {
            requestSingleFrame()
        }
    }

    public fun seek(frame: Int) {
        val safeFrame = synchronized(stateLock) {
            val clamped = frame.coerceIn(0, maxOf(0, totalFrames - 1))
            currentFrame = clamped
            clamped
        }
        pacerHandler?.post { pacer.reset() }
        val ticket = synchronized(stateLock) {
            if (!surfaceReady || scene == null) null else RenderTicket(safeFrame, preparedState)
        }
        if (ticket != null) {
            when (val outcome = renderGate.submit(ticket)) {
                is SuperImgRenderGate.SubmitOutcome.Start -> renderHandler?.post { runWorker(outcome.ticket) }
                is SuperImgRenderGate.SubmitOutcome.Coalesced,
                SuperImgRenderGate.SubmitOutcome.InFlight -> Unit
            }
        }
    }

    public fun stop() {
        choreographerRunning = false
        renderGate.drainPending()
        pacerHandler?.post {
            Choreographer.getInstance().removeFrameCallback(frameCallback)
        }
        pacerThread?.quitSafely()
        renderThread?.quitSafely()
        pacerThread = null
        pacerHandler = null
        renderThread = null
        renderHandler = null
    }

    override fun surfaceCreated(holder: SurfaceHolder) {
        ensureThreads()
        synchronized(stateLock) {
            surfaceReady = true
            surfaceWidth = width
            surfaceHeight = height
        }
        updatePlaybackLoop()
        requestSingleFrame()
    }

    override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
        synchronized(stateLock) {
            surfaceReady = width > 0 && height > 0
            surfaceWidth = width
            surfaceHeight = height
        }
        requestSingleFrame()
    }

    override fun surfaceDestroyed(holder: SurfaceHolder) {
        synchronized(stateLock) {
            surfaceReady = false
        }
        stop()
    }

    override fun onDetachedFromWindow() {
        stop()
        super.onDetachedFromWindow()
    }

    private fun ensureThreads() {
        if (pacerThread == null) {
            val pt = HandlerThread("superimg.prepared.pacer", Process.THREAD_PRIORITY_DISPLAY)
            pt.start()
            pacerThread = pt
            pacerHandler = Handler(pt.looper)
        }
        if (renderThread == null) {
            val rt = HandlerThread("superimg.prepared.render", Process.THREAD_PRIORITY_DISPLAY)
            rt.start()
            renderThread = rt
            renderHandler = Handler(rt.looper)
        }
    }

    private fun updatePlaybackLoop() {
        val shouldRun = synchronized(stateLock) { surfaceReady && playing && scene != null }
        val handler = pacerHandler ?: return
        handler.post {
            if (shouldRun && !choreographerRunning) {
                val targetFps = synchronized(stateLock) { fps }
                pacer = SuperImgFramePacer(targetFps)
                choreographerRunning = true
                Choreographer.getInstance().postFrameCallback(frameCallback)
            } else if (!shouldRun && choreographerRunning) {
                choreographerRunning = false
                Choreographer.getInstance().removeFrameCallback(frameCallback)
            }
        }
    }

    private fun requestSingleFrame() {
        val ticket = synchronized(stateLock) {
            if (!surfaceReady || scene == null) null else RenderTicket(currentFrame, preparedState)
        } ?: return
        when (val outcome = renderGate.submit(ticket)) {
            is SuperImgRenderGate.SubmitOutcome.Start -> renderHandler?.post { runWorker(outcome.ticket) }
            is SuperImgRenderGate.SubmitOutcome.Coalesced,
            SuperImgRenderGate.SubmitOutcome.InFlight -> Unit
        }
    }

    private fun runWorker(initial: RenderTicket) {
        var current = initial
        while (true) {
            renderGate.takePending()?.let { current = it }
            renderGate.beginWork()
            try {
                drawTicket(current)
            } catch (t: Throwable) {
                val callback = synchronized(stateLock) { onError }
                callback?.invoke(t)
            } finally {
                renderGate.endWork()
            }
            when (val next = renderGate.finishWorkerTurn()) {
                is SuperImgRenderGate.NextOutcome.Next -> current = next.ticket
                is SuperImgRenderGate.NextOutcome.DroppedInFlight,
                SuperImgRenderGate.NextOutcome.Idle -> return
            }
        }
    }

    private fun drawTicket(ticket: RenderTicket) {
        val snapshot = synchronized(stateLock) {
            val activeScene = scene
            if (!surfaceReady || activeScene == null || surfaceWidth <= 0 || surfaceHeight <= 0) {
                null
            } else {
                DrawSnapshot(
                    scene = activeScene,
                    width = surfaceWidth,
                    height = surfaceHeight,
                    sprites = sprites,
                    typefaces = typefaces,
                    videoProvider = videoProvider,
                )
            }
        } ?: return

        snapshot.scene.setState(ticket.state)
        val frame = snapshot.scene.sampleFrame(ticket.frame)

        val surface = holder.surface
        if (surface == null || !surface.isValid) return
        val canvas = try {
            holder.lockHardwareCanvas()
        } catch (_: Throwable) {
            holder.lockCanvas()
        } ?: return

        try {
            canvas.drawColor(Color.TRANSPARENT, PorterDuff.Mode.CLEAR)
            DisplayListAndroidRenderer.drawFrame(
                canvas = canvas,
                viewportWidthPx = snapshot.width.toFloat(),
                viewportHeightPx = snapshot.height.toFloat(),
                frame = frame,
                sprites = snapshot.sprites,
                typefaces = snapshot.typefaces,
                pathCache = pathCache,
                videoProvider = snapshot.videoProvider,
            )
        } finally {
            try {
                holder.unlockCanvasAndPost(canvas)
            } catch (_: IllegalStateException) {
                // Surface was torn down while drawing.
            }
        }
    }

    private data class DrawSnapshot(
        val scene: PreparedScene,
        val width: Int,
        val height: Int,
        val sprites: Map<String, SuperImgSprite>,
        val typefaces: SuperImgTypefaceRegistry,
        val videoProvider: SuperImgVideoFrameProvider?,
    )
}

/**
 * Jetpack Compose wrapper around [SuperImgPreparedSurfaceView] for zero-recomposition,
 * off-main-thread Rust prepared playback.
 */
@Composable
public fun SuperImgPreparedCanvas(
    scene: PreparedScene,
    fps: Double,
    totalFrames: Int,
    modifier: Modifier = Modifier,
    state: PreparedState = PreparedState(),
    isPlaying: Boolean = true,
    loop: Boolean = true,
    sprites: Map<String, SuperImgSprite> = emptyMap(),
    typefaces: SuperImgTypefaceRegistry = SuperImgTypefaceRegistry.Empty,
    videoProvider: SuperImgVideoFrameProvider? = null,
    onError: ((Throwable) -> Unit)? = null,
) {
    val holderRef = remember { arrayOfNulls<SuperImgPreparedSurfaceView>(1) }

    DisposableEffect(Unit) {
        onDispose {
            holderRef[0]?.stop()
            holderRef[0] = null
        }
    }

    AndroidView(
        modifier = modifier.fillMaxSize(),
        factory = { ctx ->
            SuperImgPreparedSurfaceView(ctx).also { view ->
                holderRef[0] = view
                view.configure(
                    scene = scene,
                    fps = fps,
                    totalFrames = totalFrames,
                    state = state,
                    isPlaying = isPlaying,
                    loop = loop,
                    sprites = sprites,
                    typefaces = typefaces,
                    videoProvider = videoProvider,
                    onError = onError,
                )
            }
        },
        update = { view ->
            view.configure(
                scene = scene,
                fps = fps,
                totalFrames = totalFrames,
                state = state,
                isPlaying = isPlaying,
                loop = loop,
                sprites = sprites,
                typefaces = typefaces,
                videoProvider = videoProvider,
                onError = onError,
            )
        },
    )

    SideEffect {
        holderRef[0]?.updateState(state)
    }
}
