@file:Suppress("UNCHECKED_CAST")

package app.health.engine

import java.math.BigDecimal
import java.math.RoundingMode
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sign
import kotlin.math.sqrt

/**
 * Experiments (experiments.js): change one thing for a set number of days, then see whether one outcome moved against
 * your own baseline, the same measure over the four weeks before the start. Every rule is the web engine's; see that
 * file for the reasoning. ParityTest compares the two.
 */
class Experiments(val I: Insights) {
    companion object {
        const val BASE = 28
        const val MIN = 7
        const val WT = 5
        val DAYS = listOf(14, 21, 28)
        const val KEPT = 0.6
        val VERDICT = mapOf("few" to "Too little data", "none" to "No clear change", "lean" to "Leaning", "likely" to "Likely change")

        /** Number.toFixed: half away from zero on the decimal digits of the double. */
        fun fixed(v: Double, d: Int): String = BigDecimal(v).setScale(d, RoundingMode.HALF_UP).toPlainString()
    }

    private val M get() = I.M
    private val S get() = M.S
    private fun sec(n: String) = M.sec(n)
    private fun J.m(k: String): J = (this[k] as? J) ?: emptyMap()
    private fun J.d(k: String): Double? = this[k] as? Double
    private fun shift(k: String, n: Int) = Days.shift(k, n)
    private fun gap(a: String, b: String) = Days.gap(a, b)
    private val today get() = M.today

    // ---------- the changes you can test ----------
    class Change(val id: String, val t: String, val o: String, val ev: String, val how: (Double?) -> String, val x: (() -> Double?)? = null, val kept: (String, Double?) -> Boolean?)
    val changes: Map<String, Change> by lazy {
        listOf(
            Change("pbreak", "Protein at breakfast", "weight", "spread", { "${Model.jsStr(M.targets().live.perMeal)} g or more at breakfast" }) { k, _ ->
                if ((sec("skip")[k] as? List<Any?>)?.contains("breakfast") == true) false
                else if (!M.mealLogged(k, "breakfast")) (if (M.isComplete(k)) false else null)
                else M.totals(k, "breakfast").p >= M.targets().live.perMeal
            },
            Change("caf", "Last caffeine by 2 pm", "sleep", "hrvdrivers", { "Answer the day tags on Today" }) { k, _ ->
                (sec("tags")[k] as? List<Any?>)?.let { !it.contains("caf") } },
            Change("steps", "A daily step target", "weight", "steps", { x -> "${Model.fmt(x!!)} steps a day" }, { M.targets().live.stepPlan.t }) { k, x ->
                val v = M.stepsOn(k); if (v == null) null else v >= x!! },
            Change("bed", "Bed 30 minutes earlier", "hrv", "regular", { x -> if (x == null) "Asleep half an hour earlier" else "Asleep by ${Insights.hm(x)}" }, {
                val on = Days.range(BASE, today).mapNotNull { sec("sleepx").m(it).d("on") }
                if (on.size >= MIN) Math.round(Stats.median(on)!! - 30).toDouble() else null
            }) { k, x -> val on = sec("sleepx").m(shift(k, 1)).d("on"); if (on == null || x == null) null else on <= x + 10 },
            Change("dinner", "Dinner by 8 pm", "rhr", "rhr", { "Last food logged by 20:00" }) { k, _ -> I.lastMealHour(k)?.let { it <= 20 } },
        ).associateBy { it.id }
    }

    // ---------- the outcomes ----------
    class Outcome(val id: String, val t: String, val s: String, val u: String, val dp: Int, val better: Int, val lag: Int, val f: (String) -> Double?,
                  val alt: ((String) -> Double?)? = null, val slope: Boolean = false, val whole: Boolean = false)
    val outcomes: Map<String, Outcome> by lazy {
        listOf(
            Outcome("rhr", "Resting heart rate", "resting HR", "bpm", 1, -1, 1, { M.restingHR(it)?.v }),
            Outcome("hrv", "Morning HRV", "HRV", "ms", 0, 1, 1, { k -> val x = sec("hrv")[k] as? J; if (M.saneHrv(x)) x!!.d("rmssd") else null },
                alt = { k -> if (M.nightWorn(k) == false) null else sec("wx").m(k).d("hv") }),
            Outcome("sleep", "Sleep", "sleep", "h", 1, 1, 1, M::sleepOn),
            Outcome("weight", "Weight trend", "weight trend", "kg a week", 2, -1, 0, { sec("weights").d(it) }, slope = true),
            Outcome("steps", "Steps", "steps", "steps", 0, 1, 0, M::stepsOn, whole = true),
        ).associateBy { it.id }
    }

    // ---------- the list ----------
    data class Exp(val start: String, val c: String, val o: String, val n: Int, val x: Double?, val end: String?)
    fun list(): List<Exp> = (sec("exps")).keys.sortedDescending().map { k ->
        val e = sec("exps")[k] as J
        Exp(k, e["c"] as String, e["o"] as String, (e.d("n") ?: 0.0).toInt(), e.d("x"), e["end"] as? String)
    }
    fun last(E: Exp) = E.end ?: shift(E.start, E.n - 1)
    fun active(now: String = today) = list().firstOrNull { it.end == null && last(it) >= now }
    fun past(now: String = today) = list().filter { it.end != null || last(it) < now }

    data class Baseline(val n: Int, val need: Int, val ok: Boolean, val watch: Boolean)
    /** How many baseline values an outcome has for an experiment starting on [start]. */
    fun baseline(o: String, start: String = today): Baseline {
        val O = outcomes[o]!!; val days = Days.range(BASE, shift(start, -1)).map { shift(it, O.lag) }
        val main = days.mapNotNull(O.f).filter { it.isFinite() }
        val alt = if (O.alt != null && main.size < MIN) days.mapNotNull(O.alt).filter { it.isFinite() } else null
        val watch = alt != null && alt.size > main.size; val use = if (watch) alt!! else main; val need = if (O.slope) WT else MIN
        return Baseline(use.size, need, use.size >= need, watch)
    }

    data class Cmp(val d: Double, val lo: Double, val hi: Double, val es: Double?, val now: Double, val was: Double, val df: Double?)
    /** Welch's difference of means widened for autocorrelation; for a trend, the difference of Theil–Sen slopes. */
    fun compare(a: List<Pair<Any, Double>>, b: List<Pair<Any, Double>>, slope: Boolean): Cmp? {
        if (slope) {
            val A = Stats.theilSenCI(a.map { (it.first as Double) to it.second }) ?: return null
            val B = Stats.theilSenCI(b.map { (it.first as Double) to it.second }) ?: return null
            val h = hypot((A.hi - A.lo) / 2, (B.hi - B.lo) / 2); val d = A.m - B.m
            return Cmp(d, d - h, d + h, null, A.m, B.m, null)
        }
        val va = a.map { it.second }; val vb = b.map { it.second }
        val sa = Stats.sd(va) ?: return null; val sb = Stats.sd(vb) ?: return null
        fun ser(p: List<Pair<Any, Double>>) = LinkedHashMap<String, Double>().apply { for ((k, v) in p) put(k as String, v) }
        val r = Stats.clamp((Insights.lag1(ser(a)) + Insights.lag1(ser(b))) / 2, 0.0, 0.8); val infl = sqrt((1 + r) / (1 - r))
        val qa = sa * sa / va.size; val qb = sb * sb / vb.size; val se = sqrt(qa + qb) * infl
        val df = max(2.0, (qa + qb) * (qa + qb) / ((qa * qa) / max(1, va.size - 1) + (qb * qb) / max(1, vb.size - 1)) / (infl * infl))
        val d = Stats.mean(va)!! - Stats.mean(vb)!!; val t = Insights.t975(df)
        return Cmp(d, d - t * se, d + t * se, if (sb > 0) d / sb else null, Stats.mean(va)!!, Stats.mean(vb)!!, df)
    }

    data class Read(
        val E: Exp, val C: Change, val O: Outcome, val start: String, val last: String, val day: Int, val of: Int, val done: Boolean,
        val kept: List<Boolean?>, val yes: Int, val no: Int, val told: Int, val nA: Int, val nB: Int, val need: Int, val watch: Boolean,
        val keptShare: Double?, val lowKept: Boolean, val verdict: String, val R: Cmp? = null, val good: Boolean? = null, val size: String? = null,
    )
    /** One experiment read as of [now]: its progress, how often the change was kept, and the verdict on the outcome. */
    fun read(E: Exp, now: String = today): Read = M.cached("EXP${E.start}${E.c}${E.o}${E.n}${E.end ?: ""}$now") {
        val C = changes[E.c]!!; val O = outcomes[E.o]!!; val last = last(E); val upTo = if (now < last) now else last
        val ran = Days.range((gap(E.start, upTo) + 1).toInt().coerceAtLeast(0), upTo).filter { it >= E.start }
        val seen = ran.filter { if (O.whole) shift(it, O.lag) < now else shift(it, O.lag) <= now }
        val base = Days.range(BASE, shift(E.start, -1)); val B0 = baseline(E.o, E.start); val f = if (B0.watch) O.alt!! else O.f
        fun pts(days: List<String>) = days.mapNotNull { k -> f(shift(k, O.lag))?.takeIf { it.isFinite() }?.let { k to it } }
        val pa = pts(seen); val pb = pts(base)
        fun wk(p: List<Pair<String, Double>>, k0: String): List<Pair<Any, Double>> = p.map { (k, v) -> gap(k0, k) / 7.0 to v }
        val ks = ran.map { C.kept(it, E.x) }; val yes = ks.count { it == true }; val no = ks.count { it == false }
        val done = now > last || E.end != null; val need = if (O.slope) WT else MIN; val told = yes + no
        val keptShare = if (told != 0) yes.toDouble() / told else null
        val lowKept = told >= 3 && keptShare!! < KEPT
        fun span(p: List<Pair<String, Double>>) = if (p.isNotEmpty()) gap(p[0].first, p.last().first) else 0L
        val few = pa.size < need || pb.size < need || (O.slope && (span(pa) < 7 || span(pb) < 7))
        val R = if (few) null else if (O.slope) compare(wk(pa, E.start), wk(pb, base[0]), true) else compare(pa, pb, false)
        val head = Read(E, C, O, E.start, last, ran.size, E.n, done, ks, yes, no, told, pa.size, pb.size, need, B0.watch, keptShare, lowKept, "few")
        if (R == null) return@cached head
        val clear = R.lo > 0 || R.hi < 0
        val a = R.es?.let { abs(it) }
        head.copy(R = R, good = if (clear) sign(R.d).toInt() == O.better else null, verdict = if (!clear) "none" else if (done) "likely" else "lean",
            size = if (a == null) null else if (a < 0.2) "tiny" else if (a < 0.5) "small" else if (a < 0.8) "moderate" else "large")
    }

    /** The effect in words: "3.1 bpm lower (1.2 to 5.0)"; a trend "0.21 kg a week faster down (0.05 to 0.37)". */
    fun effect(X: Read, ci: Boolean = true): String {
        val R = X.R ?: return ""; val O = X.O
        fun f(v: Double) = if (O.u == "steps") Model.fmt(abs(v)) else fixed(abs(v), O.dp)
        fun sg(v: Double) = (if (v > 0) "+" else if (v < 0) "−" else "±") + f(v)
        val lo = min(abs(R.lo), abs(R.hi)); val hi = max(abs(R.lo), abs(R.hi)); val cross = R.lo < 0 && R.hi > 0
        val dir = if (O.slope) (if (R.d < 0) "faster down" else "slower down") else if (R.d < 0) "lower" else "higher"
        val unit = if (O.slope) " kg a week" else if (O.u == "steps") " steps" else " ${O.u}"
        return "${f(R.d)}$unit $dir${if (ci) " (${if (cross) "${sg(R.lo)} to ${sg(R.hi)}" else "${f(lo)} to ${f(hi)}"})" else ""}"
    }
    /** The verdict as one plain sentence: what it is, how big, and what it rests on. */
    fun words(X: Read): String {
        val n = "${X.nA} days against ${X.nB} before"
        if (X.verdict == "few") {
            val side = if (X.nB < X.need) "${Model.plural(X.nB, "baseline day")} of ${X.need}" else "${X.nA} of ${X.need} days so far"
            return "${VERDICT["few"]}: $side."
        }
        if (X.verdict == "none") return "${VERDICT["none"]}: ${effect(X)}, $n."
        val sz = if (X.size != null && X.size != "tiny") "${X.size} " else ""
        if (X.verdict == "lean") return "${VERDICT["lean"]} ${if (X.good == true) "better" else "worse"}: ${effect(X)}. Wait for day ${X.of}."
        return "${VERDICT["likely"]}, $sz${if (X.good == true) "for the better" else "for the worse"}: ${effect(X)}, $n."
    }
    /** The experiment the day reports: the one running, or the last one if it ended in the past fortnight. */
    fun now(now: String = today): Read? {
        val A = active(now) ?: past(now).firstOrNull { gap(last(it), now) <= 14 }
        return A?.let { read(it, now) }
    }

    /** Start one today: one at a time, never without a baseline; x (the step target, the bedtime) is fixed now. */
    fun start(c: String, o: String, n: Int): Boolean {
        if (c !in changes || o !in outcomes || n !in DAYS || active() != null || !baseline(o).ok) return false
        val x = changes[c]!!.x?.invoke()
        val e = linkedMapOf<String, Any?>("c" to c, "o" to o, "n" to n.toDouble()); if (x != null) e["x"] = x
        (S.getOrPut("exps") { MJ() } as MJ)[today] = e
        M.changed(); return true
    }
    /** End it: on its first day it goes ("gone"); otherwise its last day is yesterday or its planned last, whichever is first. */
    fun end(start: String, now: String = today): Any {
        val exps = S["exps"] as? MJ ?: return false
        val E = exps[start] as? MutableMap<String, Any?> ?: return false
        if (E["end"] != null) return false
        if (start >= now) { exps.remove(start); M.changed(); return "gone" }
        val planned = shift(start, (E["n"] as Double).toInt() - 1); val y = shift(now, -1)
        E["end"] = if (y < planned) y else planned
        M.changed(); return true
    }
}
