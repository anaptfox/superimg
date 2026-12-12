package dev.superimg

/**
 * Small LRU cache that only retains values after a key is used more than once.
 * One-off animation values are still built and returned, but do not occupy the
 * cache past the bounded probationary window.
 */
public class BoundedReuseCache<K : Any, V : Any>(public val capacity: Int) {
    private data class Entry<V>(val value: V?, val seen: Boolean)

    private val entries = LinkedHashMap<K, Entry<V>>()
    public var builds: Long = 0
        private set
    public var hits: Long = 0
        private set
    public var misses: Long = 0
        private set

    init {
        require(capacity > 0) { "capacity must be positive" }
    }

    public val size: Int get() = entries.size
    public val retainedValueCount: Int get() = entries.values.count { it.value != null }

    public fun getOrBuild(key: K, build: () -> V): V {
        val entry = entries.remove(key)
        when {
            entry?.value != null -> {
                hits++
                entries[key] = entry
                return entry.value
            }
            entry?.seen == true -> {
                misses++
                builds++
                val value = build()
                entries[key] = Entry(value, seen = true)
                trim()
                return value
            }
            else -> {
                misses++
                builds++
                val value = build()
                entries[key] = Entry(value = null, seen = true)
                trim()
                return value
            }
        }
    }

    public fun clear() {
        entries.clear()
    }

    private fun trim() {
        while (entries.size > capacity) {
            val eldest = entries.keys.firstOrNull() ?: return
            entries.remove(eldest)
        }
    }
}
