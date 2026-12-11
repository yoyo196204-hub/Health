package app.health.engine

import kotlin.math.abs
import kotlin.math.pow

// The weight trend: model.js weightGaps, segStart, series, trendOn, slope, slopeCI, weighCheck.
// `weights` is the stored weigh-ins (date key → kg, after the app's plausibility hold), `today` the day it is read on.
class Weight(weights: Map<String, Double>, private val today: String) {
    companion object {
        // A weigh-in more than this many days after the last starts a new stretch: the trend restarts from it.
        const val GAP_DAYS = 30
    }

    data class Gap(val from: String, val to: String, val days: Long)
    data class Point(val k: String, val w: Double, val t: Double)

    // Only readings a body can have reach any figure.
    private val keys = weights.keys.filter { Sane.ok("weights", weights[it]) }.sorted()
    private val w = weights

    val gaps: List<Gap> by lazy {
        (1 until keys.size).mapNotNull { i ->
            val d = Days.gap(keys[i - 1], keys[i])
            if (d > GAP_DAYS) Gap(keys[i - 1], keys[i], d) else null
        }
    }

    // The first weigh-in of the stretch that `end` falls in.
    fun segStart(end: String = today): String? = gaps.lastOrNull { it.to <= end }?.to

    // Smoothed weight: each weigh-in pulls the trend 10% of the way per day since the last.
    val series: List<Point> by lazy {
        var t: Double? = null; var prev: String? = null
        keys.map { k ->
            val v = w[k]!!; val gap = if (prev != null) Days.gap(prev!!, k) else 1L
            t = if (t == null || gap > GAP_DAYS) v else t!! + (1 - 0.9.pow(gap.toDouble())) * (v - t!!)
            prev = k
            Point(k, v, t!!)
        }
    }

    fun trendOn(k: String): Double? {
        var t: Double? = null
        for (s in series) { if (s.k <= k) t = s.t else break }
        return t
    }

    // The weigh-ins of the last 21 days within this stretch, as [day number, kg].
    private val recent: List<Pair<Double, Double>> by lazy {
        val from = listOf(Days.shift(today, -21), segStart() ?: "").sorted().last()
        keys.filter { it >= from }.map { Days.num(it).toDouble() to w[it]!! }
    }

    // kg per day over the last 21 days: Theil–Sen through the raw weigh-ins; null until there is enough.
    val slope: Double? by lazy {
        val pts = recent
        if (pts.size < 6) null
        else if (pts.maxOf { it.first } - pts.minOf { it.first } < 10) null
        else Stats.theilSen(pts)?.m
    }

    // The same slope with its 95% interval, kg per day.
    val slopeCI: Stats.SlopeCI? by lazy { if (recent.size >= 6) Stats.theilSenCI(recent) else null }

    // A weigh-in far from the trend: the difference from it, or null when it is near enough or there is no trend.
    fun check(k: String, v: Double): Double? {
        val t = trendOn(Days.shift(k, -1)) ?: return null
        val last = series.lastOrNull { it.k < k } ?: return null
        if (Days.gap(last.k, k) > GAP_DAYS) return null
        val d = v - t
        return if (abs(d) > maxOf(2.5, t * 0.03)) d else null
    }
}
