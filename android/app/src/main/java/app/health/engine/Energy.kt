package app.health.engine

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.sqrt

/**
 * How much you actually burn, from your own scale and food log (energy.js, which explains the method).
 *
 * A Kalman filter over two hidden quantities, true weight and daily burn: every weigh-in and every completely logged
 * day pulls on both. The day's inputs come as the web engine reads them (complete days' kcal, steps that count, the
 * usual steps and training days), so this class holds only the filter and the body-composition maths.
 */
class Energy(private val inp: Input) {
    data class Profile(val sex: String, val h: Double, val w0: Double, val waist0: Double?, val age: Double)
    data class Input(
        val profile: Profile,
        val weights: Map<String, Double>,
        val waist: Map<String, Double>,
        /** kcal on each completely logged day. */
        val intake: Map<String, Double>,
        /** Steps on each day whose steps count (worn long enough, not held as implausible). */
        val steps: Map<String, Double>,
        val stepMean: Double,
        val perWk: Double,
        val end: String,
    )
    data class BodyFat(val pct: Double, val src: String)
    data class Rho(val rho: Double, val fat: Double, val fm: Double)
    data class Day(val k: String, val w: Double, val e: Double, val sdE: Double, val sdW: Double)
    data class Week(val n: Int, val intake: Double, val bal: Double)
    data class Result(
        val formula: Double, val bmr: Double, val hist: List<Day>, val nW: Int, val nI: Int, val days: Int,
        val e: Double?, val conf: String, val unclean: Boolean = false,
        /** Weigh-ins in the last 14 days: under RATE_MIN there is no rate. */
        val nR: Int = 0,
        val sd: Double? = null, val lo: Double? = null, val hi: Double? = null, val w: Double? = null, val sdW: Double? = null,
        val noise: Double? = null, val gap: Double? = null, val rate: Double? = null, val week: Week? = null,
        val rho: Double? = null, val fatShare: Double? = null, val fm: Double? = null, val bf: BodyFat? = null,
    )

    companion object {
        const val RHO_FAT = 9440.0
        const val RHO_LEAN = 1816.0
        const val FORBES_C = 10.4
        const val BURN_SANE_BMR = 0.8
        const val BURN_SANE_HI = 6000.0
        const val RATE_SANE = 2.5
        const val RATE_MIN = 3

        /** kcal in one kilogram of change at this weight and fat %, and the share of it that is fat (Forbes, Hall 2008). */
        fun rhoOf(wt: Double, pct: Double): Rho {
            val fm = max(2.0, wt * pct / 100)
            val fat = fm / (fm + FORBES_C)
            return Rho(fat * RHO_FAT + (1 - fat) * RHO_LEAN, fat, fm)
        }
    }

    private val p = inp.profile
    private val trend = Weight(inp.weights, inp.end)
    private val bfMemo = HashMap<String, BodyFat>()

    /** Body fat %: Relative Fat Mass from the waist (Woolcott 2018), or the BMI equation without one. */
    fun bodyFat(k: String): BodyFat = bfMemo.getOrPut(k) {
        val wk = inp.waist.keys.filter { it <= k }.maxOrNull()
        val waist = if (wk != null) inp.waist[wk] else null // a tape reading only, never the profile figure
        if (waist != null && waist != 0.0) {
            val v = 64 - 20 * p.h / waist + if (p.sex == "f") 12 else 0
            if (v > 3 && v < 65) return@getOrPut BodyFat(v, "rfm")
        }
        val wt = trend.trendOn(k) ?: p.w0
        val bmi = wt / (p.h / 100).pow(2)
        BodyFat(Stats.clamp(1.2 * bmi + 0.23 * p.age - 10.8 * (if (p.sex == "m") 1 else 0) - 5.4, 5.0, 60.0), "bmi")
    }

    /** Mifflin-St Jeor × 1.2, the steps you take and the training you do. Returns (bmr, tdee). */
    fun formulaBurn(wt: Double, steps: Double, perWk: Double): Pair<Double, Double> {
        val bmr = 10 * wt + 6.25 * p.h - 5 * p.age + if (p.sex == "m") 5 else -161
        return bmr to bmr * 1.2 + steps * 0.0004 * wt + perWk * 250 / 7
    }

    /** Scale noise as an SD, from the median absolute deviation of weigh-ins around their own running median. */
    fun scaleNoise(keys: List<String>): Double {
        if (keys.size < 8) return 0.7
        val res = keys.mapNotNull { k ->
            val win = keys.filter { abs(Days.gap(it, k)) <= 3 }.map { inp.weights[it]!! }
            if (win.size >= 3) inp.weights[k]!! - Stats.median(win)!! else null
        }
        if (res.size < 6) return 0.7
        val mad = Stats.median(res.map { abs(it) })!!
        return Stats.clamp(mad * 1.4826 * 1.25, 0.3, 1.4)
    }

    val result: Result by lazy { run() }

    private fun run(): Result {
        val end = inp.end
        val wkeys = inp.weights.keys.filter { it <= end }.sorted()
        val startCap = listOf(Days.shift(end, -180), trend.segStart(end) ?: "").sorted().last()
        val first = wkeys.firstOrNull { it >= startCap }
        val wNow = trend.trendOn(end) ?: p.w0
        val (bmrNow, tdeeNow) = formulaBurn(wNow, inp.stepMean, inp.perWk)
        val nR = wkeys.count { Days.gap(it, end) < 14 }
        if (first == null) return Result(tdeeNow, bmrNow, emptyList(), 0, 0, 0, null, "none", nR = nR)

        val recent = wkeys.filter { it >= first }
        val r = scaleNoise(recent).pow(2)
        var w = inp.weights[first]!!
        var e = formulaBurn(w, inp.stepMean, inp.perWk).second
        var p00 = r; var p01 = 0.0; var p10 = 0.0; var p11 = 300.0 * 300.0
        val qe = 22.0 * 22.0; val sigLog = 320.0; val sigUnk = 750.0
        val known = ArrayList<Double>()
        val hist = ArrayList<Day>()
        var nW = 0; var nI = 0; var days = 0
        var rhoEnd: Rho? = null; var bfEnd: BodyFat? = null
        var k: String = first
        while (k <= end) {
            val y = inp.weights[k]
            if (y != null) {
                val inn = y - w; val sv = p00 + r
                val big = abs(inn) > 4 * sqrt(sv)
                val sx = if (big) p00 + r * 10 else sv
                val k0 = p00 / sx; val k1 = p10 / sx
                w += k0 * inn; e += k1 * inn
                val n00 = p00 - k0 * p00; val n01 = p01 - k0 * p01
                val n10 = p10 - k1 * p00; val n11 = p11 - k1 * p01
                p00 = n00; p01 = n01; p10 = n10; p11 = n11
                nW++
            }
            val bf = bodyFat(k); val rh = rhoOf(w, bf.pct)
            hist.add(Day(k, w, e, sqrt(max(0.0, p11)), sqrt(max(0.0, p00))))
            if (k == end) { rhoEnd = rh; bfEnd = bf; break }
            val i = inp.intake[k]
            if (i != null) { known.add(i); nI++ }
            val fill = if (known.isNotEmpty()) Stats.mean(known.takeLast(28))!! else e
            val st = inp.steps[k]
            val stepAdj = if (st != null) 0.0004 * w * (st - inp.stepMean) else 0.0
            val ink = i ?: fill
            val sig = if (i != null) sigLog else sigUnk
            w += (ink - e - stepAdj) / rh.rho
            val a = -1 / rh.rho
            val q00 = p00 + 2 * a * p01 + a * a * p11; val q01 = p01 + a * p11; val q11 = p11
            p00 = q00 + (sig / rh.rho).pow(2); p01 = q01; p10 = q01; p11 = q11 + qe
            days++
            k = Days.shift(k, 1)
        }
        val last = hist.last(); val sd = last.sdE
        val ws = recent.map { inp.weights[it]!! }
        val wLo = ws.min(); val wHi = ws.max()
        val base = Result(tdeeNow, bmrNow, hist, nW, nI, days, null, "none", nR = nR,
            rho = rhoEnd?.rho, fatShare = rhoEnd?.fat, fm = rhoEnd?.fm, bf = bfEnd)
        if (!(last.e >= bmrNow * BURN_SANE_BMR && last.e <= BURN_SANE_HI) || !(last.w >= wLo - 2 && last.w <= wHi + 2))
            return base.copy(unclean = true)

        val conf = when {
            nI < 7 || nW < 6 -> "calibrating"
            sd > 200 -> "rough"
            sd > 120 -> "good"
            else -> "tight"
        }
        val back = hist.firstOrNull { Days.gap(it.k, end) <= 14 }
        var rate: Double? = null
        if (back != null && back !== last && Days.gap(back.k, end) >= 7) rate = (last.w - back.w) / Days.gap(back.k, end) * 7
        if (rate != null && (abs(rate) > RATE_SANE || nR < RATE_MIN)) rate = null
        val wk = Days.range(7, end).filter { inp.intake[it] != null }
        val week = if (wk.size >= 3) {
            val im = Stats.mean(wk.map { inp.intake[it]!! })!!
            Week(wk.size, im, im - last.e)
        } else null
        return base.copy(
            e = last.e, conf = conf, sd = sd, lo = last.e - 1.96 * sd, hi = last.e + 1.96 * sd, w = last.w, sdW = last.sdW,
            noise = sqrt(r), gap = (last.e - tdeeNow) / tdeeNow * 100, rate = rate, week = week,
        )
    }
}
