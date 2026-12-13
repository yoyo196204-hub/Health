package app.health.engine

import java.time.LocalDate
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.sqrt

// The app's maths, in Kotlin. Each function is a line-for-line port of the one named beside it in the web engine
// (lib.js, sane.js, model.js), and test/parity.js checks both give the same figures on the same data
// (android/app/src/test/.../ParityTest.kt). Nothing here touches Android, so it runs as plain JVM code.

// ---------- dates (keys are local YYYY-MM-DD) ---------- lib.js
object Days {
    // dayNum: whole days since 1970-01-01, read from the digits.
    fun num(k: String): Long = LocalDate.parse(k).toEpochDay()
    fun gap(a: String, b: String): Long = num(b) - num(a)
    // lib.js dayNum for any key in date form, valid or not: 2026-02-31 is 3 March, as Date.UTC reads it.
    fun numLoose(k: String): Long = LocalDate.of(k.substring(0, 4).toInt(), 1, 1).plusMonths(k.substring(5, 7).toLong() - 1).plusDays(k.substring(8, 10).toLong() - 1).toEpochDay()
    fun shift(k: String, n: Int): String = LocalDate.parse(k).plusDays(n.toLong()).toString()
    // The n days ending on `end`, oldest first.
    fun range(n: Int, end: String): List<String> = (0 until n).map { shift(end, it - n + 1) }
}

// ---------- statistics ---------- lib.js
object Stats {
    fun mean(a: List<Double>): Double? = if (a.isEmpty()) null else a.sum() / a.size
    // Sample standard deviation (n − 1).
    fun sd(a: List<Double>): Double? {
        if (a.size < 2) return null
        val m = mean(a)!!
        return sqrt(a.sumOf { (it - m) * (it - m) } / (a.size - 1))
    }
    fun quantile(a: List<Double>, q: Double): Double? {
        if (a.isEmpty()) return null
        val s = a.sorted(); val i = (s.size - 1) * q; val lo = floor(i).toInt()
        return s[lo] + (s[minOf(lo + 1, s.size - 1)] - s[lo]) * (i - lo)
    }
    fun median(a: List<Double>): Double? = quantile(a, 0.5)
    fun clamp(x: Double, lo: Double, hi: Double) = minOf(hi, maxOf(lo, x))

    data class Line(val m: Double, val b: Double)
    // Least-squares line through [x, y] points.
    fun linfit(pts: List<Pair<Double, Double>>): Line? {
        if (pts.size < 2) return null
        val mx = mean(pts.map { it.first })!!; val my = mean(pts.map { it.second })!!
        var n = 0.0; var d = 0.0
        for ((x, y) in pts) { n += (x - mx) * (y - my); d += (x - mx) * (x - mx) }
        return if (d != 0.0) Line(n / d, my - (n / d) * mx) else null
    }
    fun pearson(pairs: List<Pair<Double, Double>>): Double? {
        if (pairs.size < 3) return null
        val mx = mean(pairs.map { it.first })!!; val my = mean(pairs.map { it.second })!!
        var a = 0.0; var b = 0.0; var c = 0.0
        for ((x, y) in pairs) { a += (x - mx) * (y - my); b += (x - mx) * (x - mx); c += (y - my) * (y - my) }
        return if (b != 0.0 && c != 0.0) a / sqrt(b * c) else null
    }
    private fun slopes(pts: List<Pair<Double, Double>>): MutableList<Double> {
        val sl = ArrayList<Double>()
        for (i in pts.indices) for (j in i + 1 until pts.size) {
            val dx = pts[j].first - pts[i].first
            if (dx != 0.0) sl.add((pts[j].second - pts[i].second) / dx)
        }
        return sl
    }
    // Median of the slopes between every pair of points (Theil–Sen).
    fun theilSen(pts: List<Pair<Double, Double>>): Line? {
        if (pts.size < 2) return null
        val sl = slopes(pts)
        if (sl.isEmpty()) return null
        val m = median(sl)!!
        return Line(m, median(pts.map { it.second - m * it.first })!!)
    }
    data class SlopeCI(val m: Double, val lo: Double, val hi: Double)
    // Theil–Sen with its distribution-free 95% interval (Sen 1968).
    fun theilSenCI(pts: List<Pair<Double, Double>>, z: Double = 1.96): SlopeCI? {
        val n = pts.size.toDouble(); val sl = slopes(pts)
        if (sl.size < 3) return null
        sl.sort()
        val N = sl.size; val C = z * sqrt(n * (n - 1) * (2 * n + 5) / 18)
        val lo = clamp(floor((N - C) / 2), 0.0, (N - 1).toDouble()).toInt()
        val hi = clamp(ceil((N + C) / 2), 0.0, (N - 1).toDouble()).toInt()
        return SlopeCI(median(sl)!!, sl[lo], sl[hi])
    }
    data class Agreement(val n: Int, val bias: Double? = null, val sd: Double? = null, val lo: Double? = null, val hi: Double? = null, val mape: Double? = null)
    // Bland & Altman 1986: pairs are [test, reference].
    fun agreement(pairs: List<Pair<Double, Double>>): Agreement {
        if (pairs.size < 3) return Agreement(pairs.size)
        val d = pairs.map { it.first - it.second }; val bias = mean(d)!!; val s = sd(d)!!
        return Agreement(pairs.size, bias, s, bias - 1.96 * s, bias + 1.96 * s, mean(pairs.map { Math.abs(it.first - it.second) / it.second * 100 }))
    }
}

// ---------- plausibility ---------- sane.js
object Sane {
    private val BOUNDS = mapOf(
        "weights" to (30.0 to 300.0), "waist" to (45.0 to 200.0), "steps" to (1.0 to 60000.0), "sleep" to (1.5 to 14.0),
        "rhr" to (33.0 to 110.0), "rmssd" to (6.0 to 200.0), "hrvHr" to (30.0 to 120.0), "bf" to (3.0 to 60.0),
        "height" to (120.0 to 230.0), "age" to (13.0 to 100.0),
    )
    private val BASE = mapOf("rhr" to (33.0 to 100.0), "hrvHr" to (30.0 to 100.0))
    fun ok(s: String, v: Double?): Boolean {
        if (v == null || !v.isFinite()) return false
        val b = BOUNDS[s] ?: return true
        return v >= b.first && v <= b.second
    }
    fun baseOk(s: String, v: Double?): Boolean {
        if (!ok(s, v)) return false
        val b = BASE[s] ?: return true
        return v!! >= b.first && v <= b.second
    }
}
