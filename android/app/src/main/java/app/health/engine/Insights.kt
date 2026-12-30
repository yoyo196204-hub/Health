@file:Suppress("UNCHECKED_CAST")

package app.health.engine

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.math.abs
import kotlin.math.atanh
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sign
import kotlin.math.sqrt
import kotlin.math.tanh

/**
 * What your own data says about you (insights.js): links between one thing and another, what moves your HRV, the
 * regularity of your sleep, recovery as one number, today's three figures for the Today card and the widget, and the
 * patterns in how you eat. Every rule is the web engine's, ported as it stands; ParityTest compares the two.
 *
 * [zone] is the phone's time zone, for the clock time of a logged meal (the web engine reads it in the page's zone).
 */
class Insights(val M: Model, val zone: ZoneId = ZoneId.systemDefault()) {
    companion object {
        const val LINK_MIN = 14
        const val DRV_MIN = 8
        const val REC_MIN = 2
        const val DATA_MIN = 7

        // ---------- small statistics ----------
        /** Two-sided 97.5% point of Student's t (Cornish–Fisher around the normal). */
        fun t975(df: Double): Double {
            val z = 1.959964; val d = max(1.0, df)
            return z + (z * z * z + z) / (4 * d) + (5 * Math.pow(z, 5.0) + 16 * z * z * z + 3 * z) / (96 * d * d) +
                (3 * Math.pow(z, 7.0) + 19 * Math.pow(z, 5.0) + 17 * z * z * z - 15 * z) / (384 * d * d * d)
        }
        /** Standard normal CDF (Abramowitz–Stegun 7.1.26). */
        fun phi(x: Double): Double {
            val t = 1 / (1 + 0.3275911 * abs(x) / sqrt(2.0))
            val y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-x * x / 2)
            return 0.5 * (1 + (if (x < 0) -y else y))
        }
        private fun dayNo(k: String) = LocalDate.parse(k).toEpochDay()
        /** A day-keyed series as its deviation from its own centred running mean (±[half] days, 5 values at least). */
        fun detrend(map: Map<String, Double>, half: Int = 7): Map<String, Double> {
            val ks = map.keys.sorted(); val d = ks.map(::dayNo); val v = ks.map { map[it]!! }; val out = LinkedHashMap<String, Double>()
            var a = 0; var b = 0; var sum = 0.0
            for (i in ks.indices) {
                while (b < ks.size && d[b] <= d[i] + half) sum += v[b++]
                while (d[a] < d[i] - half) sum -= v[a++]
                if (b - a >= 5) out[ks[i]] = v[i] - sum / (b - a)
            }
            return out
        }
        /** Lag-1 autocorrelation from consecutive days that both have a value. */
        fun lag1(map: Map<String, Double>): Double {
            val ks = map.keys.sorted(); val m = Stats.mean(ks.map { map[it]!! }) ?: return 0.0
            val pr = ArrayList<Pair<Double, Double>>()
            for (k in ks) { val n = map[Days.shift(k, 1)]; if (n != null) pr.add((map[k]!! - m) to (n - m)) }
            if (pr.size < 6) return 0.0
            val v = ks.fold(0.0) { a, k -> a + (map[k]!! - m) * (map[k]!! - m) } / ks.size
            return if (v != 0.0) Stats.clamp(pr.fold(0.0) { a, (x, y) -> a + x * y } / pr.size / v, -0.9, 0.9) else 0.0
        }
        data class Assoc(val n: Int, val neff: Double? = null, val r: Double = 0.0, val rlo: Double = 0.0, val rhi: Double = 0.0,
                         val b: Double = 0.0, val lo: Double = 0.0, val hi: Double = 0.0, val sdx: Double = 0.0)
        /** x and y are { day: value }, matched on the same key (the lag is built into the series). */
        fun assoc(X: Map<String, Double>, Y: Map<String, Double>): Assoc {
            val dx = detrend(X); val dy = detrend(Y); val ks = dx.keys.filter { dy[it] != null }.sorted(); val n = ks.size
            if (n < 6) return Assoc(n)
            val xs = ks.map { dx[it]!! }; val ys = ks.map { dy[it]!! }; val mx = Stats.mean(xs)!!; val my = Stats.mean(ys)!!
            var sxx = 0.0; var syy = 0.0; var sxy = 0.0
            for (i in 0 until n) { sxx += (xs[i] - mx) * (xs[i] - mx); syy += (ys[i] - my) * (ys[i] - my); sxy += (xs[i] - mx) * (ys[i] - my) }
            if (sxx == 0.0 || syy == 0.0) return Assoc(n)
            val r = sxy / sqrt(sxx * syy); val b = sxy / sxx
            fun sub(o: List<Double>) = ks.indices.associate { ks[it] to o[it] }
            val ax = lag1(sub(xs)); val ay = lag1(sub(ys))
            val neff = Stats.clamp(n * (1 - ax * ay) / (1 + ax * ay), 4.0, n.toDouble())
            var res = 0.0
            for (i in ys.indices) { val e = ys[i] - my - b * (xs[i] - mx); res += e * e }
            val se = sqrt(res / max(1, n - 2) / sxx) * sqrt((n - 2) / max(1.0, neff - 2)); val tc = t975(neff - 2)
            val z = atanh(Stats.clamp(r, -0.999, 0.999)); val zs = 1 / sqrt(max(1.0, neff - 3))
            return Assoc(n, neff, r, tanh(z - 1.96 * zs), tanh(z + 1.96 * zs), b, b - tc * se, b + tc * se, sqrt(sxx / n))
        }
        /** ln Γ (Lanczos, as in Numerical Recipes). */
        fun lnGamma(x: Double): Double {
            val c = doubleArrayOf(76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5)
            var y = x; var t = x + 5.5; t -= (x + 0.5) * ln(t); var ser = 1.000000000190015
            for (v in c) ser += v / ++y
            return -t + ln(2.5066282746310005 * ser / x)
        }
        /** The regularised incomplete beta function (Numerical Recipes' continued fraction). */
        fun betaI(a: Double, b: Double, x: Double): Double {
            if (x <= 0) return 0.0; if (x >= 1) return 1.0
            val bt = exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * ln(x) + b * ln(1 - x))
            fun tiny(v: Double) = if (abs(v) < 1e-30) 1e-30 else v
            fun cf(a: Double, b: Double, x: Double): Double {
                var c = 1.0; var d = 1 / tiny(1 - (a + b) * x / (a + 1)); var h = d
                for (m in 1..200) {
                    val m2 = 2.0 * m
                    var aa = m * (b - m) * x / ((a + m2 - 1) * (a + m2))
                    d = 1 / tiny(1 + aa * d); c = tiny(1 + aa / c); h *= d * c
                    aa = -(a + m) * (a + b + m) * x / ((a + m2) * (a + m2 + 1))
                    d = 1 / tiny(1 + aa * d); c = tiny(1 + aa / c)
                    val del = d * c; h *= del; if (abs(del - 1) < 3e-12) break
                }
                return h
            }
            return if (x < (a + 1) / (a + b + 2)) bt * cf(a, b, x) / a else 1 - bt * cf(b, a, 1 - x) / b
        }
        /** Two-sided p from Student's t. */
        fun tP2(t: Double, df: Double) = betaI(df / 2, 0.5, df / (df + t * t))
        /** Benjamini–Hochberg adjusted p-values (q), in the order given. */
        fun bhAdjust(ps: List<Double>): List<Double> {
            val m = ps.size; val idx = ps.indices.sortedBy { ps[it] }; val q = DoubleArray(m)
            var lo = 1.0
            for (j in m - 1 downTo 0) { lo = min(lo, ps[idx[j]] * m / (j + 1)); q[idx[j]] = lo }
            return q.toList()
        }
        /** lib.js varied: at least [min] different values (on a grid of [step] when given). */
        fun varied(vals: List<Double>, min: Int = 3, step: Double = 0.0) = vals.map { if (step != 0.0) Math.round(it / step).toDouble() else it }.toSet().size >= min
        /** "07:30" from minutes after midnight (lib.js hm). */
        fun hm(min: Double): String { val m = ((Math.round(min) % 1440) + 1440) % 1440; return "%02d:%02d".format(m / 60, m % 60) }
    }

    private val S get() = M.S
    private fun sec(n: String) = M.sec(n)
    private fun J.m(k: String): J = (this[k] as? J) ?: emptyMap()
    private fun J.d(k: String): Double? = this[k] as? Double
    private fun shift(k: String, n: Int) = Days.shift(k, n)
    private fun range(n: Int, end: String = M.today) = Days.range(n, end)
    private fun gap(a: String, b: String) = Days.gap(a, b)
    private val R get() = Ref.get

    // ---------- the day's figures the links are made of ----------
    private fun has(name: String, k: String) = sec(name)[k] != null
    fun kcalOf(k: String): Double? = if (has("food", k) && M.isComplete(k)) M.totals(k).k else null
    fun lnHrv(k: String): Double? = sec("hrv").m(k).d("rmssd")?.let { ln(it) }
    fun setsOn(k: String): Double? {
        val l = sec("lifts")[k] as? J
        if (l != null) return l.m("ex").values.sumOf { x -> (x as List<List<Any?>>).count { s -> ((s.getOrNull(1) as? Double) ?: 0.0) > 0 } }.toDouble()
        return if (has("hrv", k) || M.sleepOn(k) != null) 0.0 else null
    }
    /** The clock time of the day's last logged food, in hours (after midnight counts as 24+). */
    fun lastMealHour(k: String): Double? {
        val ts = ((sec("food")[k] as? List<J>) ?: emptyList()).mapNotNull { it.d("t") }.filter { it != 0.0 }
        if (ts.size < 2 || !M.isComplete(k)) return null
        val t = Instant.ofEpochMilli(ts.max().toLong()).atZone(zone); val h = t.hour + t.minute / 60.0
        return if (t.toLocalDate().toString() == k) h else h + 24
    }
    fun onsetDev(k: String): Double? {
        val on = sec("sleepx").m(k).d("on") ?: return null
        val base = M.cached("ON$k") { range(28, shift(k, -1)).mapNotNull { sec("sleepx").m(it).d("on") } }
        return if (base.size >= 7) abs(on - Stats.median(base)!!) / 60 else null
    }
    private fun weightOn(k: String) = sec("weights").d(k)
    private fun carbsOn(k: String): Double? { val t = M.totals(k); return if (has("food", k) && M.isComplete(k) && t.kn >= 0.9 * t.k) t.c else null }

    // ---------- links ----------
    class Link(val id: String, val dom: List<String>, val x: String, val y: String, val per: Double, val xu: String, val fx: (String) -> Double?, val fy: (String) -> Double?,
               val pct: Boolean = false, val unit: String? = null, val dp: Int? = null, val scale: Double? = null, val exp: Int, val ev: String, val test: String)
    val links: List<Link> by lazy {
        val next = { f: (String) -> Double? -> { k: String -> f(shift(k, 1)) } }
        listOf(
            Link("sl-hrv", listOf("sleep", "heart"), "Sleep", "morning HRV", 1.0, "hour of sleep", M::sleepOn, ::lnHrv, pct = true, exp = 1, ev = "sleep",
                test = "Go to bed 45 minutes earlier for a week and watch the morning checks."),
            Link("reg-hrv", listOf("sleep", "heart"), "Bedtime off your usual", "morning HRV", 1.0, "hour off your usual bedtime", ::onsetDev, ::lnHrv, pct = true, exp = -1, ev = "regular",
                test = "Keep lights-out within 30 minutes of your usual for two weeks."),
            Link("sets-hrv", listOf("train", "heart"), "Hard sets", "next morning HRV", 10.0, "10 hard sets", ::setsOn, next(::lnHrv), pct = true, exp = -1, ev = "hrv",
                test = "Normal after hard sessions; a run of low mornings is the signal to look at, not one."),
            Link("sl-kcal", listOf("sleep", "food"), "Sleep", "calories eaten that day", 1.0, "hour of sleep", M::sleepOn, ::kcalOf, unit = "kcal", dp = 0, exp = -1, ev = "sleep",
                test = "Short sleep raises appetite; on short-sleep days, plan protein early."),
            Link("st-kcal", listOf("move", "food"), "Steps", "calories eaten", 2000.0, "2,000 steps", M::stepsOn, ::kcalOf, unit = "kcal", dp = 0, exp = 1, ev = "steps",
                test = "Some of the energy that walking burns comes back as appetite; the energy model counts both."),
            Link("kcal-wt", listOf("food", "body"), "Calories", "next morning’s weight", 500.0, "500 kcal", ::kcalOf, next(::weightOn), unit = "kg", dp = 2, exp = 1, ev = "trend",
                test = "Mostly food mass, glycogen and water, not fat: it is why the trend, not one weigh-in, is what counts."),
            Link("carb-wt", listOf("food", "body"), "Carbs", "next morning’s weight", 100.0, "100 g of carbs", ::carbsOn, next(::weightOn), unit = "kg", dp = 2, exp = 1, ev = "trend",
                test = "Each gram of stored glycogen holds about three of water: a carb-heavy day shows on the scale and leaves again."),
            Link("kcal-shr", listOf("food", "sleep"), "Calories", "heart rate asleep that night", 500.0, "500 kcal", ::kcalOf, next(M::sleepHrOn), unit = "bpm", dp = 1, exp = 1, ev = "rhr",
                test = "Digesting a big meal keeps the heart working; try the largest meal earlier on a few days."),
            Link("late-shr", listOf("food", "sleep"), "Last meal later", "heart rate asleep that night", 1.0, "hour later", ::lastMealHour, next(M::sleepHrOn), unit = "bpm", dp = 1, exp = 1, ev = "rhr",
                test = "Finish dinner three hours before bed on a few nights and compare the nights after."),
            Link("st-sl", listOf("move", "sleep"), "Steps", "sleep that night", 2000.0, "2,000 steps", M::stepsOn, next(M::sleepOn), unit = "min", scale = 60.0, dp = 0, exp = 1, ev = "steps",
                test = "Daytime activity helps sleep pressure build; a walk after dinner is an easy test."),
            Link("sl-st", listOf("sleep", "move"), "Sleep", "steps that day", 1.0, "hour of sleep", M::sleepOn, M::stepsOn, unit = "steps", dp = 0, exp = 1, ev = "sleep",
                test = "Tired days are quieter days; the burn model sees it in the steps."),
        )
    }
    fun seriesOf(fn: (String) -> Double?, days: List<String>): Map<String, Double> =
        LinkedHashMap<String, Double>().apply { for (k in days) { val v = fn(k); if (v != null && v.isFinite()) put(k, v) } }
    data class LinkRead(val L: Link, val n: Int, val status: String, val need: Int? = null, val A: Assoc? = null,
                        val eff: Double? = null, val elo: Double? = null, val ehi: Double? = null, val agrees: Boolean? = null)
    fun linkRead(L: Link, days: List<String> = range(120)): LinkRead {
        val A = assoc(seriesOf(L.fx, days), seriesOf(L.fy, days))
        if (A.n >= LINK_MIN && A.neff == null) return LinkRead(L, A.n, "flat")
        if (A.neff == null || A.n < LINK_MIN) return LinkRead(L, A.n, "need", need = LINK_MIN - A.n)
        val k = L.per * (L.scale ?: 1.0)
        fun conv(v: Double) = if (L.pct) (exp(v * L.per) - 1) * 100 else v * k
        val status = if (A.lo > 0 || A.hi < 0) "clear" else if (abs(A.r) >= 0.2) "hint" else "none"
        return LinkRead(L, A.n, status, A = A, eff = conv(A.b), elo = conv(A.lo), ehi = conv(A.hi), agrees = sign(A.b).toInt() == L.exp)
    }
    fun allLinks(): List<LinkRead> = M.cached("links2") { links.map { linkRead(it) } }

    // ---------- what moves your HRV ----------
    private fun tagOn(k: String, t: String): Boolean? = (sec("tags")[k] as? List<Any?>)?.contains(t)
    private fun sessionsVig(k: String) = M.sessions(k).sumOf { ((it.z.getOrNull(2) ?: 0.0) + (it.z.getOrNull(3) ?: 0.0)) / 60 }
    /** A hard day: 20 minutes or more of vigorous heart rate, or 15 sets or more. */
    private fun hardOn(k: String) = sessionsVig(k) >= 20 || (setsOn(k) ?: 0.0) >= 15
    data class Today(val kind: String, val t: String, val s: String)
    /** How hard cardio should be today (insights.js trainToday): hard only on a day recovery is at your usual. */
    fun trainToday(k: String = M.today): Today {
        val L = M.readiness(k).level; val bpm = Model.jsStr(M.hrProfile().zones[1]); val n = range(6, shift(k, -1)).count(::hardOn)
        fun easy(s: String) = Today("easy", "Easy cardio today", "Stay under $bpm bpm. $s")
        if (hardOn(k)) return Today("done", "Hard session done", "Keep the rest of today easy, and tomorrow too.")
        if (M.illness(k).on) return Today("rest", "Take it easy today", "Two nights look like an infection starting. A short walk is enough.")
        if (L == "easy") return easy("Recovery is well below your usual.")
        if (L == "care") return easy("Recovery is a little off your usual.")
        if (hardOn(shift(k, -1))) return easy("Yesterday was hard.")
        if (n >= 2) return easy("$n hard days this week already.")
        if (L == "unknown") return Today("feel", "Go by feel", "No recovery reading yet. Under $bpm bpm you can still talk.")
        return Today("hard", "A good day for hard cardio", "Spend some minutes over $bpm bpm. Recovery is at your usual.")
    }
    private fun dayKnown(k: String) = M.validDay(k) != false || has("lifts", k) || ((sec("cardio")[k] as? List<Any?>)?.isNotEmpty() ?: false)
    /** insights.js linesUp(): what the last two days hold that is known to move the heart signals, when one is off. */
    fun linesUp(k: String = M.today): String {
        val why = M.readiness(k).why
        if (why.none { it.kind != "sleep" }) return ""
        val prev = listOf(shift(k, -1), shift(k, -2)); val out = ArrayList<String>()
        fun tagged(t: String, ds: List<String>) = ds.any { tagOn(it, t) == true }
        if (tagged("ill", listOf(k, prev[0]))) out.add("feeling ill")
        prev.firstOrNull(::hardOn)?.let { out.add("a hard session on ${Facts.dateLabel(it)}") }
        val late = (listOf(k) + prev).maxOf { d ->
            val v = onsetDev(d); val on = sec("sleepx").m(d).d("on")
            if (v == null || on!! < Stats.median(range(28, shift(d, -1)).mapNotNull { sec("sleepx").m(it).d("on") })!!) 0.0 else v
        }
        if (late >= 1) out.add("a night begun ${Model.jsStr(Model.r1(late))} h late")
        if (tagged("alc", prev)) out.add("alcohol")
        if (tagged("str", prev)) out.add("a stressful day")
        if (out.isNotEmpty()) return "Lines up with ${out.take(2).joinToString(" and ")}."
        return if (prev.all(::dayKnown) && why.none { it.kind == "sleep" }) "Nothing you logged in the last two days explains it." else ""
    }
    private fun dayLoadOf(k: String) = M.sessions(k).sumOf { it.load.load ?: 0.0 }
    class Factor(val id: String, val x: String, val yes: String, val no: String, val test: String, val f: (String) -> Boolean?)
    fun hrvFactors(days: List<String>): List<Factor> {
        val prev = { k: String -> shift(k, -1) }
        val known = days.map(prev).filter(::dayKnown); val loads = known.map(::dayLoadOf).filter { it > 0 }.sorted()
        val top = if (loads.size >= 6) Stats.quantile(loads, 2.0 / 3) else null
        val st = days.mapNotNull { M.stepsOn(prev(it)) }; val stMed = if (st.size >= 16) Stats.median(st) else null
        return listOf(
            Factor("hard", "A hard session the day before", "after a hard session", "after other days",
                "Keep hard days as they are, but note the mornings after: if they stay low for two days, not one, space hard sessions further apart.") { k ->
                val d = prev(k); if (!dayKnown(d)) null else hardOn(d) },
            Factor("load", "Training load in your top third", "after your heaviest training days", "after lighter or rest days",
                "Alternate a week of your usual load with a week a third lighter, twice (ABAB), checking every morning.") { k ->
                val d = prev(k); if (top == null || !dayKnown(d)) null else dayLoadOf(d) >= top },
            Factor("late", "Dinner after 9 pm", "after a late dinner", "after an earlier one",
                "Finish dinner by 8 pm for one week, then back to usual for one, twice over (ABAB), and compare the mornings.") { k ->
                lastMealHour(prev(k))?.let { it >= 21 } },
            Factor("big", "A large dinner (40%+ of the day)", "after a large dinner", "after a smaller one",
                "Move 300 kcal from dinner to lunch for a week, then back, twice over (ABAB).") { k ->
                val d = prev(k); if (!has("food", d) || !M.isComplete(d)) null else { val t = M.totals(d).k; if (t > 0) M.totals(d, "dinner").k / t >= 0.4 else null } },
            Factor("sleep", "Under 7 hours of sleep", "after under 7 hours", "after 7 hours or more",
                "Go to bed 45 minutes earlier for a week, then as usual, twice over (ABAB).") { k -> M.sleepOn(k)?.let { it < 7 } },
            Factor("alc", "Alcohol the day before", "after a day with alcohol", "after days without",
                "No alcohol for two weeks, then as usual for two, twice over (ABAB), checking every morning.") { k -> tagOn(prev(k), "alc") },
            Factor("caf", "Caffeine after 2 pm the day before", "after late caffeine", "after none after 2 pm",
                "Last coffee or tea by 2 pm for a week, then as usual for a week, twice over (ABAB).") { k -> tagOn(prev(k), "caf") },
            Factor("str", "A stressful day before", "after a stressful day", "after calmer days",
                "Stress cannot be switched on and off, but its answer can: ten minutes of slow breathing (Lab › Breathe) on stressful evenings for a week, then not, twice over.") { k -> tagOn(prev(k), "str") },
            Factor("ill", "Feeling ill that day or the day before", "while ill", "while well",
                "Nothing to test: a low HRV while ill is expected. It shows how far illness moves yours, and it keeps ill mornings from being blamed on anything else.") { k ->
                val a = tagOn(k, "ill"); val b = tagOn(prev(k), "ill"); if (a == true || b == true) true else if (a == false && b == false) false else null },
            Factor("steps", "More steps than your usual", "after ${if (stMed != null && stMed != 0.0) Model.fmt(stMed) else "your median"}+ steps", "after fewer",
                "Add a 30-minute walk on alternate weeks, twice over (ABAB).") { k -> val v = M.stepsOn(prev(k)); if (v == null || stMed == null) null else v >= stMed },
        )
    }
    data class Driver(val F: Factor, val n1: Int, val n0: Int, val status: String, val d: Double? = null, val df: Double? = null, val se: Double? = null,
                      val p: Double? = null, val eff: Double? = null, val lo: Double? = null, val hi: Double? = null, var q: Double? = null, var holds: Boolean? = null)
    data class Drivers(val factors: List<Driver>, val tested: Int, val mornings: Int, val r: Double)
    fun hrvDrivers(end: String = M.today): Drivers = M.cached("HD$end") {
        val days = range(180, end); val Y = detrend(seriesOf(::lnHrv, days)); val ks = Y.keys.sorted()
        val r = max(0.0, lag1(Y)); val infl = sqrt((1 + r) / (1 - r))
        val F = hrvFactors(ks).map { f ->
            val y1 = ArrayList<Double>(); val y0 = ArrayList<Double>()
            for (k in ks) when (f.f(k)) { true -> y1.add(Y[k]!!); false -> y0.add(Y[k]!!); null -> {} }
            if (y1.size < DRV_MIN || y0.size < DRV_MIN) return@map Driver(f, y1.size, y0.size, "need")
            val s1 = Stats.sd(y1)!!; val s0 = Stats.sd(y0)!!
            val v1 = s1 * s1 / y1.size; val v0 = s0 * s0 / y0.size; val se = sqrt(v1 + v0) * infl; val d = Stats.mean(y1)!! - Stats.mean(y0)!!
            val df = max(2.0, (v1 + v0) * (v1 + v0) / (v1 * v1 / (y1.size - 1) + v0 * v0 / (y0.size - 1)) / (infl * infl))
            val tc = t975(df); fun pc(v: Double) = (exp(v) - 1) * 100
            Driver(f, y1.size, y0.size, "tested", d, df, se, if (se > 0) tP2(d / se, df) else 1.0, pc(d), pc(d - tc * se), pc(d + tc * se))
        }
        val tested = F.filter { it.status == "tested" }; val q = bhAdjust(tested.map { it.p!! })
        tested.forEachIndexed { i, f -> f.q = q[i]; f.holds = q[i] < 0.05 }
        Drivers(F, tested.size, ks.size, r)
    }

    // ---------- sleep regularity ----------
    /** A main sleep as minutes from its morning's midnight, [onset, wake], or null. */
    fun sleepWindow(k: String): Pair<Double, Double>? {
        val x = sec("sleepx")[k] as? J ?: return null
        val on = x.d("on") ?: return null
        if (M.nightWorn(k) == false && !truthy(sec("manual").m("sleep")[k])) return null
        val off = x.d("off")
        val len = if (off != null && off > on) off - on else {
            val bed = x.d("bed")
            if (bed != null && bed != 0.0) bed else {
                val parts = listOf("d", "l", "r", "w").map { x.d(it) }
                val sum = if (parts.any { it == null }) Double.NaN else parts.sumOf { it!! }
                if (!sum.isNaN() && sum != 0.0) sum else (sec("sleep").d(k) ?: 0.0) * 60
            }
        }
        return if (len >= 120) on to on + len else null
    }
    private fun truthy(v: Any?) = when (v) { null -> false; is Boolean -> v; is Double -> v != 0.0 && !v.isNaN(); is String -> v.isNotEmpty(); else -> true }
    data class Sri(val n: Int, val need: Int? = null, val v: Double? = null, val band: String? = null)
    fun sri(n: Int = 14, end: String = M.today): Sri = M.cached("SRI$n$end") {
        val vals = ArrayList<Double>()
        for (k in range(n, end)) {
            val a = sleepWindow(shift(k, -1)) ?: continue; val b = sleepWindow(k) ?: continue
            var same = 0
            for (m in -720 until 720) if ((m >= a.first && m < a.second) == (m >= b.first && m < b.second)) same++
            vals.add(-100 + 200.0 * same / 1440)
        }
        if (vals.size < 5) Sri(vals.size, need = 5 - vals.size)
        else { val v = Stats.mean(vals)!!; Sri(vals.size, v = v, band = if (v >= 86) "high" else if (v >= 74) "typical" else if (v >= 65) "low" else "verylow") }
    }

    // ---------- recovery as one number ----------
    data class Part(val id: String, val label: String, val w: Double, val z: Double, val v: String, val n: Any, val u: String, val note: String, var share: Double? = null, var word: String? = null)
    data class Signal(val label: String, val on: Boolean)
    data class Recovery(val level: String, val parts: List<Part>, val signals: List<Signal>, val R: Model.Ready, val score: Double? = null, val Z: Double? = null, val only: Part? = null)
    private val recSignals = listOf(listOf("hrv", "whrv") to "HRV", listOf("rhr") to "Resting HR", listOf("sleep") to "Sleep", listOf("br") to "Breathing")
    private fun zOf(v: Double?, base: List<Double>): Double? { val m = Stats.mean(base); val s = Stats.sd(base); return if (v == null || base.size < 7 || s == null || s == 0.0) null else (v - m!!) / s }
    private fun hmText(h: Double) = "${floor(h).toLong()}:${"%02d".format(Math.round((h % 1) * 60))}"
    fun recoveryScore(k: String = M.today): Recovery = M.cached("RS$k") {
        val R = M.readiness(k); val parts = ArrayList<Part>()
        val hrv = sec("hrv")
        val hrvBase = hrv.keys.filter { it < shift(k, -6) && gap(it, k) < 60 }.map { ln((hrv[it] as J).d("rmssd")!!) }
        val hrvNow = lnHrv(k) ?: R.V.roll?.takeIf { it != 0.0 }?.let { ln(it) }
        val zh = zOf(hrvNow, hrvBase); val Wn = M.hrv.nightly("hv", k, true); val watchOk = Wn.now != null && Wn.z != null
        val strapNow = has("hrv", k) || has("hrv", shift(k, -1))
        // The figure shown is the reading itself (or the 7-day average), rounded directly: exp(ln x) can land a hair
        // under a .5 on the JVM and round the other way from the web engine.
        val shown = sec("hrv").m(k).d("rmssd") ?: R.V.roll
        if (zh != null && (strapNow || !watchOk)) { val ms = Math.round(shown!!).toDouble(); parts.add(Part("hrv", "HRV", 0.45, zh, "${Model.jsStr(ms)} ms", ms, "ms", if (has("hrv", k)) "this morning" else "7-day average")) }
        else if (watchOk) { val ms = Math.round(Wn.now!!).toDouble(); parts.add(Part("whrv", "Overnight HRV", 0.2, Wn.z!!, "${Model.jsStr(ms)} ms", ms, "ms", "watch, last night")) }
        val rh = M.restingHR(k); val rhBase = range(28, shift(k, -7)).mapNotNull { M.restingHR(it)?.v }
        val zr = if (rh != null) zOf(rh.v, rhBase) else null
        if (zr != null) { val b = Math.round(rh!!.v).toDouble(); parts.add(Part("rhr", "Resting HR", 0.2, -zr, "${Model.jsStr(b)} bpm", b, "bpm", if (rh.src == "strap") "strap" else "watch")) }
        val sl = M.sleepOn(k)
        if (sl != null) {
            val usual = Stats.mean(range(28, shift(k, -1)).mapNotNull { M.sleepOn(it) }) ?: 7.5; val need = Stats.clamp(usual, 7.0, 9.0)
            parts.add(Part("sleep", "Sleep", 0.25, Stats.clamp((sl - need) / 0.9, -3.0, 1.0), "${floor(sl).toLong()}h ${Math.round((sl % 1) * 60)}m", hmText(sl), "hours", "need about ${Model.jsStr(Model.r1(need))} h"))
        }
        val B = R.BR
        if (B.now != null && B.base != null && B.sd != null && B.sd != 0.0) { val r = Model.r1(B.now); parts.add(Part("br", "Breathing", 0.1, min(0.5, -(B.now - B.base) / max(0.4, B.sd)), "${Model.jsStr(r)} /min", r, "/min", "asleep")) }
        val signals = recSignals.map { (ids, label) -> Signal(label, parts.any { it.id in ids }) }
        if (R.level == "unknown" || parts.isEmpty()) return@cached Recovery(R.level, parts, signals, R)
        val W = parts.sumOf { it.w }; val Z = parts.sumOf { it.w * Stats.clamp(it.z, -3.0, 3.0) } / W
        for (p in parts) p.share = p.w / W
        if (parts.size < REC_MIN) { parts[0].word = signalWord(parts[0]); return@cached Recovery(R.level, parts, signals, R, only = parts[0]) }
        val (lo, hi) = when (R.level) { "easy" -> 5.0 to 33.0; "care" -> 34.0 to 66.0; else -> 67.0 to 99.0 }
        Recovery(R.level, parts, signals, R, Math.round(lo + phi(Z * 1.1) * (hi - lo)).toDouble(), Z)
    }
    /** One signal against its usual, in words, for when it stands alone in place of the number. */
    fun signalWord(p: Part): String {
        if (p.id == "sleep") return if (p.z <= -1) "short" else if (p.z <= -0.5) "a little short" else "enough"
        return if (p.z <= -1) "well off ${R.usualWord}" else if (p.z <= -0.5) "a little off ${R.usualWord}" else "in ${R.range}"
    }

    // ---------- today's three figures ----------
    data class Trio(val score: Double?, val level: String, val word: String, val only: Part?, val signals: List<Signal>,
                    val eaten: Double, val target: Double, val left: Double, val pro: Double,
                    val h: Double?, val need: Double, val manual: Boolean, val sleepWord: String)
    fun trioData(k: String = M.today): Trio {
        val RS = recoveryScore(k); val T = M.targets(); val t = M.totals(k); val left = T.kcal - t.k; val sl = M.sleepOn(k)
        val usual = Stats.mean(range(28, shift(k, -1)).mapNotNull { M.sleepOn(it) }); val need = Stats.clamp(usual ?: 7.5, 7.0, 9.0)
        val word = if (sl == null) (if (sec("sleep")[k] != null) "Watch off" else "Not synced") else if (sl >= need - 0.25) "Enough" else if (sl >= need - 1) "A little short" else "Short"
        return Trio(RS.score, RS.level, R.verdictWord[RS.level]!!, RS.only, RS.signals, t.k, T.kcal, left, if (T.protein > 0) t.p / T.protein else 0.0,
            sl, need, truthy(sec("manual").m("sleep")[k]), word)
    }
    /** What the widget draws: plain values, ready to show (insights.js widgetData, less its clock stamp). */
    fun widgetData(k: String = M.today): Map<String, Any?> {
        val D = trioData(k); val fmt = Model::fmt
        val rec: Map<String, Any?> = if (D.score != null) linkedMapOf("f" to D.score / 100, "v" to Model.jsStr(D.score), "u" to "${D.signals.count { it.on }} of 4 signals", "l" to D.word, "z" to D.level)
            else if (D.only != null) linkedMapOf("f" to 0.0, "v" to Model.jsStr(D.only.n), "u" to "${D.only.u} ${D.only.label}", "l" to D.word, "z" to D.level)
            else linkedMapOf("f" to 0.0, "v" to "–", "u" to "learning", "l" to D.word, "z" to D.level)
        return linkedMapOf(
            "day" to k, "rec" to rec,
            "fuel" to linkedMapOf("f" to (if (D.target != 0.0) D.eaten / D.target else 0.0), "v" to fmt(abs(D.left)), "u" to (if (D.left < 0) "over" else "left"), "over" to (D.left < 0)),
            "sleep" to linkedMapOf("f" to (if (D.h != null) D.h / D.need else 0.0), "v" to (if (D.h != null) hmText(D.h) else "–"), "u" to (if (D.h != null) "hours" else "no night"),
                "l" to D.sleepWord, "need" to D.need, "manual" to D.manual),
            "line" to if (D.left < 0) "${fmt(-D.left)} kcal over · ${fmt(D.eaten)} of ${fmt(D.target)}" else "${fmt(D.left)} kcal left · ${fmt(D.eaten)} of ${fmt(D.target)}",
            "line2" to widgetExtra(k),
        )
    }
    /** Protein left, steps so far, the last morning HRV; a figure that does not exist yet is left out, never zero. */
    fun widgetExtra(k: String = M.today): String {
        val T = M.targets(); val left = Math.round(T.protein - M.totals(k).p); val st = sec("steps").d(k)
        val hk = sec("hrv").keys.maxOrNull(); val hv = hk?.let { sec("hrv").m(it).d("rmssd") }
        val g = hk?.let { gap(it, k) }
        return listOf(if (left > 0) "Protein $left g left" else "Protein done", if (st != null && st != 0.0) "${Model.fmt(st)} steps" else "",
            if (hv != null && hv != 0.0 && g!! <= 2) "HRV ${Math.round(hv)}${if (hk == k) "" else if (g == 1L) " yesterday" else " 2 days ago"}" else "").filter { it.isNotEmpty() }.joinToString(" · ")
    }

    // ---------- how you eat ----------
    data class Weekend(val flat: Boolean, val n: Int, val d: Double? = null, val lo: Double? = null, val hi: Double? = null)
    data class Intake(val days: Int, val logged: Int, val full: Int, val avg: Double?, val sd: Double?, val flat: Boolean, val on: Int,
                      val weekend: Weekend?, val byWd: List<Double?>, val protein: Triple<Int, Int, Double?>?, val pAvg: Double?)
    private fun weekday(k: String) = LocalDate.parse(k).dayOfWeek.value % 7 // Sunday 0, as Date.getDay
    fun intakePatterns(end: String = M.today): Intake = M.cached("IP$end") {
        val T = M.targets(); val days = range(28, end); val logged = days.filter { has("food", it) }; val full = days.filter { has("food", it) && M.isComplete(it) }
        val kc = full.map { M.totals(it).k }; val on = full.count { abs(M.totals(it).k - T.kcal) <= T.kcal * R.ok["kcal"]!! }
        val w8 = range(56, end).filter { has("food", it) && M.isComplete(it) }
        val we = w8.filter { weekday(it) in listOf(0, 6) }.map { M.totals(it).k }; val wd = w8.filter { weekday(it) !in listOf(0, 6) }.map { M.totals(it).k }
        val weekend = if (we.size >= 3 && wd.size >= 6 && !(varied(we, 2, 10.0) && varied(wd, 2, 10.0))) Weekend(true, we.size + wd.size)
            else if (we.size >= 3 && wd.size >= 6) {
                val d = Stats.mean(we)!! - Stats.mean(wd)!!; val a = Stats.sd(we)!!; val b = Stats.sd(wd)!!; val se = sqrt(a * a / we.size + b * b / wd.size)
                Weekend(false, we.size + wd.size, d, d - 1.96 * se, d + 1.96 * se)
            } else null
        val byWd = listOf(1, 2, 3, 4, 5, 6, 0).map { w -> Stats.mean(w8.filter { weekday(it) == w }.map { M.totals(it).k }) }
        val PM = proteinMeals(end, 14)
        val pd = full.takeLast(14).map { M.totals(it).p }
        Intake(days.size, logged.size, full.size, Stats.mean(kc), if (kc.size >= 3 && varied(kc, 3, 10.0)) Stats.sd(kc) else null, kc.size >= 3 && !varied(kc, 3, 10.0), on,
            weekend, byWd, if (PM.tot >= 6) Triple(PM.hit, PM.tot, PM.pct) else null, Stats.mean(pd))
    }

    // ---------- protein at each main meal ----------
    data class MealRow(val m: String, val label: String, val cells: List<Double?>, val logged: Int, val hit: Int, val gap: Double?)
    data class Fix(val id: String, val n: String, val u: String, val p: Double, val k: Double)
    data class ProteinMeals(val days: List<String>, val target: Double, val rows: List<MealRow>, val tot: Int, val hit: Int, val pct: Double?, val short: MealRow?, val fix: List<Fix>)
    fun proteinMeals(end: String = M.today, n: Int = 14): ProteinMeals = M.cached("PM$end$n") {
        val T = M.targets(); val days = range(n, end); val target = T.perMeal; val ok = R.ok["share"]!!
        val rows = listOf("breakfast" to "Breakfast", "lunch" to "Lunch", "dinner" to "Dinner").map { (m, label) ->
            val cells = days.map { k -> val t = M.totals(k, m); if (t.n != 0) Math.round(t.p).toDouble() else null }
            val got = cells.filterNotNull(); val hit = got.count { it >= target * ok }
            val gaps = got.filter { it < target * ok }.map { target - it }
            MealRow(m, label, cells, got.size, hit, if (gaps.isNotEmpty()) Stats.median(gaps) else null)
        }
        val tot = rows.sumOf { it.logged }; val hit = rows.sumOf { it.hit }
        val short = rows.filter { it.logged >= 3 && it.hit < it.logged }
            .sortedWith(compareBy<MealRow> { it.hit.toDouble() / it.logged }.thenByDescending { it.gap }).firstOrNull()
        ProteinMeals(days, target, rows, tot, hit, if (tot != 0) hit * 100.0 / tot else null, short, if (short != null) proteinFix(short.gap!!, short.m) else emptyList())
    }
    /** Your own most-used foods that would close a gap: 5 g of protein or more and 6 g per 100 kcal, nearest first. */
    fun proteinFix(gap: Double, meal: String): List<Fix> {
        val fr = LinkedHashMap<String, Double>()
        for (m in R.meals) for ((id, n) in sec("freq").m(m)) fr[id] = (fr[id] ?: 0.0) + (n as Double) * (if (m == meal) 2 else 1)
        val own = fr.keys.sortedByDescending { fr[it] }.take(40).mapNotNull { M.food(it) }.filter { f ->
            val p = f.d("p") ?: 0.0; val k = f.d("k") ?: 0.0; p >= 5 && k > 0 && p / k * 100 >= 6 }
        return own.sortedBy { abs(it.d("p")!! - gap) }.take(2).map { Fix(it["id"] as String, it["n"] as String, it["u"] as String, Math.round(it.d("p")!!).toDouble(), Math.round(it.d("k")!!).toDouble()) }
    }

    /** Days of the last four weeks holding anything of yours. */
    fun dataDays(end: String = M.today): Int = M.cached("DD$end") {
        range(28, end).count { k -> sec("weights")[k] != null || has("food", k) || sec("steps")[k] != null || sec("sleep")[k] != null || has("hrv", k) || has("lifts", k) }
    }
}
