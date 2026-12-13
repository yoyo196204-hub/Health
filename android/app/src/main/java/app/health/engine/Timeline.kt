package app.health.engine

import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime
import kotlin.math.abs

/**
 * The day as one story, as timeline.js works it out: when you woke, ate, moved and trained, how heart rate and steps ran
 * through it, and where you slept, all on one axis of real time (ms since 1970). A day the clocks go forward is 23 hours
 * long and one they go back is 25: a watch bin in the hour the clock skipped has no moment and is left out, and the hour
 * that happens twice holds one bin, at its first occurrence. Nothing is invented: a layer with no data is not returned,
 * and a food logged without a time sits at your usual time for that meal, marked approximate.
 */
@Suppress("UNCHECKED_CAST")
class Timeline(val M: Model, private val zone: ZoneId = ZoneId.systemDefault()) {
    companion object {
        val MEAL_AT = mapOf("breakfast" to 480.0, "lunch" to 780.0, "snack" to 990.0, "dinner" to 1200.0)
        val MEALS = listOf("breakfast", "lunch", "snack", "dinner")
        const val HR_BUCKETS = 360
        const val GAP = 12 * 60000.0
        const val CLUSTER = 30 * 60000.0
        const val PROTEIN_MEAL = 10.0
        const val PAD = 30 * 60000.0
        private const val H = 36e5
        /** What each kind of event is, for ordering events at the same moment: the night first, food before training. */
        val ORDER = mapOf("night" to 0, "wake" to 1, "check" to 2, "meal" to 3, "lift" to 4, "workout" to 5, "cardio" to 6, "lab" to 7, "bed" to 8)
        private fun rnd(x: Double) = Math.round(x).toDouble()

        data class Line(val t: List<Double>, val v: List<Double>)

        /**
         * A dense line kept to at most 2 × n points: the span is cut into n buckets and each keeps its lowest and highest
         * point in the order they happened (M4). No peak or trough is lost.
         */
        fun down(t: List<Double>, v: List<Double>, n: Int = HR_BUCKETS): Line {
            val N = t.size
            if (N <= 2 * n) return Line(t.toList(), v.toList())
            val a = t[0]
            val span = (t[N - 1] - a).let { if (it == 0.0) 1.0 else it }
            val ot = ArrayList<Double>(); val ov = ArrayList<Double>()
            var i = 0
            var b = 0
            while (b < n && i < N) {
                val end = if (b == n - 1) Double.POSITIVE_INFINITY else a + span * (b + 1) / n
                var lo = -1; var hi = -1
                while (i < N && t[i] < end) {
                    if (lo < 0 || v[i] < v[lo]) lo = i
                    if (hi < 0 || v[i] > v[hi]) hi = i
                    i++
                }
                b++
                if (lo < 0) continue
                val p = minOf(lo, hi); val q = maxOf(lo, hi)
                ot.add(t[p]); ov.add(v[p])
                if (q != p) { ot.add(t[q]); ov.add(v[q]) }
            }
            return Line(ot, ov)
        }

        fun sure(n: Int) = if (n >= 21) "good" else if (n >= 14) "some" else "low"
        fun dur(ms: Double): String { val m = Math.round(ms / 60000); return "${Math.floorDiv(m, 60)} h${if (m % 60 != 0L) " " + (m % 60).toString().padStart(2, '0') else ""}" }

        /** The index of the last point at or before x in a sorted list (−1 before the first). */
        fun find(arr: List<Double>, x: Double): Int {
            var lo = 0; var hi = arr.size - 1; var r = -1
            while (lo <= hi) { val mid = (lo + hi) ushr 1; if (arr[mid] <= x) { r = mid; lo = mid + 1 } else hi = mid - 1 }
            return r
        }
    }

    data class Bounds(val t0: Double, val t1: Double, val hours: Int)

    /** One event on the axis. Only the fields of its kind are set. */
    data class Ev(
        val kind: String, val t: Double, val end: Double? = null,
        val h: Double? = null, val seg: List<Any?>? = null,
        val rmssd: Double? = null, val hr: Double? = null,
        val m: String? = null, val kcal: Double? = null, val p: Double? = null, val n: Int? = null, val names: List<String>? = null, val approx: Boolean? = null,
        val day: String? = null, val sets: Int? = null,
        val k: String? = null, val ck: String? = null, val avg: Double? = null, val max: Double? = null, val lk: String? = null,
    )
    /** What the day held without a time: a lift with no start, a tag, a weigh-in. */
    data class Untimed(val kind: String, val day: String? = null, val tag: String? = null, val v: Double? = null)
    data class Pt(val t: Double, val v: Double)
    data class Insight(val kind: String, val t: Double, val end: Double, val text: String, val usual: String?)
    data class Day(
        val k: String, val t0: Double, val t1: Double, val hours: Int, val a: Double, val b: Double, val wake: Double?, val bed: Double?,
        val ev: List<Ev>, val untimed: List<Untimed>, val hr: Line?, val raw: Line, val steps: List<Pt>?, val insight: Insight?,
    )
    data class Read(val t: Double, val hr: Pt?, val steps: Pt?, val on: List<Ev>, val kcal: Double, val p: Double, val meals: Int)
    data class Snap(val t: Double, val e: Ev)
    data class Gap(val len: Double, val t: Double)
    data class Still(val t: Double, val last: Double, val n: Int)

    private val now get() = M.nowMs.toDouble()
    private fun sec(n: String) = M.sec(n)
    private fun J.d(k: String): Double? = this[k] as? Double
    private fun truthy(v: Any?) = when (v) { null -> false; is Boolean -> v; is Double -> v != 0.0 && !v.isNaN(); is String -> v.isNotEmpty(); else -> true }
    private fun shift(k: String, n: Int) = Days.shift(k, n)

    /** The moment a time on the clock of day k happens: min minutes after its midnight. null for a time the clock skipped. */
    fun at(k: String, min: Double): Double? {
        val ldt = LocalDate.parse(k).atStartOfDay().plusMinutes(Math.round(min))
        if (zone.rules.getValidOffsets(ldt).isEmpty()) return null
        return ZonedDateTime.ofLocal(ldt, zone, null).toInstant().toEpochMilli().toDouble()
    }
    /** Day k from its first moment to the next day's: 23, 24 or 25 hours. */
    fun bounds(k: String): Bounds {
        val d = LocalDate.parse(k)
        val t0 = d.atStartOfDay(zone).toInstant().toEpochMilli().toDouble()
        val t1 = d.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli().toDouble()
        return Bounds(t0, t1, Math.round((t1 - t0) / H).toInt())
    }
    private fun clock(t: Double): String {
        val z = java.time.Instant.ofEpochMilli(t.toLong()).atZone(zone)
        return Insights.hm((z.hour * 60 + z.minute).toDouble())
    }
    private fun foods(k: String): List<J> = (sec("food")[k] as? List<J>) ?: emptyList()

    /** Your usual minute of the day for a meal: the median over the last four weeks of the meals you timed. */
    fun mealAt(m: String, k: String): Double {
        val mins = ArrayList<Double>()
        for (i in 1..28) {
            val d = shift(k, -i); val B = bounds(d)
            for (f in foods(d)) { val t = f.d("t") ?: continue; if (f["m"] == m && t >= B.t0 && t < B.t1 + 6 * H) mins.add(rnd((t - B.t0) / 60000)) }
        }
        if (mins.size < 3) return MEAL_AT[m] ?: 780.0
        mins.sort()
        return mins[mins.size shr 1]
    }

    /** The meals of day k: timed foods within half an hour of the first as one meal, then untimed foods at your usual time. */
    fun meals(k: String, timedOnly: Boolean = false): List<Ev> {
        val all = foods(k); val out = ArrayList<Ev>()
        fun add(fs: List<J>, t: Double, approx: Boolean) {
            var kcal = 0.0; var p = 0.0
            for (f in fs) kcal += f.d("k")!! * f.d("q")!!
            for (f in fs) p += f.d("p")!! * f.d("q")!!
            out.add(Ev("meal", t, m = fs[0]["m"] as String, kcal = rnd(kcal), p = rnd(p), n = fs.size, names = fs.take(3).map { it["n"] as String }, approx = approx))
        }
        val timed = all.filter { it.d("t") != null }.sortedBy { it.d("t")!! }
        var i = 0
        while (i < timed.size) {
            val t = timed[i].d("t")!!; val g = ArrayList<J>()
            while (i < timed.size && timed[i].d("t")!! - t <= CLUSTER) g.add(timed[i++])
            add(g, t, false)
        }
        if (!timedOnly) for (m in MEALS) {
            val fs = all.filter { it.d("t") == null && it["m"] == m }
            if (fs.isNotEmpty()) at(k, mealAt(m, k))?.let { add(fs, it, true) }
        }
        return out
    }

    /** Points of the watch's 5-minute heart rate for day d, between a and b. */
    private fun hrd(d: String, a: Double, b: Double, t: MutableList<Double>, v: MutableList<Double>) {
        val h = sec("hrd")[d] as? List<Any?> ?: return
        val B = bounds(d); val even = B.hours == 24
        if (B.t1 < a || B.t0 > b) return
        for (i in 0 until 288) {
            val hv = (h.getOrNull(i) as? Number)?.toDouble() ?: continue
            if (hv == 0.0) continue
            val x = if (even) B.t0 + rnd(i * 5 + 2.5) * 60000 else at(d, i * 5 + 2.5)
            if (x != null && x >= a && x <= b) { t.add(x); v.add(hv) }
        }
    }

    /** The day for the screen, kept until the data changes (view-timeline.js tlData). */
    fun data(k: String): Day? = M.cached("TLD$k") { day(k) }

    /** Everything about day k for the timeline; null when the day holds nothing with a time. lite: events and steps only. */
    fun day(k: String, lite: Boolean = false): Day? {
        val B = bounds(k); val next = shift(k, 1); val prev = shift(k, -1)
        val ev = ArrayList<Ev>(); val untimed = ArrayList<Untimed>()
        var wake: Double? = null; var bed: Double? = null
        val sx = sec("sleepx")[k] as? J
        val on0 = sx?.d("on")
        if (sx != null && on0 != null) {
            val off0 = sx.d("off"); val bedLen = sx.d("bed")
            val len = if (off0 != null && off0 > on0) off0 - on0
                else if (bedLen != null && bedLen != 0.0) bedLen
                else sx.d("d")!! + sx.d("l")!! + sx.d("r")!! + sx.d("w")!!
            val on = at(k, on0); val off = at(k, on0 + len)
            if (on != null && off != null && off > on) {
                wake = off
                ev.add(Ev("night", on, end = off, h = Model.r1((off - on) / H), seg = sx["seg"] as? List<Any?>))
                ev.add(Ev("wake", off))
            }
        }
        (sec("sleepx")[next] as? J)?.d("on")?.let { on -> at(next, on)?.let { t -> if (t > (wake ?: B.t0)) { bed = t; ev.add(Ev("bed", t)) } } }
        (sec("hrv")[k] as? J)?.let { h -> val t = h["t"]; if (truthy(t)) ev.add(Ev("check", t as Double, rmssd = rnd(h.d("rmssd")!!), hr = rnd(h.d("hr")!!))) }
        ev.addAll(meals(k, lite))
        val L = sec("lifts")[k] as? J
        if (L != null && truthy(L["t0"])) {
            val t0 = L.d("t0")!!; val t1 = L.d("t1")
            ev.add(Ev("lift", t0, end = if (t1 != null && t1 > t0) t1 else t0 + 60 * 60000, day = L["day"] as String?,
                sets = (L["ex"] as J).values.sumOf { (it as List<*>).size }, approx = !truthy(t1)))
        } else if (L != null) untimed.add(Untimed("lift", day = L["day"] as String?))
        for (x in (sec("ex")[k] as? List<J>) ?: emptyList()) ev.add(Ev("workout", x.d("s")!!, end = x.d("e"), k = x["k"] as String?, kcal = x.d("kcal")))
        for (c in (sec("cardio")[k] as? List<J>) ?: emptyList()) if (truthy(c["t"])) {
            val t = c.d("t")!!
            ev.add(Ev("cardio", t, end = t + c.d("dur")!! * 1000, ck = (c["kind"] as String?) ?: "other", avg = c.d("avg"), max = c.d("max")))
        }
        for (x in (sec("lab")[k] as? List<J>) ?: emptyList()) if (truthy(x["dur"])) ev.add(Ev("lab", x.d("t")!!, end = x.d("t")!! + x.d("dur")!! * 1000, lk = x["kind"] as String?))
        for (g in (sec("tags")[k] as? List<String>) ?: emptyList()) if (g != "none") untimed.add(Untimed("tag", tag = g))
        sec("weights").d(k)?.let { untimed.add(Untimed("weight", v = it)) }
        ev.sortWith(compareBy<Ev> { it.t }.thenBy { ORDER[it.kind] })

        // The axis: waking to going to sleep, widened to what happened outside them, half an hour either side.
        val inDay = ev.filter { it.kind != "night" }
        var a = wake ?: inDay.firstOrNull()?.t
        var b = bed ?: if (inDay.isNotEmpty()) inDay.maxOf { it.end ?: it.t } else null
        val hasCurve = truthy(sec("hrd")[k]) || truthy(sec("sth")[k])
        if (a == null && !hasCurve) return null
        if (a == null) a = B.t0 + 6 * H
        if (b == null || b - a < 6 * H) b = maxOf(b ?: 0.0, if (hasCurve) B.t1 - H else a + 6 * H)
        for (e in inDay) { a = minOf(a!!, e.t); b = maxOf(b!!, e.end ?: e.t) }
        a = maxOf(a!! - PAD, B.t0 - 6 * H); b = minOf(b!! + PAD, B.t1 + 9 * H)

        // Heart rate: the watch's 5-minute curve, replaced inside a strap or Lab session by its own dense trace.
        var t: MutableList<Double> = ArrayList(); var v: MutableList<Double> = ArrayList()
        val dense = ArrayList<Pair<List<Double>, List<Double>>>()
        if (!lite) {
            hrd(prev, a, b, t, v); hrd(k, a, b, t, v); hrd(next, a, b, t, v)
            for (c in (sec("cardio")[k] as? List<J>) ?: emptyList()) {
                val tr = c["tr"] as? List<Double>
                if (!truthy(c["t"]) || tr == null) continue
                val c0 = c.d("t")!!; val dt = ArrayList<Double>(); val dv = ArrayList<Double>()
                for (i in tr.indices) if (tr[i] > 0) { dt.add(c0 + i * 5000); dv.add(tr[i]) }
                dense.add(dt to dv)
            }
            for (x in (sec("lab")[k] as? List<J>) ?: emptyList()) {
                val ser = x["ser"] as? List<List<Any?>> ?: continue
                val x0 = x.d("t")!!; val dt = ArrayList<Double>(); val dv = ArrayList<Double>()
                for (q in ser) { val hv = q[1] as Double; if (hv > 0) { dt.add(x0 + (q[0] as Double) * 1000); dv.add(hv) } }
                dense.add(dt to dv)
            }
        }
        for ((dt, dv) in dense) {
            if (dt.isEmpty()) continue
            val s = dt[0]; val e = dt[dt.size - 1]; val nt = ArrayList<Double>(); val nv = ArrayList<Double>()
            var i = 0; var j = 0
            while (i < t.size || j < dt.size) {
                if (i < t.size && t[i] >= s && t[i] <= e) { i++; continue }
                if (j >= dt.size || (i < t.size && t[i] < dt[j])) { nt.add(t[i]); nv.add(v[i]); i++ } else { nt.add(dt[j]); nv.add(dv[j]); j++ }
            }
            t = nt; v = nv
        }
        val raw = Line(t, v)
        val hr = if (t.size >= 2) down(t, v) else null

        // Steps in each hour by the clock, today's and, past midnight, tomorrow's.
        val steps = ArrayList<Pt>()
        for (d in listOf(k, next)) {
            val h = (sec("sth")[d] as? List<Any?>)?.map { (it as? Number)?.toDouble() ?: 0.0 } ?: continue
            val Bd = bounds(d); val even = Bd.hours == 24
            for (i in 0 until 24) {
                val x = if (even) Bd.t0 + i * H else at(d, i * 60.0)
                if (h[i] != 0.0 && x != null && x + H > a && x < b) steps.add(Pt(x, h[i]))
            }
        }
        val D = Day(k, B.t0, B.t1, B.hours, a, b, wake, bed, ev, untimed, hr, raw, steps.ifEmpty { null }, null)
        return if (lite) D else D.copy(insight = insight(D))
    }

    // ---------- reading the day at a moment ----------
    /** Heart rate at x: the reading nearest it, if one is within 10 minutes. */
    fun hrAt(D: Day, x: Double): Pt? {
        val T = D.raw.t
        if (T.isEmpty()) return null
        val i = find(T, x)
        val j = listOf(i, i + 1).filter { it >= 0 && it < T.size }.minByOrNull { abs(T[it] - x) }!!
        return if (abs(T[j] - x) <= 10 * 60000) Pt(T[j], D.raw.v[j]) else null
    }
    /** Everything the readout shows at x: heart rate, the steps of that hour, what was going on, the food eaten so far. */
    fun read(D: Day, x: Double): Read {
        val st = D.steps?.firstOrNull { x >= it.t && x < it.t + H }
        val on = D.ev.filter { it.end != null && x >= it.t && x <= it.end }
        val eaten = D.ev.filter { it.kind == "meal" && it.t <= x }
        var kcal = 0.0; var p = 0.0
        for (e in eaten) kcal += e.kcal!!
        for (e in eaten) p += e.p!!
        return Read(x, hrAt(D, x), st, on, kcal, p, eaten.size)
    }
    /** The event a cursor at x is drawn to: the nearest start or end within tol. */
    fun snap(D: Day, x: Double, tol: Double): Snap? {
        var best: Snap? = null; var bd = tol
        for (e in D.ev) for (t in if (e.end != null && e.kind != "night") listOf(e.t, e.end) else listOf(if (e.kind == "night") e.end!! else e.t)) {
            val d = abs(t - x)
            if (d <= bd && t >= D.a && t <= D.b) { bd = d; best = Snap(t, e) }
        }
        return best
    }

    // ---------- the one sentence ----------
    /** The longest waking stretch without a protein meal, from timed meals only. */
    fun proteinGap(D: Day): Gap? {
        val end = minOf(D.bed ?: (D.b - PAD), now)
        val pm = D.ev.filter { it.kind == "meal" && it.approx == false && it.p!! >= PROTEIN_MEAL && it.t <= end }.map { it.t }
        val timedMeals = D.ev.count { it.kind == "meal" && it.approx == false }
        if (timedMeals < 2 || pm.isEmpty()) return null
        val marks = (if (D.wake != null) listOf(D.wake) else emptyList()) + pm + (if (D.bed != null && D.bed <= now) listOf(D.bed) else emptyList())
        var g: Gap? = null
        for (i in 1 until marks.size) { val len = marks[i] - marks[i - 1]; if (g == null || len > g.len) g = Gap(len, marks[i - 1]) }
        return g
    }
    /** The longest run of waking hours under 250 steps. */
    fun still(D: Day): Still? {
        if (D.steps == null || D.wake == null) return null
        val end = minOf(D.bed ?: D.b, now)
        var g: Still? = null; var run: Still? = null
        for (s in D.steps) {
            if (s.t < D.wake || s.t + H > end) { run = null; continue }
            if (s.v < 250) {
                run = if (run != null && s.t - run.last <= H) Still(run.t, s.t, run.n + 1) else Still(s.t, s.t, 1)
                if (g == null || run.n > g.n) g = run
            } else run = null
        }
        return g
    }
    /** Said only when the day itself shows something worth a look, and against your usual only with a week of days. */
    fun insight(D: Day): Insight? {
        fun usual(f: (Day) -> Double?): Triple<Double, Int, String>? {
            val xs = ArrayList<Double>()
            for (i in 1..28) { val O = data(shift(D.k, -i)); val x = O?.let(f); if (x != null) xs.add(x) }
            if (xs.size < 7) return null
            xs.sort()
            return Triple(xs[xs.size shr 1], xs.size, sure(xs.size))
        }
        val sw = Facts.SURE_WORD
        val g = proteinGap(D)
        if (g != null && g.len >= 4 * H) {
            val U = usual { proteinGap(it)?.len }
            return Insight("protein", g.t, g.t + g.len, "Longest stretch without protein: ${dur(g.len)}, from ${clock(g.t)}.",
                U?.let { "Usually ${dur(it.first)} · ${Model.plural(it.second, "day")} · ${sw[it.third]}" })
        }
        val s = still(D)
        if (s != null && s.n >= 3) {
            val U = usual { still(it)?.n?.toDouble() }
            return Insight("still", s.t, s.last + H, "${s.n} hours under 250 steps, from ${clock(s.t)}.",
                U?.let { "Usually ${Model.plural(it.first.toInt(), "hour")} · ${Model.plural(it.second, "day")} · ${sw[it.third]}" })
        }
        return null
    }
}
