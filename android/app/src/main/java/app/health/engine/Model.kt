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
class Model(val S: MJ, val today: String, private val nowMs: Long, private val minute: Int) {
    companion object {
        const val DAY = 864e5
        const val WEAR_H = 10
        const val WEAR_WEEK = 4
        const val NONWEAR_BINS = 12
        const val TARGET_STEP = 150.0
        const val BURN_FOLLOW_DAYS = 14
        const val BURN_FOLLOW_SD = 200.0
        const val PM_DAY_KCAL = 10000.0
        const val LINE_N = 6
        const val LINE_SPAN = 30.0
        val MAIN_MEALS = listOf("breakfast", "lunch", "dinner")
        val STEP_RATE = mapOf("Walk" to 50.0, "Hike" to 50.0, "Run" to 120.0)
        val STRENGTH = Regex("strength|weight|lift|calisthenics|crossfit", RegexOption.IGNORE_CASE)
        val CALM = Regex("yoga|stretch|breath|pilates|meditat", RegexOption.IGNORE_CASE)

        // The step target that grows with you (model.js STEP).
        const val STEP_MIN = 1000.0
        const val STEP_CEIL = 10000.0
        const val STEP_GROW = 0.125
        const val STEP_DAYS = 14
        const val STEP_MOST = 0.6
        const val STEP_NEED = 7
        const val STEP_ENOUGH = 10

        /** Math.round, as a Double. */
        fun round(x: Double): Double = Math.round(x).toDouble()
        /** A number as JavaScript writes it in a string, for the values the web engine joins into text. */
        fun jsStr(v: Any?): String = when (v) {
            null -> "null"
            is Double -> if (v == floor(v) && abs(v) < 1e21) v.toLong().toString() else v.toString()
            else -> v.toString()
        }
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
    private fun <T> cached(key: String, fn: () -> T): T {
        if (memo.containsKey(key)) return memo[key] as T
        val v = fn(); memo[key] = v; return v
    }
    /** After the state changes: every figure is worked out again (store.js save, without the write). */
    fun changed() { Store.hold(S); memo.clear() }

    // ---------- reading the state ----------
    private fun sec(name: String): J = (S[name] as? J) ?: emptyMap()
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
    private fun food(k: String): List<J>? = sec("food")[k] as? List<J>
    /** Totals for a day or one meal; carbs and fat only over entries that know both, kn the energy those cover. */
    fun totals(k: String, meal: String? = null): Tot = cached("TT$k${meal ?: ""}") {
        var kc = 0.0; var p = 0.0; var fb = 0.0; var c = 0.0; var ft = 0.0; var kn = 0.0; var n = 0
        for (e in food(k) ?: emptyList()) if (meal == null || e["m"] == meal) {
            val q = e.d("q")!!
            kc += e.d("k")!! * q; p += e.d("p")!! * q; fb += e.d("fb")!! * q; n++
            val ec = e.d("c"); val ef = e.d("ft")
            if (ec != null && ef != null) { c += ec * q; ft += ef * q; kn += e.d("k")!! * q }
        }
        Tot(kc, p, fb, c, ft, kn, n)
    }
    fun mealLogged(k: String, m: String) = (food(k) ?: emptyList()).any { it["m"] == m }
    fun mealSkipped(k: String, m: String) = (sec("skip")[k] as? List<*>)?.contains(m) == true
    fun mainMeals(k: String) = MAIN_MEALS.count { mealLogged(k, it) }
    /** Main meals neither logged nor marked skipped: missing, not zero. */
    fun mealsMissing(k: String) = MAIN_MEALS.filter { !mealLogged(k, it) && !mealSkipped(k, it) }
    /** The main meals you usually eat: logged on half the days with food within four weeks either side, once there are 5. */
    fun usualMeals(k: String): List<String> = cached("UM$k") {
        val ds = range(57, Days.shift(k, 28)).filter { it != k && it <= today && food(it) != null }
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
        return if (validDay(k) != false && stepsLow(k) == null) v else null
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
    data class StepPlan(val mode: String, val t: Double, val base: Double?, val med: Double?, val at: String? = null, val next: String? = null, val last: J? = null, val hasLast: Boolean = false)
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
        val full = range(21).filter { food(it) != null && isComplete(it) }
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
        if (t != null && t["sig"] == sig && (t["at"] as String) >= weekStart()) return false
        val L = liveTargets(); val same = t != null && t["sig"] == sig
        val tk = t?.d("k")
        val k = if (same) round(clamp(L.live, tk!! - TARGET_STEP, tk + TARGET_STEP) / 50) * 50 else L.live
        meta["tgt"] = MJ().apply { put("k", k); put("p", L.liveProtein); put("at", today); put("sig", sig); put("d", round(L.tdee)) }
        if (same && k != tk) {
            val td = t!!.d("d"); val dBurn = if (td != null) L.tdee - td else 0.0
            val burn = L.trust > 0 && sign(dBurn) == sign(k - tk!!) && abs(dBurn) >= 25
            meta["tnote"] = MJ().apply { put("from", tk); put("to", k); put("at", today); put("why", if (burn) "burn" else "steps"); put("capped", abs(L.live - tk!!) > TARGET_STEP); put("seen", false) }
        }
        changed()
        return true
    }
    data class Targets(val live: Live, val kcal: Double, val protein: Double, val locked: Boolean, val next: String, val fibre: Double)
    fun targets(): Targets = cached("T") {
        val L = liveTargets(); val t = meta["tgt"] as? J; val locked = t != null && t["sig"] == targetSig()
        val kcal = if (locked) t!!.d("k")!! else L.live; val protein = if (locked) t!!.d("p")!! else L.liveProtein
        Targets(L, kcal, protein, locked, Days.shift(weekStart(), 7), maxOf(30.0, round(15 * kcal / 1000)))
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

    // ---------- the step target that grows with you ----------
    fun stepMedian(): Double? {
        val v = stepRun(range(28, Days.shift(today, -1))).vals
        return if (v.size >= STEP_NEED) Stats.median(v) else null
    }
    private fun stepStart(med: Double) = clamp(round(med / 100) * 100, STEP_MIN, STEP_CEIL)
    fun stepPlan(fallback: Double): StepPlan {
        val s = settings; val st = meta["stp"] as? J; val med = stepMedian()
        val fixed = s.d("stepFixed")
        if (s["stepMode"] == "fixed" && fixed != null && fixed != 0.0) return StepPlan("fixed", fixed, st?.d("base"), med)
        if (st != null) return StepPlan("auto", st.d("t")!!, st.d("base"), med, st["at"] as String, Days.shift(st["at"] as String, STEP_DAYS), st["last"] as? J, true)
        if (med == null) return StepPlan("start", fallback, null, med)
        val b = stepStart(med)
        return StepPlan("auto", b, b, med, today, Days.shift(today, STEP_DAYS), null, true)
    }
    /** Starts the plan, and at the end of each fortnight raises the target or holds it. Run on every draw. */
    fun settleSteps(): Boolean {
        val st = meta["stp"] as? J
        if (st == null) {
            val med = stepMedian() ?: return false
            val b = stepStart(med)
            meta["stp"] = MJ().apply { put("t", b); put("base", b); put("at", today); put("last", null) }
            changed(); return true
        }
        val at = st["at"] as String
        if (gap(at, today) < STEP_DAYS) return false
        val t0 = st.d("t")!!; val base = st.d("base")!!
        val days = range(gap(at, today).toInt(), Days.shift(today, -1)).mapNotNull(::stepsOn); val hit = days.count { it >= t0 }
        val met = days.size >= STEP_ENOUGH && hit.toDouble() / days.size >= STEP_MOST; val raise = met && t0 < STEP_CEIL
        val t = if (raise) minOf(STEP_CEIL, maxOf(t0 + 100, round(t0 * (1 + STEP_GROW) / 100) * 100)) else t0
        meta["stp"] = MJ().apply {
            put("t", maxOf(t, base)); put("base", base); put("at", today)
            put("last", MJ().apply { put("from", t0); put("hit", hit.toDouble()); put("of", days.size.toDouble()); put("raised", raise); put("at", today) })
        }
        changed(); return true
    }
}
