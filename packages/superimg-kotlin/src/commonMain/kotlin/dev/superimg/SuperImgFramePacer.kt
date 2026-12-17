package dev.superimg

import kotlin.math.floor

internal expect class PlatformLock() {
    fun <T> withLock(block: () -> T): T
}

/**
 * Maps display deadlines to monotonically increasing source frame numbers.
 * Mirrors `SuperImgFramePacer` in `packages/superimg-swift/Sources/SuperImg/FramePacer.swift`.
 *
 * Create a fresh pacer when starting or resuming playback. Late callbacks skip ahead
 * without catch-up; sub-frame display ticks (e.g., 120 Hz display on a 60 fps scene)
 * return `null` until the next source slot boundary.
 */
public class SuperImgFramePacer(public val framesPerSecond: Double) {
    private var origin: Double? = null
    private var previous: Int = -1

    init {
        require(framesPerSecond.isFinite() && framesPerSecond > 0.0) {
            "framesPerSecond must be finite and positive, got $framesPerSecond"
        }
    }

    /**
     * Pass the display deadline in seconds (e.g., `Choreographer` frameTimeNanos / 1e9).
     * Returns the next monotonic frame slot, or `null` if the deadline is within the
     * already-emitted slot or non-finite.
     */
    public fun nextSlot(targetTimestampSeconds: Double): Int? {
        if (!targetTimestampSeconds.isFinite()) return null
        val start = origin ?: targetTimestampSeconds.also { origin = it }
        val position = (targetTimestampSeconds - start) * framesPerSecond
        val floored = floor(position + 1e-6)
        if (!floored.isFinite() || floored < 0.0 || floored > Int.MAX_VALUE.toDouble()) return null
        val slot = floored.toInt()
        if (slot <= previous) return null
        previous = slot
        return slot
    }

    /** Resets origin and last emitted slot when restarting playback. */
    public fun reset() {
        origin = null
        previous = -1
    }
}

/**
 * Lock-protected handoff between a display callback thread (`Choreographer`) and a
 * dedicated off-main-thread render worker. Bounds in-flight render work and coalesces
 * queued ticks to the newest slot so display callbacks never block on sampling or drawing.
 *
 * Mirrors `SuperImgRenderGate` in `packages/superimg-swift/Sources/SuperImg/FramePacer.swift`.
 */
public class SuperImgRenderGate<Ticket : Any>(public val maxInFlight: Int = 2) {
    public sealed interface SubmitOutcome<out Ticket : Any> {
        public data class Start<out Ticket : Any>(val ticket: Ticket) : SubmitOutcome<Ticket>
        public data class Coalesced<out Ticket : Any>(val replaced: Ticket?) : SubmitOutcome<Ticket>
        public data object InFlight : SubmitOutcome<Nothing>
    }

    public sealed interface NextOutcome<out Ticket : Any> {
        public data class Next<out Ticket : Any>(val ticket: Ticket) : NextOutcome<Ticket>
        public data class DroppedInFlight<out Ticket : Any>(val ticket: Ticket) : NextOutcome<Ticket>
        public data object Idle : NextOutcome<Nothing>
    }

    private val lock = PlatformLock()
    private var inFlight = 0
    private var workerActive = false
    private var pending: Ticket? = null

    init {
        require(maxInFlight > 0) { "maxInFlight must be positive, got $maxInFlight" }
    }

    public val inFlightCount: Int
        get() = lock.withLock { inFlight }

    /** Non-blocking handoff called from the display callback thread. */
    public fun submit(ticket: Ticket): SubmitOutcome<Ticket> = lock.withLock {
        if (workerActive) {
            val replaced = pending
            pending = ticket
            return@withLock SubmitOutcome.Coalesced(replaced)
        }
        if (inFlight >= maxInFlight) {
            return@withLock SubmitOutcome.InFlight
        }
        workerActive = true
        SubmitOutcome.Start(ticket)
    }

    /** Pops a newer coalesced ticket if one arrived while the worker was waiting. */
    public fun takePending(): Ticket? = lock.withLock {
        val next = pending
        pending = null
        next
    }

    /** Records an active render submission whose completion calls [endWork]. */
    public fun beginWork() {
        lock.withLock { inFlight += 1 }
    }

    /** Signals completion of one render submission without blocking. */
    public fun endWork() {
        lock.withLock { inFlight = maxOf(0, inFlight - 1) }
    }

    /** Advances the render worker to the newest queued ticket, or marks it idle. */
    public fun finishWorkerTurn(): NextOutcome<Ticket> = lock.withLock {
        val next = pending ?: run {
            workerActive = false
            return@withLock NextOutcome.Idle
        }
        pending = null
        if (inFlight < maxInFlight) {
            NextOutcome.Next(next)
        } else {
            workerActive = false
            NextOutcome.DroppedInFlight(next)
        }
    }

    /** Clears any unstarted queued ticket during shutdown. */
    public fun drainPending(): Ticket? = lock.withLock {
        val next = pending
        pending = null
        next
    }
}
