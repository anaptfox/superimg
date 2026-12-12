package dev.superimg

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertSame

class BoundedReuseCacheTest {
    @Test
    fun staticPathIsRetainedAfterReuseAndAvoidsLaterBuilds() {
        val cache = BoundedReuseCache<String, Any>(capacity = 8)
        var parses = 0
        fun sample(path: String): Any = cache.getOrBuild(path) { parses++; Any() }

        sample("M0 0L1 1") // First use builds but only leaves a bounded probation entry.
        val retained = sample("M0 0L1 1") // Second use promotes it to the value cache.
        repeat(100) { assertSame(retained, sample("M0 0L1 1")) }

        assertEquals(2, parses)
        assertEquals(2L, cache.builds)
        assertEquals(100L, cache.hits)
        assertEquals(1, cache.retainedValueCount)
    }

    @Test
    fun changingPathsStayBoundedAndReverseSeekCanReuseRecentPaths() {
        val cache = BoundedReuseCache<Int, Int>(capacity = 32)
        var parses = 0
        fun sample(path: Int): Int = cache.getOrBuild(path) { parses++; path }

        repeat(2_000) { sample(it) }
        assertEquals(32, cache.size)
        assertEquals(0, cache.retainedValueCount)

        // Reverse seeking through the most recent path keys promotes each once.
        for (path in 1_999 downTo 1_968) sample(path)
        val beforeReplay = parses
        for (path in 1_968..1_999) sample(path)

        assertEquals(32, cache.retainedValueCount)
        assertEquals(beforeReplay, parses) // Reverse-seek paths hit their promoted values.
        assertEquals(32, cache.size)
    }
}
