package app.health.engine

import java.math.BigDecimal
import java.math.RoundingMode
import java.time.LocalDate
import java.time.ZoneOffset
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.sign
import kotlin.math.sqrt

/**
 * What the app concludes from your data for the day (model.js): food totals and which days are complete, how long the
 * watch was worn and which steps and nights count, your heart-rate zones and the watch's calibration to the strap, the
 * day's sessions and their training load, and the calorie, protein and step targets.
 *
 * `S` is the stored state after Store.sanitize (the same JSON shape as on disk); `today` the day it is read on, and
 * `nowMs` and `minute` (minutes since local midnight) the clock, which reads the part of today that has passed.
 * Every rule here is the web engine's, ported as it stands: test/parity.js writes what the web engine works out from
 * each state (model-*), and ParityTest.kt requires the same figures here.
 */
@Suppress("UNCHECKED_CAST")
class Model(
    val S: MJ, val today: String, val nowMs: Long, val minute: Int,
    /** The food database: the built-in library alone until the pack and whole-food lists are given. */
    val foods: Foods = Foods(),
    /** Whether the strap is connected now (h9.js HR.conn). */
    private val strapOn: Boolean = false,
) {
    companion object {
        const val DAY = 864e5
        const val WEAR_H = 10
        const val WEAR_WEEK = 4
        const val NONWEAR_BINS = 12
        const val TARGET_STEP = 150.0
        /** The held target moves early, once in a week, when it leaves under this share of the deficit you chose. */
        const val SLACK = 0.5
        const val BURN_FOLLOW_DAYS = 14
        const val BURN_FOLLOW_SD = 300.0
        const val PM_DAY_KCAL = 10000.0
        const val LINE_N = 6
        const val LINE_SPAN = 30.0
        val MAIN_MEALS = listOf("breakfast", "lunch", "dinner")
        val STEP_RATE = mapOf("Walk" to 50.0, "Hike" to 50.0, "Run" to 120.0)
        val SHORT_NAME = Regex(" \\(.*| /.*")
        val STRENGTH = Regex("strength|weight|lift|calisthenics|crossfit", RegexOption.IGNORE_CASE)
        val CALM = Regex("yoga|stretch|breath|pilates|meditat", RegexOption.IGNORE_CASE)

        // The step target that grows with you (model.js STEP).
        const val STEP_MIN = 1000.0
        const val STEP_CEIL = 10000.0
        const val STEP_DAYS = 9
        const val STEP_NEED = 7
        const val STEP_AT = 0.6
        val PROT_STEPS = listOf(0.5, 0.7, 1.0)
        const val PROT_NEED = 5
        const val PROT_MET = 0.9
        fun protAt(i: Int, full: Double) = round(full * PROT_STEPS[i] / 5) * 5

        /** Math.round, as a Double. */
        fun round(x: Double): Double = Math.round(x).toDouble()
        /** A number as JavaScript writes it in a string, for the values the web engine joins into text. */
        fun jsStr(v: Any?): String = when (v) {
            null -> "null"
            is Double -> if (v == floor(v) && abs(v) < 1e21) v.toLong().toString() else v.toString()
            else -> v.toString()
        }
        /** lib.js r1: to one decimal place. */
        fun r1(x: Double) = Math.round(x * 10) / 10.0
        /** lib.js sign: "+3", "−1.5", "±0", to `d` places as toFixed gives them. */
        /** A night this short raises hunger the next day (EVID sleep), and costs the day's readiness a point. */
        const val SHORT_NIGHT = 6.0
        fun signed(v: Double, d: Int = 0): String {
            val s = BigDecimal(abs(v)).setScale(d, RoundingMode.HALF_UP)
            return (if (s.signum() == 0) "±" else if (v > 0) "+" else "−") + s.toPlainString()
        }
        /** lib.js plural: "1 day", "3 days". */
        fun plural(n: Int, one: String, many: String = one + "s") = "$n ${if (n == 1) one else many}"
        /** Thousands in threes, the whole number (lib.js fmt). */
        fun fmt(n: Double): String = "%,d".format(java.util.Locale.US, Math.round(n))

        /** One portion's count in words: ¼ ½ ¾ for quarters, else the number to two places (model.js qtxt). */
        fun qtxt(q: Double): String {
            val w = floor(q); val c = round((q - w) * 100)
            val f = when (c) { 25.0 -> "¼"; 50.0 -> "½"; 75.0 -> "¾"; else -> null }
            if (f != null && w < 10 && abs((q - w) * 100 - c) < 1e-6) return (if (w == 0.0) "" else jsStr(w)) + f
            return jsStr(BigDecimal(q).setScale(2, RoundingMode.HALF_UP).toDouble())
        }
    }

    private val R get() = Ref.get
    private val memo = HashMap<String, Any?>()
    internal fun <T> cached(key: String, fn: () -> T): T {
        if (memo.containsKey(key)) return memo[key] as T
        val v = fn(); memo[key] = v; return v
    }
    /** After the state changes: every figure is worked out again (store.js save, without the write). */
    fun changed() { Store.hold(S); memo.clear() }

    // ---------- reading the state ----------
    internal fun sec(name: String): J = (S[name] as? J) ?: emptyMap()
    private fun J.m(k: String): J = (this[k] as? J) ?: emptyMap()
    private fun J.d(k: String): Double? = this[k] as? Double
    private fun J.list(k: String): List<J> = (this[k] as? List<J>) ?: emptyList()
    private fun truthy(v: Any?) = when (v) { null -> false; is Boolean -> v; is Double -> v != 0.0 && !v.isNaN(); is String -> v.isNotEmpty(); else -> true }
    private val profile get() = sec("profile")
    private val settings get() = sec("settings")
    private val meta get() = S["meta"] as MJ
    private fun range(n: Int, end: String = today) = Days.range(n, end)
    private fun gap(a: String, b: String) = Days.gap(a, b)
    private fun mean(a: List<Double>) = Stats.mean(a)
    private fun clamp(x: Double, lo: Double, hi: Double) = Stats.clamp(x, lo, hi)

    // ---------- you ----------
    /** Whether openGym is in use (opengym.js ogOn): the switch, else any sets or openGym workout seen. */
    fun ogOn(): Boolean {
        when (settings["og"]) { "on" -> return true; "off" -> return false }
        return cached("ogOn") { sec("lifts").isNotEmpty() || truthy(meta["og"]) || sec("ex").values.any { a -> (a as List<J>).any { it["og"] == true } } }
    }
    /** Training days a week: the programme's while openGym is in use, else the days you gave. */
    fun trainDays(): Double {
        val per = R.programPer[settings["prog"]]
        return if (ogOn() && per != null) per else profile.d("days")!!
    }
    fun ageYears(): Double {
        val dob = LocalDate.parse(profile["dob"] as String).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
        return (nowMs - dob) / (365.25 * DAY)
    }

    // ---------- food ----------
    data class Tot(val k: Double, val p: Double, val fb: Double, val c: Double, val ft: Double, val kn: Double, val n: Int)
    private fun dayFood(k: String): List<J>? = sec("food")[k] as? List<J>
    /** Totals for a day or one meal; carbs and fat only over entries that know both, kn the energy those cover. */
    fun totals(k: String, meal: String? = null): Tot = cached("TT$k${meal ?: ""}") {
        var kc = 0.0; var p = 0.0; var fb = 0.0; var c = 0.0; var ft = 0.0; var kn = 0.0; var n = 0
        for (e in dayFood(k) ?: emptyList()) if (meal == null || e["m"] == meal) {
            val q = e.d("q")!!
            kc += e.d("k")!! * q; p += e.d("p")!! * q; fb += e.d("fb")!! * q; n++
            val ec = e.d("c"); val ef = e.d("ft")
            if (ec != null && ef != null) { c += ec * q; ft += ef * q; kn += e.d("k")!! * q }
        }
        Tot(kc, p, fb, c, ft, kn, n)
    }
    fun mealLogged(k: String, m: String) = (dayFood(k) ?: emptyList()).any { it["m"] == m }
    fun mealSkipped(k: String, m: String) = (sec("skip")[k] as? List<*>)?.contains(m) == true
    fun mainMeals(k: String) = MAIN_MEALS.count { mealLogged(k, it) }
    /** Main meals neither logged nor marked skipped: missing, not zero. */
    fun mealsMissing(k: String) = MAIN_MEALS.filter { !mealLogged(k, it) && !mealSkipped(k, it) }
    /** The main meals you usually eat: logged on half the days with food within four weeks either side, once there are 5. */
    fun usualMeals(k: String): List<String> = cached("UM$k") {
        val ds = range(57, Days.shift(k, 28)).filter { it != k && it <= today && dayFood(it) != null }
        if (ds.size < 5) MAIN_MEALS else MAIN_MEALS.filter { m -> ds.count { mealLogged(it, m) } >= ds.size / 2.0 }
    }
    /** sane.js dayKcalOk: a day past the plausible total counts toward nothing, unless you said it is right. */
    fun dayKcalOk(k: String) = totals(k).k <= PM_DAY_KCAL || sec("ok").m("food")[k] == 2.0
    /** Whether a day counts toward the burn: complete by its meals, or as you said. */
    fun isComplete(k: String): Boolean {
        if (!dayKcalOk(k)) return false
        (sec("full")[k] as? Boolean)?.let { return it }
        return cached("IC$k") {
            if (totals(k).k < 1000) return@cached false
            val miss = mealsMissing(k)
            if (miss.isEmpty()) return@cached true
            if (k >= today) return@cached false
            miss.size == 1 && mainMeals(k) >= 2 && !usualMeals(k).contains(miss[0])
        }
    }
    /** One portion in words: "1½ × 1 katori · about 225 g", or "65 g" for something weighed by the gram. */
    fun portion(e: J): String {
        val q = e.d("q")!!; val u = e["u"] as String
        val eg = e.d("g"); val g = if (eg != null && eg != 0.0) q * eg else null
        if (g != null && Regex("^100 (g|ml)$").containsMatchIn(u)) return "${Math.round(g)} ${u.substring(4)}"
        val ml = if (Regex(" ml\\b").containsMatchIn(u)) "ml" else "g"
        val uu = if (q == 1.0) u else if (Regex("^1 [a-z]", RegexOption.IGNORE_CASE).containsMatchIn(u)) u.substring(2) else u
        val pre = if (q == 1.0 && u.startsWith("1 ")) "" else "${qtxt(q)} × "
        val post = if (g != null && !Regex("\\(\\d").containsMatchIn(u)) " · about ${Math.round(g)} $ml" else if (g != null && q != 1.0) " · ${Math.round(g)} $ml" else ""
        return pre + uu + post
    }

    // ---------- weight ----------
    val weight: Weight by lazy { Weight(sec("weights").mapValues { it.value as Double }, today) }

    // ---------- wear: which days and nights count ----------
    data class Wear(val min: Double, val src: String, val today: Boolean)
    /** Minutes worn in a day of 5-minute bins: all of it but runs of an hour or more without a reading. */
    fun wornMin(bins: List<Double>, upTo: Int = 288): Double {
        var off = 0; var g = 0
        for (i in 0..upTo) {
            if (i < upTo && bins[i] == 0.0) g++
            else { if (g >= NONWEAR_BINS) off += g; g = 0 }
        }
        return (upTo - off) * 5.0
    }
    fun wear(k: String): Wear? = cached("WR$k") {
        val isToday = k == today; val upTo = if (isToday) minute / 5 else 288
        val bins = sec("hrd")[k] as? List<Double>
        if (bins != null) return@cached Wear(wornMin(bins, upTo), "hr", isToday)
        sec("wx").m(k).d("wm")?.let { Wear(it, "file", isToday) }
    }
    /** true: worn 10 h or more. false: less (today only once the day is over). null: not known. */
    fun validDay(k: String): Boolean? {
        val w = wear(k) ?: return null
        return if (w.min >= WEAR_H * 60) true else if (w.today) null else false
    }
    fun stepsExpected(k: String): Double {
        var e = 0.0
        for (x in sec("ex").list(k)) { val r = STEP_RATE[x["k"]]; if (r != null) e += r * (x.d("e")!! - x.d("s")!!) / 6e4 }
        val bm = sec("wx").m(k).d("bm")
        if (bm != null && bm != 0.0) e = maxOf(e, 100 * bm)
        return e
    }
    /** The steps expected when the count is implausibly low for what the watch saw, else null. */
    fun stepsLow(k: String, v: Double? = sec("steps").d(k)): Double? {
        if (v == null) return null
        val e = stepsExpected(k)
        return if (e >= 1000 && v < 0.5 * e) round(e) else null
    }
    /** The day's steps for any trend or model: none from a day worn under 10 h, or held as implausible. Typed stands. */
    fun stepsOn(k: String): Double? {
        val v = sec("steps").d(k)
        if (v == null || !Sane.ok("steps", v)) return null
        if (truthy(sec("manual").m("steps")[k])) return v
        return if ((validDay(k) != false || stepsByOther(k)) && stepsLow(k) == null) v else null
    }
    /** A day counted by the phone, not the watch: it does not depend on the watch being worn. */
    private fun stepsByOther(k: String): Boolean {
        val by = sec("stb")[k] as? J ?: return false; val w = wornWatch() ?: return false; val v = sec("steps").d(k)
        return by.d(w) != v && by.keys.any { by.d(it) == v }
    }
    data class Run(val vals: List<Double>, val out: List<String>, val valid: Int)
    fun stepRun(days: List<String>): Run {
        val vals = ArrayList<Double>(); val out = ArrayList<String>(); val st = sec("steps")
        for (k in days) if (st[k] != null) { val v = stepsOn(k); if (v == null) out.add(k) else vals.add(v) }
        return Run(vals, out, days.count { st[it] != null && validDay(it) == true })
    }
    /** Was the watch on through the night? null when there is no 5-minute heart rate for it. */
    fun nightWorn(k: String): Boolean? = cached("NW$k") {
        val x = sec("sleepx")[k] as? J ?: return@cached null
        val on = x.d("on") ?: return@cached null
        val off = x.d("off")
        val bed = x.d("bed")
        val len = if (off != null && off > on) off - on else if (bed != null && bed != 0.0) bed else stagesSum(x)
        if (len.isNaN() || len == 0.0) return@cached null
        val a = sec("hrd")[Days.shift(k, -1)] as? List<Double>; val b = sec("hrd")[k] as? List<Double>
        var g = 0; var worst = 0
        var m = floor(on / 5) * 5
        while (m < on + len) {
            val bins = if (m < 0) a else b; val i = if (m < 0) 288 + m / 5 else m / 5
            if (bins == null || i < 0 || i >= 288) return@cached null
            g = if (bins[i.toInt()] != 0.0) 0 else g + 1; worst = maxOf(worst, g)
            m += 5
        }
        worst < NONWEAR_BINS
    }
    private fun stagesSum(x: J): Double = listOf("d", "l", "r", "w").sumOf { x.d(it) ?: Double.NaN }
    fun sleepOn(k: String): Double? {
        val v = sec("sleep").d(k)
        if (v == null || !Sane.ok("sleep", v)) return null
        return if (truthy(sec("manual").m("sleep")[k]) || nightWorn(k) != false) v else null
    }
    fun sleepHrOn(k: String): Double? = if (nightWorn(k) == false) null else sec("sleepx").m(k).d("hr")
    fun midpoint(k: String): Double? {
        if (nightWorn(k) == false && !truthy(sec("manual").m("sleep")[k])) return null
        val x = sec("sleepx")[k] as? J ?: return null
        val on = x.d("on") ?: return null
        val bed = x.d("bed")
        var len = if (bed != null && bed != 0.0) bed else stagesSum(x)
        if (len.isNaN() || len == 0.0) len = (sec("sleep").d(k) ?: 0.0) * 60
        return on + len / 2
    }
    data class SleepStats(val n: Int, val avg: Double?, val out: Int, val mid: Double?, val midSd: Double?, val onSd: Double?, val hr: Double?)
    fun sleepStats(n: Int = 14, end: String = today): SleepStats = cached("L$n$end") {
        val ks = range(n, end).filter { sleepOn(it) != null }
        val X = ks.mapNotNull { sec("sleepx")[it] as? J }
        val mids = ks.mapNotNull(::midpoint); val ons = X.mapNotNull { it.d("on") }
        val hrs = ks.mapNotNull(::sleepHrOn).filter { it != 0.0 }
        SleepStats(ks.size, if (ks.isEmpty()) null else mean(ks.map { sleepOn(it)!! }), range(n, end).count { sec("sleep")[it] != null && sleepOn(it) == null },
            if (mids.size >= 3) mean(mids) else null, if (mids.size >= 5) Stats.sd(mids) else null, if (ons.size >= 5) Stats.sd(ons) else null,
            if (hrs.size >= 3) mean(hrs) else null)
    }

    // ---------- heart: zones and the watch's calibration ----------
    data class Agree(val n: Int, val bias: Double? = null, val sd: Double? = null, val lo: Double? = null, val hi: Double? = null, val mape: Double? = null)
    fun agreement(pairs: List<Pair<Double, Double>>): Agree {
        if (pairs.size < 3) return Agree(pairs.size)
        val d = pairs.map { it.first - it.second }; val bias = mean(d)!!; val s = Stats.sd(d)!!
        return Agree(pairs.size, bias, s, bias - 1.96 * s, bias + 1.96 * s, mean(pairs.map { abs(it.first - it.second) / it.second * 100 }))
    }
    data class Line(val n: Int, val span: Double, val m: Double? = null, val b: Double? = null, val se: Double? = null, val on: Boolean? = null)
    fun exLine(pairs: List<Pair<Double, Double>>): Line {
        val n = pairs.size; val ys = pairs.map { it.second }; val span = if (n > 0) ys.max() - ys.min() else 0.0
        if (n < LINE_N || span < LINE_SPAN) return Line(n, span)
        val f = Stats.linfit(pairs) ?: return Line(n, span)
        val se = sqrt(pairs.sumOf { (x, y) -> val r = y - (f.m * x + f.b); r * r } / (n - 2))
        return Line(n, span, f.m, f.b, se, f.m >= 0.6 && f.m <= 1.4)
    }
    data class Calibration(val rest: Agree, val ex: Agree, val line: Line, val restOn: Boolean, val exOn: Boolean, val lineOn: Boolean)
    fun rhrBase(k: String): Double? { val v = sec("rhr").d(k); return if (v != null && Sane.baseOk("rhr", v)) v else null }
    fun calibration(): Calibration = cached("C") {
        val hrv = sec("hrv")
        val rest = hrv.keys.filter { rhrBase(it) != null && gap(it, today) <= 180 }.map { sec("rhr").d(it)!! to hrv.m(it).d("hr")!! }
        val ex = ArrayList<Pair<Double, Double>>(); val pairs = sec("pairs")
        for ((_, a) in sec("cardio")) for (c in a as List<J>) {
            val t = c.d("t") ?: continue
            val p = pairs[jsStr(t)] as? J ?: continue
            val avg = c.d("avg") ?: continue
            if ((p.d("n") ?: 0.0) >= 20) ex.add(p.d("a")!! to avg)
        }
        val Rr = agreement(rest); val E = agreement(ex); val L = exLine(ex)
        Calibration(Rr, E, L, Rr.n >= 5, E.n >= 3, L.on == true)
    }
    /** A watch workout reading on the strap's scale: the line once there is one, else the fixed offset. */
    fun watchFix(bpm: Double, C: Calibration = calibration()) = if (C.lineOn) C.line.m!! * bpm + C.line.b!! else if (C.exOn) bpm - C.ex.bias!! else bpm
    fun rhrMode(): String = cached("rhrMode") {
        if (calibration().restOn) return@cached "both"
        val d = range(28); val strap = d.count { sec("hrv")[it] != null }; val watch = d.count { rhrBase(it) != null }
        if (watch > strap) "watch" else "strap"
    }
    data class HrProfile(val est: Double, val max: Double, val maxSrc: String, val rest: Double, val restSrc: String, val restDefault: Boolean, val zones: List<Double>)
    fun hrProfile(): HrProfile = cached("H") {
        val est = round(208 - 0.7 * ageYears()); val peaks = ArrayList<Double>()
        for ((k, a) in sec("cardio")) if (gap(k, today) <= 365) for (c in a as List<J>) { val mx = c.d("max"); if (mx != null && mx != 0.0) peaks.add(mx) }
        val seen = peaks.maxOrNull(); val useSeen = seen != null && seen > est
        val strap = range(21).mapNotNull { sec("hrv").m(it).d("hr") }.filter { it != 0.0 && Sane.baseOk("hrvHr", it) }
        val C = calibration()
        var rest = 70.0; var restSrc = "a default until there are 3 morning checks"
        if (strap.size >= 3) { rest = Stats.median(strap)!!; restSrc = "median of ${strap.size} morning checks with the strap" }
        else {
            val w = range(21).mapNotNull(::rhrBase)
            if (w.size >= 3) { rest = Stats.median(w)!! - (if (C.restOn) C.rest.bias!! else 0.0); restSrc = if (C.restOn) "from the watch, corrected to the strap" else "from the watch" }
        }
        rest = round(rest)
        val max = if (useSeen) seen!! else est
        HrProfile(est, max, if (useSeen) "seen" else "formula", rest, restSrc, restSrc.startsWith("a default"), listOf(0.4, 0.6, 0.9).map { round(rest + it * (max - rest)) })
    }
    fun zoneOf(bpm: Double, H: HrProfile = hrProfile()) = if (bpm < H.zones[0]) 0 else if (bpm < H.zones[1]) 1 else if (bpm < H.zones[2]) 2 else 3

    // ---------- heart-rate drift ----------
    data class Drift(val k: String, val t: Double?, val kind: String, val d: Double, val hr: Double)
    data class DriftRead(val x: Drift, val n: Int, val was: Double?, val word: String?)
    /** The second half of minutes 5 to 20 against the first, at a steady pace; null when it cannot be read (model.js driftOf). */
    private fun driftOf(k: String, c: J): Drift? {
        val tr = c["tr"] as? List<Double>
        if (truthy(c["m"]) || tr == null || tr.size < 240) return null
        val a = tr.subList(60, 150).filter { it != 0.0 }; val b = tr.subList(150, 240).filter { it != 0.0 }
        if (minOf(a.size, b.size) < 90 * 0.8) return null
        val mins = (60 until 240 step 12).map { i -> tr.subList(i, i + 12).filter { it != 0.0 } }.filter { it.isNotEmpty() }.map { mean(it)!! }
        if (mins.max() - mins.min() > 15) return null
        return Drift(k, c.d("t"), (c["kind"] as? String)?.takeIf { it.isNotEmpty() } ?: "cardio", (mean(b)!! / mean(a)!! - 1) * 100, mean(a + b)!!)
    }
    fun drifts(): List<Drift> = cached("DR") { sec("cardio").keys.sortedDescending().flatMap { k -> sec("cardio").list(k).asReversed().mapNotNull { driftOf(k, it) } } }
    /** One session's drift against up to five of its own kind before it. */
    fun driftRead(t: Double?): DriftRead? {
        val all = drifts(); val i = all.indexOfFirst { it.t == t }; if (i < 0) return null
        val x = all[i]; val before = all.drop(i + 1).filter { it.kind == x.kind }.take(5); val was = if (before.size >= 3) Stats.median(before.map { it.d }) else null
        return DriftRead(x, before.size, was, if (was == null) null else if (x.d <= was - 1) "less" else if (x.d >= was + 1) "more" else "same")
    }
    fun driftWords(D: DriftRead): String {
        val kind = R.kindNames[R.kinds.indexOf(D.x.kind).let { if (it < 0) R.kinds.size - 1 else it }].lowercase(); val left = 3 - D.n
        if (D.was == null) return "$left more steady session${if (left == 1) "" else "s"} of the same kind ($kind) and it is read against your own."
        val u = "your usual ${signed(D.was, 1)}%"
        return when (D.word) { "less" -> "Less than $u: a sign of better endurance."; "more" -> "More than $u. Heat, a short night or little water do this too."; else -> "Like $u." }
    }

    // ---------- sessions and training load ----------
    data class Load(val load: Double?, val ez: List<Double>? = null, val noLoad: String? = null)
    /** Edwards' zone TRIMP: minutes in each tenth of maximum heart rate from 50% up, times 1 to 5. */
    fun trimpOf(hist: List<Pair<Double, Double>>, H: HrProfile = hrProfile()): Load {
        val z = DoubleArray(5)
        for ((b, s) in hist) { val f = b / H.max; if (f >= 0.5) z[minOf(4, floor((f - 0.5) * 10 + 1e-9).toInt())] += s / 60 }
        var load = 0.0; for (i in 0 until 5) load += z[i] * (i + 1)
        return Load(load, z.toList())
    }
    data class Session(
        val src: String, val i: Int? = null, val kind: String, val app: String? = null, val og: Boolean? = null, val t: Double?, val dur: Double,
        val avg: Double?, val max: Double?, val z: List<Double>, val eff: String? = null, val noHr: Boolean? = null, val corrected: Boolean? = null,
        val strength: Boolean? = null, val load: Load,
    )
    private fun overlap(a0: Double, a1: Double, b0: Double, b1: Double) = maxOf(0.0, minOf(a1, b1) - maxOf(a0, b0))
    /** Strap sessions and watch workouts for a day, a watch workout recorded alongside a strap session dropped. */
    fun sessions(k: String): List<Session> = cached("X$k") {
        val H = hrProfile(); val C = calibration(); val fix = C.lineOn || C.exOn
        val strap = sec("cardio").list(k).mapIndexed { i, c ->
            val ki = R.kinds.indexOf(c["kind"]).let { if (it < 0) R.kinds.size - 1 else it }
            val tr = c["tr"] as? List<Double>
            val L = if (truthy(c["m"])) Load(null, noLoad = "typed, no heart rate")
                else if (tr != null) trimpOf(tr.filter { it != 0.0 }.map { it to 5.0 }, H) else Load(null, noLoad = "no heart-rate trace kept")
            Session(if (truthy(c["m"])) "manual" else "strap", i, R.kindNames[ki], t = c.d("t"), dur = c.d("dur")!!, avg = c.d("avg"), max = c.d("max"),
                z = c["z"] as List<Double>, eff = c["eff"] as? String, load = L)
        }
        val exs = sec("ex").list(k).sortedByDescending { (if (it["og"] == true) 1e9 else 0.0) + (it["h"] as List<*>).size }
        val kept = ArrayList<J>()
        for (w in exs) if (kept.none { x -> overlap(x.d("s")!!, x.d("e")!!, w.d("s")!!, w.d("e")!!) > 0.5 * minOf(x.d("e")!! - x.d("s")!!, w.d("e")!! - w.d("s")!!) }) kept.add(w)
        val watch = kept.filter { w ->
            strap.none { c -> c.t != null && c.t != 0.0 && overlap(c.t, c.t + c.dur * 1000, w.d("s")!!, w.d("e")!!) > 0.5 * minOf(c.dur * 1000, w.d("e")!! - w.d("s")!!) }
        }.map { w ->
            val z = DoubleArray(4); val d = (w.d("e")!! - w.d("s")!!) / 1000; val h = (w["h"] as List<List<Double>>).map { it[0] to it[1] }
            var sum = 0.0; var secs = 0.0; var max = 0.0
            for ((b, s) in h) { val c = watchFix(b, C); z[zoneOf(c, H)] += s; sum += c * s; secs += s; max = maxOf(max, c) }
            val noHr = secs < 60; val kind = w["k"] as String; val og = w["og"] == true
            if (noHr && !STRENGTH.containsMatchIn(kind) && !CALM.containsMatchIn(kind)) z[1] = d
            val L = if (noHr) Load(null, noLoad = "no heart rate") else if (!fix) Load(null, noLoad = "watch not yet matched to the strap")
                else trimpOf(h.map { (b, s) -> watchFix(b, C) to s }, H)
            Session("watch", kind = if (og) (w["ti"] as? String)?.takeIf { it.isNotEmpty() } ?: "openGym workout" else kind, app = w["src"] as String, og = og,
                t = w.d("s"), dur = d, avg = if (secs != 0.0) sum / secs else null, max = if (max != 0.0) max else null, z = z.toList(), noHr = noHr,
                corrected = fix && !noHr, strength = og || STRENGTH.containsMatchIn(kind), load = L)
        }
        (strap + watch).sortedBy { it.t ?: 0.0 }
    }
    fun liftedOn(k: String) = truthy(sec("lifts")[k]) || sessions(k).any { it.strength == true }
    data class Activity(val mod: Double, val vig: Double, val who: Double, val n: Int, val strengthDays: Int)
    /** WHO: moderate minutes plus twice the vigorous, and muscle-strengthening days. */
    fun activityWeek(end: String = today): Activity = cached("A$end") {
        var mod = 0.0; var vig = 0.0; var n = 0
        for (k in range(7, end)) for (s in sessions(k)) { mod += s.z[1] / 60; vig += (s.z[2] + s.z[3]) / 60; n++ }
        Activity(mod, vig, mod + 2 * vig, n, range(7, end).count(::liftedOn))
    }
    data class Out(val k: String, val why: String?, val kind: String)
    data class TrainingLoad(val week: Double, val usual: Double?, val n7: Int, val mono: Double?, val span: Long, val daily: Map<String, Double>, val out: List<Out>, val out28: Int)
    /** The last 7 days' load against the usual week of the last 28, with Foster's monotony as context. */
    fun trainingLoad(end: String = today): TrainingLoad = cached("TL$end") {
        val days = range(28, end); val daily = LinkedHashMap<String, Double>(); val out = ArrayList<Out>()
        for (k in days) {
            daily[k] = 0.0
            for (s in sessions(k)) { if (s.load.load != null) daily[k] = daily[k]!! + s.load.load else if (s.dur >= 600) out.add(Out(k, s.load.noLoad, s.kind)) }
        }
        for (k in days) if (truthy(sec("lifts")[k]) && sessions(k).none { it.strength == true }) out.add(Out(k, "no heart rate", "Lifting"))
        val wk = range(7, end); val loads = wk.map { daily[it]!! }; var week = 0.0; for (l in loads) week += l
        val n7 = wk.sumOf { k -> sessions(k).count { it.load.load != null } }
        val first = listOf("cardio", "ex", "lifts").mapNotNull { s -> sec(s).keys.filter { it <= end }.minOrNull() }.minOrNull()
        val span = if (first != null) gap(first, end) + 1 else 0L
        var tot = 0.0; for (k in days) tot += daily[k]!!
        val usual = if (span >= 28) tot / 4 else null
        val m = mean(loads)!!; val s = Stats.sd(loads)!!
        TrainingLoad(week, usual, n7, if (n7 >= 2 && s > 0) m / s else null, span, daily, out.filter { wk.contains(it.k) }, out.size)
    }

    // ---------- the burn and the targets ----------
    private fun perWk(end: String): Double {
        val firstLift = sec("lifts").keys.minOrNull()
        return if (firstLift != null && gap(firstLift, end) >= 28) range(28, end).count(::liftedOn) / 4.0 else trainDays()
    }
    /** The energy model (energy.js) on today's inputs, as the web engine gathers them. */
    val energy: Energy by lazy {
        val p = profile; val st = stepRun(range(28)).vals
        Energy(Energy.Input(
            Energy.Profile(p["sex"] as String, p.d("h")!!, p.d("w0")!!, p.d("waist0")?.takeIf { it != 0.0 }, ageYears()),
            sec("weights").mapValues { it.value as Double }, sec("waist").mapValues { it.value as Double },
            sec("food").keys.filter { isComplete(it) }.sorted().associateWith { totals(it).k },
            sec("steps").keys.sorted().mapNotNull { k -> stepsOn(k)?.let { k to it } }.toMap(),
            if (st.isEmpty()) 4000.0 else mean(st)!!, perWk(today), today,
        ))
    }
    /** The day's step target, yesterday's if there was one, and the days it is read from. */
    data class StepPlan(val mode: String, val t: Double, val was: Double?, val n: Int)
    data class Live(
        val wt: Double, val bmr: Double, val formula: Double, val tdee: Double, val perWk: Double, val measured: Double?, val trust: Double, val held: Boolean,
        val follow: Boolean, val reliable: Boolean, val complete: Int, val intake: Double?, val deficit: Double, val live: Double, val adj: Double, val slope: Double?,
        val steps: Double, val pf: Double, val rho: Double, val model: Energy.Result, val stepPlan: StepPlan, val liveProtein: Double, val perMeal: Double,
        val stepGoal: Double, val bmi: Double,
    )
    /** The live figures; the target you see is held for the week (settleTargets). */
    fun liveTargets(): Live = cached("TL") {
        val p = profile; val set = settings; val ser = weight.series
        val wt = if (ser.isNotEmpty()) ser.last().t else p.d("w0")!!
        val s7 = stepRun(range(7)).vals; val s28 = stepRun(range(28)).vals; val st = if (s7.size >= WEAR_WEEK) s7 else s28
        val steps = if (st.isNotEmpty()) mean(st)!! else 2000.0
        val perWk = perWk(today)
        val (bmr, formula) = energy.formulaBurn(wt, steps, perWk)
        val full = range(21).filter { dayFood(it) != null && isComplete(it) }
        val intake = if (full.isNotEmpty()) mean(full.map { totals(it).k }) else null
        val M = energy.result
        val measured = if (M.e != null && M.conf != "calibrating") M.e else null
        val follow = set["followBurn"] != "off"
        val reliable = measured != null && M.nI >= BURN_FOLLOW_DAYS && M.sd!! <= BURN_FOLLOW_SD
        val trust = if (measured == null || !follow || !reliable) 0.0 else clamp((300 - M.sd!!) / 150, 0.0, 1.0)
        val pulled = if (measured == null) formula else if (trust >= 1) measured else clamp(measured, formula * 0.75, formula * 1.25)
        val held = measured != null && pulled != measured
        val tdee = formula + trust * (pulled - formula)
        val pace = R.paceRate[set["pace"]]!!; val rho = Energy.rhoOf(wt, energy.bodyFat(today).pct).rho
        val deficit = minOf(pace / 100 * wt * rho / 7, 0.25 * tdee)
        val live = maxOf(if (p["sex"] == "m") 1600.0 else 1400.0, round((tdee - deficit) / 50) * 50)
        val h = p.d("h")!! / 100; val ref = 25 * (h * h); val adj = if (wt > ref) ref + 0.25 * (wt - ref) else wt
        val pf = if (set["protein"] == "high") 2.0 else 1.6
        val base = round((steps + 1000) / 500) * 500
        val oldGoal = if (steps >= 8000) clamp(round(steps / 500) * 500, 8000.0, 10000.0) else clamp(base, 3000.0, 8000.0)
        val SP = stepPlan(oldGoal)
        Live(wt, bmr, formula, tdee, perWk, measured, trust, held, follow, reliable, full.size, intake, deficit, live, adj, weight.slope, steps, pf, rho, M, SP,
            round(pf * adj / 5) * 5, round(0.4 * adj / 5) * 5, SP.t, wt / (h * h))
    }
    fun targetSig(): String {
        val p = profile; val s = settings
        return listOf(s["pace"], s["protein"], p["sex"], p["dob"], p["h"], trainDays()).joinToString("|") { jsStr(it) }
    }
    fun weekStart(k: String = today): String = Days.shift(k, -(LocalDate.parse(k).dayOfWeek.value - 1))
    /** Recalculated on Mondays; one update moves calories by 150 kcal at most. A changed profile or goal applies at once. */
    fun settleTargets(): Boolean {
        val t = meta["tgt"] as? J; val sig = targetSig()
        val same = t != null && t["sig"] == sig; val week = same && (t!!["at"] as String) >= weekStart()
        if (week && truthy(t!!["e"])) return false
        val L = liveTargets(); val tk = t?.d("k")
        val slack = week && L.trust > 0 && L.live < tk!! && L.tdee - tk < L.deficit * SLACK
        if (week && !slack) return false
        val k = if (same) round(clamp(L.live, tk!! - TARGET_STEP, tk + TARGET_STEP) / 50) * 50 else L.live
        meta["tgt"] = MJ().apply { put("k", k); put("p", L.liveProtein); put("at", today); put("sig", sig); put("d", round(L.tdee)); if (slack) put("e", 1.0) }
        if (same && k != tk) {
            val td = t!!.d("d"); val dBurn = if (td != null) L.tdee - td else 0.0
            val burn = L.trust > 0 && sign(dBurn) == sign(k - tk!!) && abs(dBurn) >= 25
            meta["tnote"] = MJ().apply { put("from", tk); put("to", k); put("at", today); put("why", if (burn) "burn" else "steps"); put("capped", abs(L.live - tk!!) > TARGET_STEP); put("seen", false) }
        }
        changed()
        return true
    }
    /** The step of the protein target you are on: which (0 or 1), and of how many. */
    data class ProteinStep(val i: Int, val of: Int, val full: Double)
    data class Targets(val live: Live, val kcal: Double, val protein: Double, val full: Double, val step: ProteinStep?, val perMeal: Double, val locked: Boolean, val next: String, val fibre: Double)
    fun targets(): Targets = cached("T") {
        val L = liveTargets(); val t = meta["tgt"] as? J; val locked = t != null && t["sig"] == targetSig()
        val kcal = if (locked) t!!.d("k")!! else L.live; val full = if (locked) t!!.d("p")!! else L.liveProtein
        val step = proteinStep(full); val protein = if (step != null) protAt(step.i, full) else full
        Targets(L, kcal, protein, full, step, if (step != null) minOf(L.perMeal, round(protein / 3 / 5) * 5) else L.perMeal, locked, Days.shift(weekStart(), 7), maxOf(30.0, round(15 * kcal / 1000)))
    }
    data class Burn(val v: Double, val label: String, val note: String)
    /** The burn the target is built on, named for what it is. */
    fun burnUsed(T: Targets = targets()): Burn {
        val L = T.live; val v = L.tdee; val m = L.measured
        if (m == null || L.trust == 0.0) return Burn(v, "Burn, formula", if (m == null) "" else if (!L.follow) "Your measured ${fmt(m)} is shown, not used: Follow my measured burn is off" else "Measured burn ${fmt(m)} is not sure enough yet to use")
        if (L.held) return Burn(v, "Burn used", "Your measured ${fmt(m)} is held within 25% of the formula (${fmt(L.formula)}) until the model is surer")
        if (L.trust >= 1) return Burn(v, "Burn, yours", "")
        return Burn(v, "Burn, blended", "${Math.round(L.trust * 100)}% your measured ${fmt(m)}, the rest the formula ${fmt(L.formula)}")
    }

    // ---------- the step target that follows you ----------
    /** The 60th percentile of the last nine days with a count before this one, or null with fewer than seven. */
    fun stepGoalOn(k: String): Double? {
        val v = stepRun(range(28, Days.shift(k, -1))).vals.takeLast(STEP_DAYS)
        return if (v.size < STEP_NEED) null else clamp(round(v.sorted()[Math.ceil(STEP_AT * v.size).toInt() - 1] / 100) * 100, STEP_MIN, STEP_CEIL)
    }
    fun stepPlan(fallback: Double): StepPlan {
        val n = minOf(STEP_DAYS, stepRun(range(28, Days.shift(today, -1))).vals.size); val fixed = settings.d("stepFixed")
        if (settings["stepMode"] == "fixed" && fixed != null && fixed != 0.0) return StepPlan("fixed", fixed, null, n)
        val t = stepGoalOn(today) ?: return StepPlan("start", fallback, null, n)
        return StepPlan("auto", t, stepGoalOn(Days.shift(today, -1)), n)
    }

    // ---------- the protein target, a step at a time ----------
    /** Sets the first step, and looks again each Monday: up one once met, never back. Run on every draw. */
    fun settleProtein(): Boolean {
        val p = meta["pr"] as? J
        if (settings["proteinUp"] == "off" || (p != null && p["at"] as String >= weekStart())) return false
        val d = range(14, Days.shift(today, -1)).filter { dayFood(it) != null && isComplete(it) }
        if (d.size < PROT_NEED) return false
        val avg = mean(d.map { totals(it).p })!!; val full = liveTargets().liveProtein; val met = { i: Int -> avg >= protAt(i, full) * PROT_MET }
        val was = p?.d("r")?.toInt(); val r = if (was != null) minOf(2, was + if (met(was)) 1 else 0) else PROT_STEPS.indices.firstOrNull { !met(it) } ?: 2
        meta["pr"] = MJ().apply { put("r", r.toDouble()); put("at", today); put("from", (was ?: r).toDouble()) }
        changed(); return true
    }
    /** It went up in the last seven days. */
    fun proteinRose(): Boolean { val p = meta["pr"] as? J; return settings["proteinUp"] != "off" && p != null && p.d("r")!! > p.d("from")!! && gap(p["at"] as String, today) < 7 }
    fun proteinFrom(): Int = (meta["pr"] as? J)?.d("from")?.toInt() ?: 0
    private fun proteinStep(full: Double): ProteinStep? {
        val r = (meta["pr"] as? J)?.d("r")?.toInt()
        return if (settings["proteinUp"] == "off" || r == null || r >= PROT_STEPS.size - 1) null else ProteinStep(r, PROT_STEPS.size, full)
    }

    // ---------- the food database ----------
    private val custom: List<J> get() = (S["custom"] as? List<J>) ?: emptyList()
    fun food(id: String?): J? = foods.food(id, custom)
    /** Energy the macros account for: 4 kcal/g protein and carbs, 9 fat, 2 fibre (FAO). */
    fun atwater(f: J): Double? {
        val c = f.d("c") ?: return null; val ft = f.d("ft") ?: return null
        return 4 * f.d("p")!! + 4 * c + 9 * ft + 2 * (f.d("fb") ?: 0.0)
    }
    fun atwaterOff(f: J): Double? {
        val a = atwater(f) ?: return null; val k = f.d("k")
        if (k == null || k == 0.0) return null
        return (k - a) / maxOf(k, a)
    }
    /** Entries logged before carbs and fat were kept, filled in from their food where it still matches exactly. */
    fun backfillMacros(): Int {
        var n = 0
        for ((_, list) in sec("food")) for (e in list as List<MutableMap<String, Any?>>) {
            if (e["c"] != null) continue
            val f = Foods.library[e["id"]] ?: continue
            if (f["c"] == null || f["k"] != e["k"] || f["p"] != e["p"]) continue
            e["c"] = f["c"]; e["ft"] = f["ft"]
            if (truthy(f["g"]) && !truthy(e["g"])) e["g"] = f["g"]
            if (truthy(f["src"]) && !truthy(e["src"])) e["src"] = f["src"]
            n++
        }
        if (n > 0) memo.clear()
        return n
    }
    /** The meal the hour belongs to: breakfast to 11, lunch to 15, a snack to 18, then dinner. */
    fun nextMeal(): String { val h = minute / 60; return if (h < 11) "breakfast" else if (h < 15) "lunch" else if (h < 18) "snack" else "dinner" }
    /** Every different food logged on the last 21 days with food, newest first, as you last logged it (at most 40). */
    fun recentFoods(): List<J> = cached("recentFoods") {
        val seen = LinkedHashMap<Any?, J>()
        for (k in sec("food").keys.sortedDescending().take(21)) for (e in dayFood(k)!!.asReversed()) if (!seen.containsKey(e["id"])) seen[e["id"]] = e
        seen.values.take(40)
    }
    /** A main meal marked skipped is not due, whatever the hour. */
    fun mealDue(k: String, m: String = nextMeal()) = totals(k, m).n == 0 && !(MAIN_MEALS.contains(m) && mealSkipped(k, m))

    /** The foods logged at a meal on at least half of the days you logged it, over the last 14, each as you last had it; null
     *  before 4 such days (model.js usualMeal). */
    class Usual(val items: List<J>, val k: Double)
    fun usualMeal(m: String, k: String = today): Usual? {
        val ds = Days.range(14, Days.shift(k, -1)).filter { mealLogged(it, m) }
        if (ds.size < 4) return null
        val n = HashMap<String, Int>(); val last = HashMap<String, J>()
        for (d in ds) {
            val day = LinkedHashMap<String, J>()
            for (e in dayFood(d)!!) if (e["m"] == m) { val id = e["id"].toString(); val was = day[id]; day[id] = if (was != null) LinkedHashMap(was).also { it["q"] = was.d("q")!! + e.d("q")!! } else e }
            for ((id, e) in day) { n[id] = (n[id] ?: 0) + 1; last[id] = e }
        }
        val items = n.keys.sorted().filter { n[it]!! >= ds.size * 0.5 }.map { last[it]!! }
        return if (items.isEmpty()) null else Usual(items, items.fold(0.0) { a, e -> a + e.d("k")!! * e.d("q")!! })
    }
    fun usualMealWord(U: Usual): String {
        val e = U.items[0]
        return if (U.items.size > 1) "Your usual, ${U.items.size} foods" else "Usual ${(e["n"] as String).replaceFirst(Regex(" \\(.*| /.*"), "").lowercase()}${if (e.d("q") == 1.0) "" else " ×${qtxt(e.d("q")!!)}"}"
    }

    data class Pick(val id: String, val n: String, val kind: String, val q: Double, val p: Double, val k: Double, val score: Double, val own: Double)
    data class Protein(
        val have: Double, val target: Double, val gap: Double, val want: Double, val behind: Boolean, val m: String?, val left: Int, val share: Double,
        val picks: List<Pick>, val kcalLeft: Double,
    )
    /** What would close the day's protein gap: the next open meal's share of it, and up to three foods, one per kind. */
    fun proteinClose(k: String = today, h: Int = minute / 60): Protein {
        val T = targets(); val t = totals(k); val have = t.p; val gap = maxOf(0.0, T.protein - have)
        val want = round(T.protein * clamp((h - 7) / 14.0, 0.0, 1.0))
        val kcalLeft = round(T.kcal - t.k)
        val order = R.mealOrder.drop(maxOf(0, R.mealOrder.indexOf(nextMeal())))
        val skipped = { m: String -> MAIN_MEALS.contains(m) && mealSkipped(k, m) }
        val open = order.filter { totals(k, it).n == 0 && !skipped(it) }
        val m = open.firstOrNull() ?: order.firstOrNull { !skipped(it) }
        val left = maxOf(1, open.size)
        fun out(share: Double, picks: List<Pick>) = Protein(round(have), T.protein, round(gap), want, h >= 11 && round(have) < want - 20, m, left, share, picks, kcalLeft)
        if (m == null || gap <= R.pclose["done"]!!) return out(0.0, emptyList())
        val share = round(minOf(gap, clamp(gap / left, R.pclose["min"]!!, R.pclose["max"]!!)))
        val own = LinkedHashMap<String, Double>(); val kind = HashMap<String, String>()
        for ((_, ids) in sec("freq")) for ((id, c) in ids as J) own[id] = (own[id] ?: 0.0) + (c as Double)
        for ((kd, ids) in R.closers) for (id in ids) kind[id] = kd
        val recent = recentFoods().map { it["id"] }.toHashSet()
        val pool = LinkedHashSet<String>()
        for ((_, ids) in R.closers) pool.addAll(ids)
        for (id in own.keys.sortedByDescending { own[it] }.take(12)) {
            val f = food(id) ?: continue
            val fk = f.d("k"); val fp = f.d("p") ?: 0.0
            if (f["cat"] != "quick" && fp >= 8 && fk != null && fk != 0.0 && fp * 4 / fk >= 0.2) pool.add(id)
        }
        val cands = ArrayList<Pick>()
        for (id in pool) {
            val f = food(id) ?: continue
            val fk = f.d("k"); val fp = f.d("p")
            if (fk == null || fk == 0.0 || fp == null || !(fp > 0)) continue
            var q = 1.0; var best = 1e9
            for (x in listOf(0.5, 1.0, 1.5, 2.0, 2.5, 3.0)) { val d = abs(fp * x - share); if (fp * x >= 8 && d < best - 1e-9) { best = d; q = x } }
            if (best == 1e9) continue
            val p = fp * q; val kc = fk * q; val dens = p * 4 / kc; val over = kc > maxOf(0.0, kcalLeft) + 150
            val score = 1.5 * Math.log1p(own[id] ?: 0.0) + (if (recent.contains(id)) 0.5 else 0.0) + 2 * dens + (1 - minOf(1.0, abs(p - share) / share)) - (if (over) 1.5 else 0.0)
            cands.add(Pick(id, SHORT_NAME.replaceFirst(f["n"] as String, ""), kind[id] ?: "own", q, round(p), round(kc), score, own[id] ?: 0.0))
        }
        val picks = ArrayList<Pick>(); val used = HashSet<String>()
        for (c in cands.sortedByDescending { it.score }) {
            if (picks.size == 3) break
            if (used.contains(c.kind) && c.kind != "own") continue
            used.add(c.kind); picks.add(c)
        }
        return out(share, picks)
    }

    // ---------- resting heart rate ----------
    data class Rest(val v: Double, val src: String, val adj: Boolean = false, val odd: Boolean = false)
    internal fun saneHrv(x: J?) = x != null && Sane.ok("rmssd", x.d("rmssd")) && Sane.ok("hrvHr", x.d("hr"))
    /** One resting heart rate for a day, from one consistent source; a value no resting rate can be is left out. */
    fun restingHR(k: String, show: Boolean = false): Rest? {
        val mode = rhrMode(); val C = calibration(); val h = sec("hrv")[k] as? J
        if (mode != "watch" && saneHrv(h) && Sane.baseOk("hrvHr", h!!.d("hr"))) return Rest(h.d("hr")!!, "strap")
        val r = sec("rhr").d(k)
        if (show && r != null && !Sane.baseOk("rhr", r) && sec("ok").m("rhr")[k] == r) return Rest(r, "watch", odd = true)
        if (mode != "strap" && rhrBase(k) != null && validDay(k) != false) return if (mode == "both") Rest(r!! - C.rest.bias!!, "watch", adj = true) else Rest(r!!, "watch")
        return null
    }
    data class RhrTrend(val now: Double?, val delta: Double?, val n: Int)
    /** Resting heart rate this week against the three weeks before. */
    fun rhrTrend(k: String = today): RhrTrend {
        val vals = { ks: List<String> -> ks.mapNotNull { restingHR(it)?.v } }
        val now = vals(range(7, k)); val base = vals(range(21, Days.shift(k, -7)))
        return RhrTrend(mean(now), if (now.size >= 3 && base.size >= 7) mean(now)!! - mean(base)!! else null, now.size)
    }
    /** The strap is in use: connected now, paired in the last 10 days, or a morning check in the last 10. */
    fun strapInUse(k: String = today): Boolean {
        if (strapOn) return true
        val t = meta.m("h9").d("t")
        if (t != null && t != 0.0 && nowMs - t < 10 * 864e5) return true
        return sec("hrv").keys.any { it <= k && gap(it, k) < 10 }
    }
    /** Whether the watch passes a kind of night data at all. */
    fun watchSends(kind: String, field: String): Boolean {
        if (truthy(meta.m("fresh").m("k")[kind])) return true
        return sec("wx").any { (d, x) -> (x as J)[field] != null && gap(d, today) < 30 }
    }

    // ---------- recovery: one verdict for the day ----------
    val hrv: Hrv by lazy {
        Hrv(sec("hrv").mapNotNull { (k, v) -> (v as J).let { x -> val r = x.d("rmssd"); val h = x.d("hr"); if (r != null && h != null) k to Hrv.Check(r, h) else null } }.toMap(),
            sec("wx").mapValues { (_, v) -> (v as J).filterValues { it is Double }.mapValues { it.value as Double } })
    }
    data class Why(val w: Double, val text: String, val kind: String)
    data class Ready(val level: String, val why: List<Why>, val V: Hrv.State, val R: RhrTrend, val WH: Hrv.Night, val BR: Hrv.Night, val strap: Boolean, val week: Boolean, val night: Boolean)
    data class OwnRef(val n: Int, val word: String? = null)
    /** A value against your own history: below, within or above the mean ± half an SD, once there are 7 (analysis.js ownRef). */
    fun ownRef(v: Double?, hist: List<Double>): OwnRef {
        val h = hist.filter { it.isFinite() }
        if (v == null || h.size < 7) return OwnRef(h.size)
        val m = mean(h)!!; val s = Stats.sd(h) ?: 0.0; val swc = 0.5 * s
        return OwnRef(h.size, if (v < m - swc) "below" else if (v > m + swc) "above" else "within")
    }
    fun readiness(k: String = today): Ready = cached("R$k") {
        val V = hrv.state(k); val Rt = rhrTrend(k); val sl = sleepOn(k); val why = ArrayList<Why>(); val RANGE = R.range
        fun r(x: Double) = jsStr(round(x))
        fun t1(x: Double) = jsStr(r1(x))
        if (V.state == "low") why.add(Why(3.0, "HRV 7-day average ${r(V.roll!!)} ms, below $RANGE of ${r(V.lo!!)}–${r(V.hi!!)}" + when {
            V.hrDelta == null -> ""
            V.hrDelta >= 3 -> ", with morning heart rate ${signed(V.hrDelta)} bpm: the usual pattern of fatigue, illness, short sleep or alcohol"
            else -> "; morning heart rate is not raised (${signed(V.hrDelta)} bpm), so this is the weaker pattern"
        }, "hrv"))
        else if (V.day == "low") {
            val hist = sec("hrv").keys.filter { it < k }.sorted().takeLast(30).map { (sec("hrv")[it] as J).d("hr") ?: Double.NaN }
            val H = ownRef(V.now!!.hr, hist)
            if (H.word == "above") why.add(Why(3.0, "This morning's HRV ${t1(V.now.rmssd)} ms is below $RANGE with heart rate up (${r(V.now.hr)} bpm): the clearest single-morning sign of strain", "hrv"))
            else why.add(Why(1.0, "This morning's HRV ${t1(V.now.rmssd)} ms is below $RANGE; the weekly average is still inside it", "hrv"))
        }
        if (Rt.delta != null && Rt.delta >= 5) why.add(Why(2.0, "Resting heart rate ${signed(Rt.delta)} bpm above the previous three weeks", "rhr"))
        else if (Rt.delta != null && Rt.delta >= 3) why.add(Why(1.0, "Resting heart rate ${signed(Rt.delta)} bpm above the previous three weeks", "rhr"))
        if (sl != null && sl < SHORT_NIGHT) why.add(Why(1.0, "${t1(sl)} h of sleep last night", "sleep"))
        else { val n3 = range(3, k).mapNotNull(::sleepOn); if (n3.size == 3 && mean(n3)!! < R.ok["sleepAvg"]!!) why.add(Why(1.0, "${t1(mean(n3)!!)} h of sleep a night over the last three", "sleep")) }
        val sx = sec("sleepx")[k]; val sh = sleepStats(28, Days.shift(k, -1)); val shr = sleepHrOn(k)
        if (shr != null && shr != 0.0 && sh.hr != null && sh.hr != 0.0 && shr - sh.hr >= 4) why.add(Why(1.0, "Sleeping heart rate ${r(shr)}, ${r(shr - sh.hr)} above your 4-week average", "rhr"))
        val WH = hrv.nightly("hv", k, true); val BR = hrv.nightly("br", k)
        if (V.state == null && WH.state == "low") {
            val back = WH.z != null && WH.z >= 0 // last night back at your usual or better: the week is turning, so only a nudge
            why.add(Why(if (back) 1.0 else 2.0, "The watch's overnight HRV, 7-day average ${r(WH.roll!!)} ms, is below its own range of ${r(WH.lo!!)}–${r(WH.hi!!)}${if (back) ", but last night was back to ${r(WH.now!!)}" else ""}", "night"))
        }
        else if (V.now == null && WH.z != null && WH.z <= -1.5) why.add(Why(1.0, "No morning check today, and the watch's overnight HRV last night (${r(WH.now!!)} ms) is well below its usual ${r(WH.base!!)}", "night"))
        if (BR.now != null && BR.base != null && BR.now - BR.base >= maxOf(1.0, 2 * BR.sd!!)) why.add(Why(1.0, "Breathing rate in sleep ${t1(BR.now)} a minute, ${t1(BR.now - BR.base)} above your usual ${t1(BR.base)}", "night"))
        val SK = skinDev(k)
        if (SK?.up == true) why.add(Why(1.0, "Skin temperature in sleep ${signed(SK.dev!!, 1)} °C from your usual", "night"))
        val score = why.sumOf { it.w }; val known = V.state != null || WH.state != null || Rt.delta != null
        val level = if (!known) "unknown" else if (score >= 3) "easy" else if (score >= 1) "care" else "go"
        Ready(level, why.sortedByDescending { it.w }, V, Rt, WH, BR, V.now != null, V.state != null, sl != null || truthy(sx) || truthy(sec("wx")[k]))
    }

    // ---------- skin temperature in sleep ----------
    data class Skin(val v: Double, val need: Int? = null, val m: Double? = null, val s: Double? = null, val dev: Double? = null, val up: Boolean? = null)
    fun skinOn(d: String, f: String?): Double? {
        val x = sec("wx")[d] as? J ?: return null
        val v = x.d(f ?: return null) ?: return null
        return if ((x.d("skc") ?: 0.0) >= 2 && nightWorn(d) != false) v else null
    }
    fun skinDev(d: String, ref: String = Days.shift(d, -1)): Skin? = cached("SK$d$ref") {
        val x = sec("wx").m(d)
        val f = if (x["sk"] != null) "sk" else if (x["skd"] != null) "skd" else null
        val v = skinOn(d, f) ?: return@cached null
        val base = range(28, Days.shift(ref, -7)).mapNotNull { skinOn(it, f) }
        if (base.size < 14) return@cached Skin(v, need = 14 - base.size)
        val m = mean(base)!!; val s = Stats.sd(base)!!; val dev = v - m
        Skin(v, m = m, s = s, dev = dev, up = dev >= maxOf(0.5, 1.5 * s))
    }

    // ---------- early illness ----------
    data class Base(val m: Double, val s: Double, val n: Int)
    private fun illBase(vals: List<Double>) = if (vals.size < 14) null else Base(mean(vals)!!, Stats.sd(vals)!!, vals.size)
    data class IllRhr(val v: Double, val src: String, val need: Int? = null, val m: Double? = null, val s: Double? = null, val up: Boolean? = null)
    fun illRhr(d: String, ref: String): IllRhr? {
        val r = restingHR(d) ?: return null
        val same = range(28, Days.shift(ref, -7)).mapNotNull { restingHR(it) }.filter { it.src == r.src }
        val B = illBase(same.map { it.v }) ?: return IllRhr(r.v, r.src, need = 14 - same.size)
        return IllRhr(r.v, r.src, m = B.m, s = B.s, up = r.v - B.m >= maxOf(3.0, 1.5 * B.s))
    }
    data class IllHrv(val need: Int? = null, val none: Boolean? = null, val v: Double? = null, val src: String? = null, val lo: Double? = null, val hi: Double? = null, val low: Boolean? = null)
    fun illHrv(d: String, ref: String): IllHrv {
        val base = range(28, Days.shift(ref, -7)); val hv = sec("hrv"); val wx = sec("wx")
        val watchOk = { x: String -> wx.m(x)["hv"] != null && nightWorn(x) != false }
        val strap = illBase(base.filter { hv[it] != null }.map { Math.log((hv[it] as J).d("rmssd")!!) })?.let { B -> (hv[d] as? J)?.let { Triple(it.d("rmssd")!!, B, "strap") } }
        val got = strap ?: illBase(base.filter(watchOk).map { Math.log(wx.m(it).d("hv")!!) })?.let { B -> if (watchOk(d)) Triple(wx.m(d).d("hv")!!, B, "watch") else null }
        if (got == null) {
            val have = maxOf(base.count { hv[it] != null }, base.count(watchOk))
            return IllHrv(need = maxOf(0, 14 - have), none = hv[d] == null && !watchOk(d))
        }
        val (v, B, src) = got
        return IllHrv(v = v, src = src, lo = Math.exp(B.m - B.s), hi = Math.exp(B.m + B.s), low = Math.log(v) < B.m - B.s)
    }
    data class IllNight(val k: String, val rhr: IllRhr?, val hrv: IllHrv, val skin: Skin?)
    data class Illness(val on: Boolean, val nights: List<IllNight>, val missing: List<String>, val ready: Boolean, val skinUp: Boolean)
    /** Resting heart rate up and HRV down on both of the last two nights, each against your own baseline. */
    fun illness(k: String = today): Illness = cached("ILL$k") {
        val ref = Days.shift(k, -1)
        val nights = listOf(ref, k).map { IllNight(it, illRhr(it, ref), illHrv(it, ref), skinDev(it, ref)) }
        val missing = LinkedHashSet<String>()
        for (n in nights) {
            val whenSaid = if (n.k == k) "last night" else "the night before"
            if (n.rhr == null) missing.add("no resting heart rate for $whenSaid")
            else if (n.rhr.need != null && n.rhr.need != 0) missing.add("resting heart rate needs ${plural(n.rhr.need, "more day")} of baseline")
            if (n.hrv.need != null) missing.add(if (n.hrv.need != 0) "HRV needs ${plural(n.hrv.need, "more night")} of baseline" else "no HRV for $whenSaid")
        }
        val ready = missing.isEmpty()
        Illness(ready && nights.all { it.rhr!!.up == true && it.hrv.low == true }, nights, missing.toList(), ready, nights.all { it.skin?.up == true })
    }

    // ---------- low blood oxygen in sleep ----------
    data class O2Night(val k: String, val v: Double, val n: Double, val lo: Double?)
    data class O2(val nights: List<O2Night>, val low: List<O2Night>, val left: List<List<String>>, val ready: Boolean, val need: Int, val on: Boolean)
    fun spo2Nights(k: String = today): O2 = cached("O2$k") {
        val nights = ArrayList<O2Night>(); val left = ArrayList<List<String>>()
        for (d in range(14, k)) {
            val x = sec("wx")[d] as? J ?: continue
            val v = x.d("o2n") ?: continue
            val c = x.d("o2c") ?: 0.0
            if (c < 3) left.add(listOf(d, plural(c.toInt(), "reading")))
            else if (nightWorn(d) == false) left.add(listOf(d, "watch off during the night"))
            else nights.add(O2Night(d, v, c, x.d("o2l")))
        }
        val low = nights.filter { it.v < 92 }; val ready = nights.size >= 5
        O2(nights, low, left, ready, maxOf(0, 5 - nights.size), ready && low.size >= 3)
    }

    // ---------- sources: which app is the watch, and where each day's steps come from ----------
    private val PLAIN_NAME = Regex("^[A-Za-z][A-Za-z ]{1,19}$")
    fun appLabel(x: String?): String {
        if (x.isNullOrEmpty()) return "another app"
        R.appNames[x]?.let { return it }
        if (srcKey(x) == THIS_PHONE) return THIS_PHONE
        return if (PLAIN_NAME.matches(x)) x else "another app"
    }
    private fun topOf(n: Map<String, Int>) = n.keys.sortedByDescending { n[it] }.firstOrNull()
    /** The watch you wear: the app that supplies your sleep and heart rate, else your watch workouts, else the one named. */
    fun wornWatch(): String? = cached("wornWatch") {
        val F = meta.m("fresh"); val n = LinkedHashMap<String, Int>()
        for (kd in R.wornKinds) { val a = appLabel(F.m("k").m(kd)["src"] as? String); if (R.watchApps.contains(a)) n[a] = (n[a] ?: 0) + 1 }
        topOf(n)?.let { return@cached it }
        val ex = LinkedHashMap<String, Int>()
        for (k in range(60)) for (e in sec("ex").list(k)) { val a = appLabel(e["src"] as? String); if (R.watchApps.contains(a)) ex[a] = (ex[a] ?: 0) + 1 }
        topOf(ex)?.let { return@cached it }
        val w = appLabel(F["watch"] as? String)
        if (R.watchApps.contains(w)) w else null
    }
    /** Every app that passed data, in friendly names, the watch first. */
    fun dataApps(): List<String> {
        val w = wornWatch(); val names = ((meta.m("fresh")["apps"] as? List<Any?>) ?: emptyList()).map { appLabel(it as? String) }.distinct()
        return if (w != null) listOf(w) + names.filter { it != w } else names
    }
    /** The sources that gave steps on any of the last 90 days, most days first. */
    fun stepSources(): List<String> {
        val n = LinkedHashMap<String, Int>()
        for (k in range(90)) for (a in sec("stb").m(k).keys) n[a] = (n[a] ?: 0) + 1
        return n.keys.sortedByDescending { n[it] }
    }
    /** The day's steps from its sources: the one you chose, else the watch you wear, else the most any one counted. */
    fun stepPick(k: String, by: J? = sec("stb")[k] as? J, fallback: Double? = null): Double? {
        if (by == null || by.isEmpty()) return fallback
        val pref = settings["stepSrc"] as? String
        if (!pref.isNullOrEmpty() && pref != "auto" && by[pref] != null) return by.d(pref)
        val w = wornWatch(); val order = by.keys.sortedByDescending { by.d(it) }
        val first = if (w != null && by[w] != null) w else order[0]
        if (stepsLow(k, by.d(first)) != null) order.firstOrNull { stepsLow(k, by.d(it)) == null }?.let { return by.d(it) }
        // Another source with many more steps saw walks the watch missed (model.js STEP_MISS).
        val top = by.d(order[0])!!; val own = by.d(first)!!
        return if (top >= 1.5 * own && top - own >= 1000) top else own
    }
    /** After the choice changes: every synced day takes its steps from the chosen source again. Typed days stand. */
    fun stepsRepick(): Int {
        var n = 0; val steps = S["steps"] as MutableMap<String, Any?>
        for (k in sec("stb").keys.toList()) {
            if (truthy(sec("manual").m("steps")[k]) || truthy(sec("gone").m("steps")[k])) continue
            val v = stepPick(k)
            if (v != null && v != steps[k]) { steps[k] = v; n++ }
        }
        return n
    }
    /** Days and nights left out for wear in a run of days, in words. */
    fun wearNote(days: List<String>, nights: Boolean = false): String {
        val d = days.count { sec("steps")[it] != null && stepsOn(it) == null }
        val n = if (nights) days.count { sec("sleep")[it] != null && sleepOn(it) == null } else 0
        return listOf(if (d > 0) "${plural(d, "day")} left out: watch worn under $WEAR_H h" else "", if (n > 0) "${plural(n, "night")} left out: watch off during it" else "")
            .filter { it.isNotEmpty() }.joinToString("; ")
    }
    /** The heart rate the watch saw during a lifting day's session. */
    fun liftHr(k: String): Session? {
        val ss = sessions(k).filter { it.src == "watch" && it.strength == true && it.noHr != true }
        val L = sec("lifts")[k] as? J; val t0 = L?.d("t0")
        val near = if (t0 != null && t0 != 0.0) ss.firstOrNull { overlap(it.t!!, it.t + it.dur * 1000, t0, L.d("t1")?.takeIf { v -> v != 0.0 } ?: (t0 + 36e5)) > 0 } else null
        return near ?: ss.firstOrNull { it.og == true } ?: ss.firstOrNull()
    }

    // ---------- body: where the trend is heading ----------
    data class Goal(val label: String, val kg: Double, val togo: Double, val weeks: Double?, val date: String?, val early: String?, val late: String?, val open: Boolean)
    data class Projection(val perKg: Double?, val n: Int, val rate: Double?, val waistNow: Double?, val cut: Double, val items: List<Goal>)
    fun projection(): Projection = cached("P") {
        val p = profile; val T = targets(); val L = T.live; val cut = if (p["sex"] == "m") 90.0 else 80.0
        val waist = sec("waist")
        val pts = listOf(p.d("w0")!! to (p.d("waist0") ?: Double.NaN)) + waist.keys.sorted().mapNotNull { k -> weight.trendOn(k)?.let { it to waist.d(k)!! } }
        val spread = pts.maxOf { it.first } - pts.minOf { it.first }
        val fit = if (pts.size >= 3 && spread >= 2) Stats.linfit(pts) else null
        val perKg = fit?.m?.takeIf { it > 0.2 && it < 3 }
        val waistNow = waist.keys.maxOrNull()?.let { waist.d(it) }
        val rate = L.slope?.let { it * 7 }
        val h2 = (p.d("h")!! / 100).let { it * it }; val goals = ArrayList<Pair<String, Double>>()
        val next = floor(L.wt / 5) * 5; if (L.wt - next >= 0.5) goals.add("${jsStr(next)} kg" to next)
        if (perKg != null && waistNow != null && waistNow > cut) goals.add("Waist ${jsStr(cut)} cm" to L.wt - (waistNow - cut) / perKg)
        for (b in listOf(25.0, 23.0)) if (L.bmi > b) goals.add("BMI ${jsStr(b)}" to b * h2)
        val CI = weight.slopeCI
        val items = goals.filter { it.second < L.wt }.sortedByDescending { it.second }.take(3).map { (label, kg) ->
            val weeks = if (rate != null && rate < -0.05) (L.wt - kg) / -rate else null
            val wFast = if (CI != null && CI.lo < -0.05 / 7) (L.wt - kg) / (-CI.lo * 7) else null
            val wSlow = if (CI != null && CI.hi < -0.05 / 7) (L.wt - kg) / (-CI.hi * 7) else null
            val at = { w: Double? -> if (w != null && w < 260) Days.shift(today, round(w * 7).toInt()) else null }
            Goal(label, kg, L.wt - kg, weeks, at(weeks), if (weeks != null) at(wFast) else null, if (weeks != null) at(wSlow) else null, weeks != null && wSlow == null)
        }
        Projection(perKg, pts.size, rate, waistNow, cut, items)
    }
}
