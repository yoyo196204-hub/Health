package app.health.engine

import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.max

// HRV against your own usual range, as model.js hrvState() and nightly() work it out. The usual range is the baseline
// mean ± 0.5 SD of ln RMSSD (never narrower than ±0.03), and the 7-day average is what gets compared, the way the
// trials used it. The strap's morning check and the watch's overnight figures are each read against themselves only.
class Hrv(private val hrv: Map<String, Check>, private val wx: Map<String, Map<String, Double>>) {
    data class Check(val rmssd: Double, val hr: Double)

    data class State(
        val now: Check?, val n: Int, val week: Int, val need: Int? = null,
        val provisional: Boolean? = null, val base: Double? = null, val lo: Double? = null, val hi: Double? = null,
        val baseCv: Double? = null, val day: String? = null, val roll: Double? = null, val state: String? = null,
        val cv: Double? = null, val hrDelta: Double? = null,
    )

    data class Night(
        val n: Int, val now: Double?, val need: Int? = null, val base: Double? = null, val sd: Double? = null,
        val lo: Double? = null, val hi: Double? = null, val roll: Double? = null, val state: String? = null, val z: Double? = null,
    )

    private fun sane(c: Check) = Sane.ok("rmssd", c.rmssd) && Sane.ok("hrvHr", c.hr)

    fun state(k: String): State {
        val keys = hrv.keys.filter { it <= k && Days.gap(it, k) < 60 && sane(hrv[it]!!) }.sorted()
        val lnOf = { d: String -> ln(hrv[d]!!.rmssd) }
        val wk = keys.filter { Days.gap(it, k) < 7 }
        val bk = keys.filter { Days.gap(it, k) >= 7 }.takeLast(28)
        val week = wk.map(lnOf)
        val now = hrv[k]
        var base = bk.map(lnOf)
        var provisional = false
        if (base.size < 10) { base = keys.takeLast(35).map(lnOf); provisional = true }
        if (base.size < 7) return State(now, keys.size, week.size, need = 7 - base.size)
        val m = Stats.mean(base)!!
        val s = Stats.sd(base)!!
        val swc = max(0.5 * s, 0.03)
        val lo = m - swc
        val hi = m + swc
        val at = { x: Double -> if (x < lo) "low" else if (x > hi) "high" else "normal" }
        var roll: Double? = null
        var state: String? = null
        var cv: Double? = null
        if (week.size >= 3) {
            val r = Stats.mean(week)!!
            roll = exp(r); state = at(r); cv = if (week.size >= 4) Stats.sd(week)!! / r * 100 else null
        }
        val hrDelta = if (bk.size >= 7 && wk.size >= 3) Stats.mean(wk.map { hrv[it]!!.hr })!! - Stats.mean(bk.map { hrv[it]!!.hr })!! else null
        return State(
            now, keys.size, week.size, provisional = provisional, base = exp(m), lo = exp(lo), hi = exp(hi), baseCv = s / m * 100,
            day = now?.let { at(ln(it.rmssd)) }, roll = roll, state = state, cv = cv, hrDelta = hrDelta,
        )
    }

    // One overnight figure from the watch (hv: HRV, br: breathing rate) against its own last four weeks before this one.
    fun nightly(field: String, k: String, log: Boolean = false): Night {
        val f = { d: String -> wx[d]?.get(field)?.let { if (log) ln(it) else it } }
        val back = { x: Double -> if (log) exp(x) else x }
        val keys = wx.keys.filter { it <= k && Days.gap(it, k) < 45 && f(it) != null }.sorted()
        val week = keys.filter { Days.gap(it, k) < 7 }.map { f(it)!! }
        val base = keys.filter { Days.gap(it, k) >= 7 }.takeLast(28).map { f(it)!! }
        val now = wx[k]?.get(field)
        if (base.size < 10) return Night(keys.size, now, need = 10 - base.size)
        val m = Stats.mean(base)!!
        val s = Stats.sd(base)!!
        val swc = max(0.5 * s, if (log) 0.03 else 0.2)
        var roll: Double? = null
        var state: String? = null
        if (week.size >= 3) {
            val r = Stats.mean(week)!!
            roll = back(r); state = if (r < m - swc) "low" else if (r > m + swc) "high" else "normal"
        }
        val z = now?.let { if (s != 0.0) ((if (log) ln(it) else it) - m) / s else 0.0 }
        return Night(keys.size, now, base = back(m), sd = s, lo = back(m - swc), hi = back(m + swc), roll = roll, state = state, z = z)
    }
}
