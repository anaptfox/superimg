package dev.superimg

/** Pure elapsed-time mapping for Compose's frame-clock producer. */
public class PlaybackClock(
    private val durationSeconds: Double,
    private val loop: Boolean,
) {
    init {
        require(durationSeconds.isFinite() && durationSeconds >= 0.0)
    }

    public fun sampleSeconds(elapsedSeconds: Double): Double {
        require(elapsedSeconds.isFinite() && elapsedSeconds >= 0.0)
        return if (loop && durationSeconds > 0.0) {
            elapsedSeconds % durationSeconds
        } else if (loop) {
            0.0
        } else {
            elapsedSeconds.coerceAtMost(durationSeconds)
        }
    }

    public fun isComplete(elapsedSeconds: Double): Boolean =
        !loop && elapsedSeconds >= durationSeconds
}
