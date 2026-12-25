package app.health.core

import app.health.engine.J

/**
 * Two copies of your data that both changed since they were last the same, made one. What only one side changed is taken
 * from it; where both changed the same thing, days, meals and settings are each looked at on their own, foods added on
 * either side are all kept, and only a single value both sides set goes to the newer writer. Nothing is dropped quietly.
 */
@Suppress("UNCHECKED_CAST")
object Merge {
    /** A copy that later changes to the first do not reach. */
    fun copy(v: Any?): Any? = when (v) { is Map<*, *> -> LinkedHashMap<Any?, Any?>().apply { for ((k, x) in v) put(k, copy(x)) }; is List<*> -> ArrayList(v.map(::copy)); else -> v }
    private val STAMPS = setOf("seq", "edit")
    /** [base] is the last copy both had; [mine] this side's; [theirs] the side that is writing now. */
    fun three(base: Any?, mine: Any?, theirs: Any?, key: String = ""): Any? {
        if (mine == theirs || base == mine) return theirs
        if (base == theirs) return mine
        if (key in STAMPS) return maxOf(mine as? Double ?: 0.0, theirs as? Double ?: 0.0)
        if (mine is Map<*, *> && theirs is Map<*, *>) {
            val b = base as? J ?: emptyMap(); val m = mine as J; val t = theirs as J; val out = LinkedHashMap<String, Any?>()
            for (k in LinkedHashSet(t.keys).apply { addAll(m.keys) }) when {
                k in t && k in m -> out[k] = three(b[k], m[k], t[k], k)
                // Only one side has it: added there, or removed on the other. Removed counts only if nothing changed it since.
                k in t -> if (k !in b || b[k] != t[k]) out[k] = t[k]
                else -> if (k !in b || b[k] != m[k]) out[k] = m[k]
            }
            return out
        }
        if (mine is List<*> && theirs is List<*> && (mine + theirs).all { it is Map<*, *> }) {
            val b = base as? List<*> ?: emptyList<Any?>()
            // Theirs, with what was added here and is in neither; what was removed here stays removed.
            val gone = b.filter { it !in mine }
            return theirs.filter { it !in gone } + mine.filter { it !in b && it !in theirs }
        }
        return theirs
    }
}
