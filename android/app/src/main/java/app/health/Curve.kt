package app.health

import kotlin.math.abs

/**
 * A smooth line through measured points that never goes above or below them: between two readings it stays between the
 * two (Fritsch and Carlson's monotone cubic), so a curve never shows a peak that was not measured.
 */
internal class Curve(val x: FloatArray, val y: FloatArray) {
    /** The slope at each point. Where the line turns it is flat, so the turn is at the reading itself. */
    val slope: FloatArray = run {
        val n = x.size; val m = FloatArray(n)
        if (n < 2) return@run m
        val d = FloatArray(n - 1) { (y[it + 1] - y[it]) / (x[it + 1] - x[it]).coerceAtLeast(1e-6f) }
        m[0] = d[0]; m[n - 1] = d[n - 2]
        for (i in 1 until n - 1) m[i] = if (d[i - 1] * d[i] <= 0f) 0f else {
            val a = x[i] - x[i - 1]; val b = x[i + 1] - x[i]
            3f * (a + b) / ((2f * b + a) / d[i - 1] + (b + 2f * a) / d[i])
        }
        // An end may not lean so far that the curve swings past its neighbour.
        if (abs(m[0]) > 3f * abs(d[0])) m[0] = 3f * d[0]
        if (abs(m[n - 1]) > 3f * abs(d[n - 2])) m[n - 1] = 3f * d[n - 2]
        m
    }

    /** The line's height at [at], held level past either end. */
    fun at(at: Float): Float {
        val n = x.size
        if (n == 0) return 0f
        if (at <= x[0]) return y[0]
        if (at >= x[n - 1]) return y[n - 1]
        var i = 0; while (i < n - 2 && at > x[i + 1]) i++
        val h = (x[i + 1] - x[i]).coerceAtLeast(1e-6f); val t = (at - x[i]) / h; val t2 = t * t; val t3 = t2 * t
        return (2 * t3 - 3 * t2 + 1) * y[i] + (t3 - 2 * t2 + t) * h * slope[i] + (-2 * t3 + 3 * t2) * y[i + 1] + (t3 - t2) * h * slope[i + 1]
    }

    /** Each piece as a Bézier: the two handles and the point it ends on. */
    fun pieces(to: (c1x: Float, c1y: Float, c2x: Float, c2y: Float, px: Float, py: Float) -> Unit) {
        for (i in 0 until x.size - 1) {
            val h = (x[i + 1] - x[i]) / 3f
            to(x[i] + h, y[i] + slope[i] * h, x[i + 1] - h, y[i + 1] - slope[i + 1] * h, x[i + 1], y[i + 1])
        }
    }
}
