package app.health.engine

import app.health.engine.Model.Companion.jsStr
import app.health.engine.Stats.mean

/**
 * What you lifted and what it comes to: a port of train.js (names, what to lift next and why, the best estimates, and the
 * week's sets for each muscle) and of view-training.js's sums. Reads the state and writes nothing.
 */
@Suppress("UNCHECKED_CAST")
class Lifts(private val M: Model) {
    private val R get() = Ref.get
    private val T = Train(M)
    private fun sec(n: String) = M.sec(n)
    private val lifts get() = sec("lifts")
    private fun og(id: String) = if (id.startsWith("og:")) Text.openGym[id.substring(3)] else null
    fun name(id: String): String = R.exd[id]?.n ?: og(id)?.n ?: if (id.startsWith("x:")) id.substring(2) else id
    fun hits(id: String): Map<String, Double> = R.exd[id]?.hits ?: og(id)?.hits ?: emptyMap()
    fun hold(id: String) = if (R.exd[id] != null) Text.held(id) else og(id)?.hold == true
    private fun bw(id: String) = Text.bodyweight(id)

    /** A set as it was logged: the load (0 at bodyweight) and the reps. */
    data class SetOf(val kg: Double, val reps: Double)
    fun sets(k: String): Map<String, List<SetOf>> = ((lifts[k] as? J)?.get("ex") as? J).orEmpty().mapValues { (_, v) ->
        (v as? List<*>).orEmpty().mapNotNull { x -> (x as? List<*>)?.let { SetOf(it.getOrNull(0) as? Double ?: 0.0, it.getOrNull(1) as? Double ?: 0.0) } } }

    // ---------- history and progression ----------
    data class Past(val k: String, val sets: List<SetOf>)
    /** Past sessions with this exercise, newest first; only sets with reps count. */
    fun log(id: String, before: String, max: Int = 8): List<Past> {
        val out = ArrayList<Past>()
        for (k in lifts.keys.filter { it < before }.sorted().reversed()) { val s = sets(k)[id].orEmpty().filter { it.reps > 0 }; if (s.isNotEmpty()) out.add(Past(k, s)); if (out.size >= max) break }
        return out
    }
    private fun step(id: String): Double = when {
        bw(id) -> 2.5
        T.equipHas(id, "dumbbell") && !T.equipHas(id, "machine") -> sec("settings")["dbStep"] as Double
        T.equipHas(id, "barbell") || T.equipHas(id, "ez bar") -> if (id == "rdl" || id == "hip-thrust") 5.0 else 2.5
        else -> 2.5
    }
    private fun roundTo(x: Double, s: Double) = Math.round(x / s) * s
    data class Next(val kind: String, val kg: Double?, val reps: List<Double>, val why: String)
    /** Double progression on the reps you actually did: the load, the reps for each set, and the reason. */
    fun progression(L: Train.Lift, before: String): Next {
        val id = L.id; val lo = L.lo; val hi = L.hi; val h = log(id, before); val inc = step(id); val bw = bw(id); val u = if (hold(id)) "s" else ""
        val n = L.sets.toInt(); fun s(x: Double) = jsStr(x)
        fun say(kind: String, kg: Double?, reps: List<Double>, why: String) = Next(kind, kg, List(n) { reps[minOf(it, reps.size - 1)] }, why)
        if (h.isEmpty()) return say("first", if (bw) 0.0 else null, listOf(hi), if (bw) "First time. Aim for ${s(lo)}–${s(hi)}$u with clean form." else "First time. Pick a load you could lift about ${s(hi + 2)} times, and stop at ${s(hi)}.")
        val last = h[0].sets; val w = last.maxOf { it.kg }; val reps = last.map { it.reps }
        if (sec("profile")["shoulder"] == true && T.painRun(id, before).last == "niggle") return say("hold", w, reps.map { it.coerceIn(lo, hi) }, "A niggle last time: same load, and stop each rep short of the position that bothered it.")
        if (reps.size >= minOf(n, 2) && reps.all { it >= hi }) {
            if (bw && w == 0.0) return say("raise", 0.0, listOf(hi), "Every set reached ${s(hi)}$u. Hold a weight, slow the lowering, or move to a harder version.")
            return say("raise", roundTo(w + inc, inc), listOf(lo), "Every set reached ${s(hi)}$u last time, so the load goes up ${kg(inc)} kg and the reps start again at ${s(lo)}.")
        }
        if (reps.any { it < lo }) {
            val stalls = h.take(4).takeWhile { p -> p.sets.any { it.reps < lo } }.size
            if (stalls >= 3 && w > 0) return say("deload", roundTo(w * 0.9, inc), listOf(hi), "Third session under ${s(lo)}$u. Down 10% to build back instead of grinding.")
            return say("hold", w, reps.map { (it + 1).coerceIn(lo, hi) }, "Some sets fell under ${s(lo)}$u. Same load until every set gets there.")
        }
        return say("reps", w, reps.map { (it + 1).coerceIn(lo, hi) }, "In range. One more rep per set at ${if (bw && w == 0.0) "bodyweight" else kg(w) + " kg"}; the load goes up when every set reaches ${s(hi)}$u.")
    }

    // ---------- strength ----------
    data class Best(val k: String, val v: Double)
    /** Each lift's best single by Epley's estimate, session by session. */
    val history: Map<String, List<Best>> by lazy {
        val by = LinkedHashMap<String, ArrayList<Best>>()
        for (k in lifts.keys.sorted()) for ((id, s) in sets(k)) { val b = e1rm(s); if (b > 0) by.getOrPut(id) { ArrayList() }.add(Best(k, b)) }
        by
    }
    fun bestBefore(id: String, k: String) = history[id].orEmpty().filter { it.k < k }.maxOfOrNull { it.v } ?: 0.0
    data class Trend(val id: String, val pts: List<Best>, val ch: Double)
    /** The lifts done most in 12 weeks, each with its first two sessions against its last two. */
    fun trends(): List<Trend> { val from = Days.shift(M.today, -84)
        return history.map { (id, a) -> id to a.filter { it.k >= from } }.filter { it.second.size >= 3 }.sortedByDescending { it.second.size }.take(8).map { (id, a) -> Trend(id, a, change(a)) } }
    fun strength(): Pair<Double, Int>? { val from = Days.shift(M.today, -84)
        val r = history.values.map { a -> a.filter { it.k >= from } }.filter { it.size >= 3 }.map { change(it) / 100 + 1 }
        return if (r.isEmpty()) null else (mean(r)!! - 1) * 100 to r.size }
    private fun change(a: List<Best>) = (mean(a.takeLast(2).map { it.v })!! / mean(a.take(2).map { it.v })!! - 1) * 100

    // ---------- the week ----------
    /** Sets for each muscle over 7 days: 1 where the exercise is for it, ½ where it is trained on the way. */
    val volume: Map<String, Double> by lazy {
        val v = Text.muscles.keys.associateWithTo(LinkedHashMap()) { 0.0 }
        for (k in Days.range(7, M.today)) for ((id, s) in sets(k)) { val n = s.count { it.reps > 0 }; if (n > 0) for ((m, f) in hits(id)) v[m]?.let { v[m] = it + f * n } }
        v
    }
    /** A group is as trained as its best-covered muscle, not the sum of every head. */
    val groups: Map<String, Double> by lazy { Text.groups.associateWith { g -> Text.muscles.filter { it.value[2] == g }.keys.maxOf { volume[it]!! } } }

    // ---------- a session ----------
    data class Sum(val sets: Int, val load: Double, val prs: Int, val mins: Double?, val h: Model.Session?)
    fun sum(k: String): Sum {
        var n = 0; var load = 0.0; var prs = 0
        for ((id, ss) in sets(k)) { for (s in ss) if (s.reps > 0) { n++; load += s.kg * s.reps }; val b = bestBefore(id, k); if (b > 0 && e1rm(ss) > b * 1.001) prs++ }
        val L = lifts[k] as J; val h = M.liftHr(k); val a = L["t0"] as? Double ?: 0.0; val b = L["t1"] as? Double ?: 0.0
        return Sum(n, load, prs, if (a != 0.0 && b != 0.0) (b - a) / 6e4 else h?.let { it.dur / 60 }, h)
    }
    fun dayName(k: String): String {
        val L = lifts[k] as J; val h = if (L["src"] == "og") M.liftHr(k) else null
        return if (h?.og == true && h.kind.isNotEmpty() && h.kind != "openGym workout") h.kind else R.progDays[L["prog"] as? String]?.get(L["day"] as? String)?.n ?: "Session"
    }
    companion object {
        fun kg(x: Double) = jsStr(Math.round(x * 100) / 100.0)
        /** Epley's estimate of the best single; sets over 15 reps and holds are left out. */
        fun e1rm(s: List<SetOf>) = s.filter { it.kg > 0 && it.reps > 0 && it.reps <= 15 }.maxOfOrNull { it.kg * (1 + it.reps / 30) } ?: 0.0
    }
}
