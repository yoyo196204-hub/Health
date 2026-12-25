package app.health.core

import app.health.engine.*
import app.health.engine.Model.Companion.fmt
import app.health.engine.Model.Companion.jsStr
import app.health.engine.Model.Companion.plural
import app.health.engine.Model.Companion.r1
import java.time.LocalDate
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.sign
import kotlin.math.sqrt

/**
 * The watch's own page (view-watch.js): every daily figure the watch and the scale bring, by category, over a week, a
 * month, a year or everything, and one figure in full. A day without a reading is left out, never zero. A change is the
 * difference of means with its 95% interval (Welch), called real only when the interval clears zero, and sized in the
 * day-to-day spread before (Cohen's d). A direction is a Theil–Sen slope whose interval clears zero. The watch's own
 * scores and energy estimates are shown, never judged.
 */
@Suppress("UNCHECKED_CAST")
class WatchPage(private val c: Core) {
    private val M get() = c.M
    private class Metric(val k: String, val n: String, val u: String, val cat: String, val dp: Int, val good: Int, val ev: String?, val note: String, val get: (String) -> Double?)
    private fun sec(n: String) = c.S[n] as? J ?: emptyMap()
    private fun day(n: String): (String) -> Double? = { k -> sec(n)[k] as? Double }
    private fun part(n: String, f: String): (String) -> Double? = { k -> (sec(n)[k] as? J)?.get(f) as? Double }
    private fun wx(f: String) = part("wx", f)
    private val metrics = listOf(
        Metric("steps", "Steps", "", "move", 0, 1, "steps", "Deaths fall as daily steps rise, levelling off near 8,000–10,000 under 60 (Paluch 2022, 15 cohorts). Wrist counts run a little low at slow walking.", day("steps")),
        Metric("brisk", "Brisk walking", "min", "move", 0, 1, "steps", "Minutes at 100+ steps a minute: moderate intensity for most adults (Tudor-Locke 2018).", wx("bm")),
        Metric("dist", "Distance", "km", "move", 1, 1, null, "From steps and your stride: as good as the step count, no better.") { k -> wx("di")(k)?.div(1000) },
        Metric("floors", "Floors", "", "move", 0, 1, null, "From the barometer: a building floor is about 3 m climbed.", wx("fl")),
        Metric("active", "Active energy", "kcal", "move", 0, 0, null, "A wrist energy estimate is off by 27–93% (Shcherbina 2017): shown, never used for your targets.", wx("ak")),
        Metric("rhr", "Resting heart rate", "bpm", "heart", 0, -1, "rhrrisk", "Lower is fitter; a rise that lasts several days with HRV down is what matters, not one morning (Buchheit 2014).", day("rhr")),
        Metric("hrv", "Overnight HRV", "ms", "heart", 0, 1, "night", "Read only against your own usual, as a 7-day mean: single nights swing widely (Plews 2013).", wx("hv")),
        Metric("vo2", "VO2max estimate", "ml/kg/min", "heart", 1, 1, "fitness", "A watch estimate is within about ±10–15% of a lab test (Molina-Garcia 2022): its direction is worth more than its value.", wx("vo")),
        Metric("sleep", "Sleep", "h", "sleep", 1, 1, "sleepdur", "7 to 9 hours for adults (AASM–SRS consensus, Watson 2015). Watches count some quiet waking as sleep.", day("sleep")),
        Metric("deep", "Deep sleep", "min", "sleep", 0, 0, "stages", "Watch stages agree with a sleep lab for about half of each night (Chinoy 2021): described, never judged.", part("sleepx", "d")),
        Metric("rem", "REM sleep", "min", "sleep", 0, 0, "stages", "As for deep sleep: a description of the night, not a grade.", part("sleepx", "r")),
        Metric("awake", "Awake in the night", "min", "sleep", 0, 0, "stages", "Brief waking is normal; watches miss some of it.", part("sleepx", "w")),
        Metric("shr", "Heart rate asleep", "bpm", "sleep", 0, -1, "rhr", "Lower than awake resting heart rate; alcohol, a late meal and illness raise it.", part("sleepx", "hr")),
        Metric("o2n", "Blood oxygen in sleep", "%", "air", 1, 1, "spo2", "Not a diagnosis. Repeated nights under 92% are worth mentioning to a doctor.", wx("o2n")),
        Metric("o2", "Blood oxygen, day", "%", "air", 1, 1, "spo2", "Spot readings from the wrist; movement lowers them.", wx("o2")),
        Metric("br", "Breathing in sleep", "/min", "air", 1, 0, "night", "Steady from night to night; a rise of 2 or more against your usual often comes with illness.", wx("br")),
        Metric("skin", "Skin temperature in sleep", "°C", "air", 1, 0, "ill", "Only the change from your own usual means anything; 0.5 °C up is worth a look.") { k -> wx("sk")(k) ?: wx("skd")(k) },
        Metric("weight", "Weight", "kg", "body", 1, 0, "trend", "Water moves it 1–2 kg day to day: read the weekly mean, not a morning.", day("weights")),
        Metric("bf", "Body fat", "%", "body", 1, -1, "comp", "A bathroom scale’s body fat is off by several points; its slow direction is what to read.", wx("bf")),
        Metric("worn", "Watch worn", "h", "body", 1, 1, null, "A day counts when the watch was on 10 hours or more (Tudor-Locke 2018).") { k -> wx("wm")(k)?.div(60) },
        Metric("stress", "Stress", "", "scores", 0, 0, null, "The watch’s own score from heart rate and HRV; its method is unpublished. Shown, never used.", wx("ss")),
        Metric("pai", "PAI", "", "scores", 0, 1, null, "The watch’s 7-day activity score (from the HUNT cohort); shown, never used.", wx("pai")),
    )
    private class Cat(val id: String, val n: String, val icon: String, val c: String)
    private val cats = listOf(Cat("move", "Activity", "move", "move"), Cat("heart", "Heart", "heart", "heart"), Cat("sleep", "Sleep", "sleep", "sleep"), Cat("air", "Oxygen & breathing", "breathe", "pro"), Cat("body", "Body", "body", "body"), Cat("scores", "Watch scores", "spark", "soft"))
    private val ranges = listOf("week" to "Week", "month" to "Month", "year" to "Year", "all" to "All")
    private var range = "month"; private var cat = "move"

    // ---------- the numbers ----------
    private fun days(): List<String> = when (range) { "week" -> Days.range(7, c.today); "month" -> Days.range(30, c.today); "year" -> Days.range(364, c.today)
        else -> { val first = listOf("steps", "rhr", "sleep", "sleepx", "wx", "weights").mapNotNull { sec(it).keys.minOrNull() }.minOrNull(); if (first == null) Days.range(30, c.today) else Days.range(minOf(Days.gap(first, c.today).toInt() + 1, 3650), c.today) } }
    private fun prev(d: List<String>) = Days.range(d.size, Days.shift(d[0], -1))
    private fun vals(d: List<String>, m: Metric) = d.mapNotNull { m.get(it)?.takeIf(Double::isFinite) }
    private class Bin(val k: String, val v: Double?)
    /** Days for a week or a month, weeks for a year, months for everything. */
    private fun bins(d: List<String>, m: Metric, by: String): List<Bin> {
        if (by == "week" || by == "month") return d.map { Bin(it, m.get(it)) }
        val g = LinkedHashMap<String, ArrayList<Double>>()
        d.forEachIndexed { i, k -> val l = g.getOrPut(if (by == "year") d[i / 7 * 7] else k.take(7)) { ArrayList() }; m.get(k)?.let { l.add(it) } }
        return g.map { (k, v) -> Bin(k, Stats.mean(v)) }
    }
    private class Cmp(val d: Double, val lo: Double, val hi: Double, val es: Double?) { val clear = lo > 0 || hi < 0 }
    private fun compare(a: List<Double>, b: List<Double>, z0: Double? = null): Cmp? {
        if (a.size < 3 || b.size < 3) return null
        val sa = Stats.sd(a)!!; val sb = Stats.sd(b)!!; val va = sa * sa / a.size; val vb = sb * sb / b.size; val se = sqrt(va + vb)
        val z = z0 ?: Insights.t975((va + vb).pow(2) / ((va * va) / (a.size - 1) + (vb * vb) / (b.size - 1)))
        val d = Stats.mean(a)!! - Stats.mean(b)!!; return Cmp(d, d - z * se, d + z * se, if (sb > 0) d / sb else null)
    }
    private fun f(m: Metric, v: Double?): String = if (v == null) Facts.DASH else if (m.dp > 0) "%.${m.dp}f".format(Locale.US, Math.round(v * 10.0.pow(m.dp)) / 10.0.pow(m.dp)) else fmt(v)
    private fun sg(m: Metric, v: Double, extra: Int = 0): String { val d = m.dp + extra; return if (d > 0) Model.signed(v, d) else (if (v > 0) "+" else if (v < 0) "−" else "±") + fmt(abs(v)) }
    private fun size(es: Double) = abs(es).let { if (it < 0.2) "no real" else if (it < 0.6) "a small" else if (it < 1.2) "a moderate" else "a large" }
    private fun two(v: List<Double>) = Insights.varied(v, 2)
    private fun why(k: String, t: String) = linkedMapOf("t" to t, "href" to "#why-$k")
    private fun ago(ms: Double): String { val m = Math.round((c.nowMs - ms) / 6e4); return if (m < 1) "just now" else if (m < 60) "$m min ago" else if (m < 1440) "${Math.round(m / 60.0)} h ago" else "${Math.round(m / 1440.0)} d ago" }

    // ---------- the page ----------
    private fun row(m: Metric): J? {
        val d = days(); val v = vals(d, m); if (v.isEmpty()) return null
        val C = compare(v, vals(prev(d), m)); val real = C != null && C.clear && abs(C.es ?: 0.0) >= 0.2
        val chg = if (C == null) null else if (real) linkedMapOf("t" to "${if (C.d > 0) "▲" else "▼"} ${f(m, abs(C.d))}", "tone" to if (m.good != 0) (if (sign(C.d).toInt() == m.good) "good" else "bad") else "") else linkedMapOf("t" to "≈ as before", "tone" to "")
        return linkedMapOf<String, Any?>("k" to m.k, "l" to m.n, "sub" to "${plural(v.size, "day")} · ${f(m, v.min())}–${f(m, v.max())}", "v" to f(m, Stats.mean(v)), "u" to m.u.ifEmpty { "a day" }, "chg" to chg,
            "spark" to bins(d, m, if (range == "all") "year" else range).map { it.v })
    }
    private fun source(): String {
        val fresh = c.meta["fresh"] as? J; val d = days(); val w = M.wornWatch(); val sync = c.meta["sync"] as? Double; val worn = d.count { (wx("wm")(it) ?: 0.0) >= 600 }
        val src = if (fresh != null && w != null) "$w · read ${ago(fresh["read"] as? Double ?: 0.0)}" else if (sync != null && sync != 0.0) "last sync ${ago(sync)}" else "from your imports and the daily sync"
        return "$src${if (d.any { wx("wm")(it) != null }) " · worn 10 h+ on $worn of ${d.size} days" else ""}."
    }
    private val rangeList get() = ranges.map { listOf(it.first, it.second) }
    internal fun draw(key: String): Map<String, Any?> { val m = metrics.firstOrNull { it.k == key }; return if (m == null) list() else one(m) }
    private fun list(): Map<String, Any?> {
        val all = cats.map { x -> x to metrics.filter { it.cat == x.id }.mapNotNull(::row) }
        if (all.none { it.first.id == cat && it.second.isNotEmpty() }) cat = all.firstOrNull { it.second.isNotEmpty() }?.first?.id ?: "move"
        return linkedMapOf<String, Any?>("key" to "", "title" to "Watch", "sub" to "Every day the watch and scale recorded", "how" to why("night", "What it measures"), "range" to range, "ranges" to rangeList, "cat" to cat,
            "src" to source(), "srcHow" to why("wvread", "How it is read"), "cats" to all.map { (x, r) -> linkedMapOf("id" to x.id, "n" to x.n, "icon" to x.icon, "c" to x.c, "rows" to r) }, "sync" to true)
    }
    private fun one(m: Metric): Map<String, Any?> {
        val ct = cats.first { it.id == m.cat }; val d = days(); val v = vals(d, m)
        val base = linkedMapOf<String, Any?>("key" to m.k, "title" to m.n, "sub" to ct.n, "c" to ct.c, "how" to m.ev?.let { why(it, "Why") }, "range" to range, "ranges" to rangeList)
        if (v.isEmpty()) return base + ("none" to "No ${m.n.lowercase()} in this period. Try a longer one.")
        val B = bins(d, m, range); val n = B.size; val bars = m.k in BARS; val u = if (m.u.isEmpty()) "" else " ${m.u}"; val mean = Stats.mean(v)!!
        fun mid(k: String) = if (k.length == 7) "$k-15" else k
        fun lab(i: Int) = if (range == "all") mid(B[i].k).let { "${Facts.MONTHS[it.substring(5, 7).toInt() - 1]} ${it.substring(2, 4)}" } else Facts.dateLabel(B[i].k)
        fun at(i: Int) = if (range == "year") "week of ${Facts.dateLabel(B[i].k)}" else if (range == "all") "${Text.monthLong(mid(B[i].k))} ${B[i].k.take(4)}" else Text.wdShort(B[i].k)
        val pts = B.mapIndexedNotNull { i, b -> b.v?.takeIf(Double::isFinite)?.let { i to it } }
        val chart: J? = if (pts.size < 2) null else linkedMapOf<String, Any?>("n" to n, "x" to (if (n > 2) listOf(0, (n - 1) / 2, n - 1) else listOf(0, n - 1)).map(::lab), "dots" to (if (bars) emptyList<Any?>() else pts.map { listOf<Any?>(it.first, it.second, 0) }), "line" to (if (bars) emptyList<Any?>() else pts.map { listOf(it.first, it.second) }),
            "bars" to (if (bars) pts.map { listOf<Any?>(it.first, it.second, "") } else emptyList<Any?>()), "band" to null, "goal" to mean, "zero" to bars, "dp" to m.dp, "c" to ct.c, "now" to false,
            "read" to B.mapIndexed { i, b -> "${at(i)}: ${if (b.v == null) Facts.DASH else f(m, b.v) + u}" }, "last" to pts.last().first)
        val s = Stats.sd(v)
        val stats = listOf(listOf(f(m, Stats.median(v)), "median"), listOf("${f(m, v.min())}–${f(m, v.max())}", "lowest–highest"), listOf(if (s != null && two(v)) "±${f(m, s)}" else Facts.DASH, if (s != null && !two(v)) Words.TOO_FEW else "day to day"))
        val wk = weekdays(m, d, v)
        return base + linkedMapOf("mean" to f(m, mean), "u" to m.u, "meanOf" to "mean of ${plural(v.size, "day")}", "chart" to chart, "stats" to stats, "what" to what(m, d, v).map(Runs::of),
            "wk" to wk, "ev" to m.note, "evHow" to m.ev?.let { why(it, "The evidence") })
    }
    /** What the measure did: against the period before, and its direction through this one. */
    private fun what(m: Metric, d: List<String>, v: List<Double>): List<String> {
        val pv = vals(prev(d), m); val C = compare(v, pv); val u = if (m.u.isEmpty()) "" else " ${m.u}"; val per = mapOf("week" to "week", "month" to "30 days", "year" to "year")[range] ?: "stretch"
        val cmp = if (C == null) (if (pv.isNotEmpty()) "Too few readings in the period before to compare." else "Nothing in the period before to compare with.")
            else if (!two(v) || !two(pv)) "Against the $per before: ${Words.TOO_FEW}."
            else "<b>${sg(m, C.d)}$u</b> against the $per before (95% interval ${sg(m, C.lo)} to ${sg(m, C.hi)}). " + if (C.clear) "That is ${size(C.es ?: 0.0)} change for you${C.es?.let { ", ${jsStr(r1(abs(it)))} of your usual day-to-day spread" } ?: ""}." else "Within the noise: the interval includes no change."
        val pts = d.mapIndexedNotNull { i, k -> m.get(k)?.let { i / 7.0 to it } }
        val T = if (range == "week" || !two(v) || pts.size < 8) null else { val st = Math.ceil(pts.size / 400.0).toInt(); Stats.theilSenCI(if (pts.size > 400) pts.filterIndexed { i, _ -> i % st == 0 } else pts) }
        val tr = if (T == null) null else if (T.lo > 0 || T.hi < 0) "<b>${if (T.m > 0) "Rising" else "Falling"}</b> ${sg(m, abs(T.m), 1).drop(1)}$u a week through this $per (95% interval ${sg(m, T.lo, 1)} to ${sg(m, T.hi, 1)})."
            else "<b>No clear direction</b> through this $per: the weekly slope's 95% interval (${sg(m, T.lo, 1)} to ${sg(m, T.hi, 1)}) includes none."
        return listOfNotNull(cmp, tr)
    }
    /** By weekday, once every weekday has two readings; one stands apart only beyond chance, tested furthest first (Bonferroni over the seven). */
    private fun weekdays(m: Metric, d: List<String>, v: List<Double>): J? {
        if (range == "week") return null
        val by = List(7) { ArrayList<Double>() }; for (k in d) m.get(k)?.let { by[LocalDate.parse(k).dayOfWeek.value % 7].add(it) }
        if (by.any { it.size < 2 }) return null
        val order = listOf(1, 2, 3, 4, 5, 6, 0); val ms = order.map { Stats.mean(by[it])!! }; val all = Stats.mean(v)!!; val lab = listOf("Su", "Mo", "Tu", "We", "Th", "Fr", "Sa")
        val apart = ArrayList<Int>(); val rest = order.toMutableList()
        while (true) {
            val top = rest.mapNotNull { i -> compare(by[i], rest.filter { it != i }.flatMap { by[it] }, 2.69)?.let { i to it } }.maxByOrNull { (_, C) -> abs(C.d / ((C.hi - C.lo).let { if (it == 0.0) 1.0 else it })) } ?: break
            if (!top.second.clear || abs(top.second.es ?: 0.0) < 0.3 || rest.size < 3) break
            apart.add(top.first); rest.remove(top.first)
        }
        val names = listOf("Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays")
        val note = if (apart.isNotEmpty()) "${apart.joinToString(", ") { "<b>${names[it]}</b>" }} stand apart from your other days beyond chance." else "No weekday stands apart beyond chance."
        if (m.k in COUNTS) { val hi = ms.max().let { if (it == 0.0) 1.0 else it }
            return linkedMapOf<String, Any?>("dev" to false, "title" to "By weekday", "note" to Runs.of(note), "rows" to order.mapIndexed { j, i -> linkedMapOf("d" to lab[i], "v" to f(m, ms[j]), "h" to (ms[j] / hi).coerceIn(0.0, 1.0), "neg" to false) }) }
        val dv = ms.map { it - all }; val big = max(dv.maxOf { abs(it) }, Stats.sd(v) ?: 0.0).let { if (it == 0.0) 1.0 else it }
        return linkedMapOf<String, Any?>("dev" to true, "title" to "By weekday, against your mean of ${f(m, all)}${if (m.u.isEmpty()) "" else " ${m.u}"}", "note" to Runs.of("$note Bars are scaled to your day-to-day spread."),
            "rows" to order.mapIndexed { j, i -> linkedMapOf("d" to lab[i], "v" to sg(m, dv[j]), "h" to (abs(dv[j]) / big).coerceIn(0.0, 1.0), "neg" to (dv[j] < 0)) })
    }

    internal fun act(a: String, d: Map<String, String>): Boolean {
        when (a) {
            "wvrange" -> d["v"]?.takeIf { v -> ranges.any { it.first == v } && v != range }?.let { range = it; c.buzz("tick") }
            "wvcat" -> { val v = d["v"]; val x = cats.firstOrNull { it.id == v } ?: return true
                if (metrics.none { it.cat == v && vals(days(), it).isNotEmpty() }) { c.buzz("warn"); c.toast("No ${x.n.lowercase()} from the watch in this period") } else { cat = x.id; c.buzz("tick") } }
            else -> return false
        }
        return true
    }
    private companion object {
        val BARS = setOf("steps", "brisk", "dist", "floors", "active", "sleep", "deep", "rem", "awake", "worn", "pai")
        val COUNTS = setOf("steps", "brisk", "floors", "sleep", "worn", "dist")
    }
}
