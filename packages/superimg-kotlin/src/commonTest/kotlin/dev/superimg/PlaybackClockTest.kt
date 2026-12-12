package dev.superimg

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class PlaybackClockTest {
    @Test
    fun nonLoopingPlaybackRequestsTerminalFrameThenStopsOnIdleTicks() {
        val clock = PlaybackClock(durationSeconds = 1.0, loop = false)
        val elapsedTicks = listOf(0.0, 0.5, 1.0, 2.0, 10.0)
        val samples = ArrayList<Double>()
        for (elapsed in elapsedTicks) {
            samples += clock.sampleSeconds(elapsed)
            if (clock.isComplete(elapsed)) break
        }

        assertEquals(listOf(0.0, 0.5, 1.0), samples)
        assertTrue(clock.isComplete(10.0))
    }

    @Test
    fun loopingPlaybackWrapsWithoutCompleting() {
        val clock = PlaybackClock(durationSeconds = 2.0, loop = true)
        assertEquals(0.0, clock.sampleSeconds(4.0))
        assertEquals(0.5, clock.sampleSeconds(4.5))
        assertFalse(clock.isComplete(10.0))
    }
}
