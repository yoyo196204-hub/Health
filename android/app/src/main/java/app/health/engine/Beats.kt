package app.health.engine

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

// Beat-to-beat analysis for every strap reading, as hrv.js works it out: artefact correction, the standard HRV
// measures, the spectrum, the breathing rate hidden in the beats, and the measures each guided session needs. Pure
// functions, line for line with hrv.js; test/parity.js checks both give the same figures (ParityTest.kt beats()).
// (Hrv.kt is the other HRV file: the morning check against its own usual range, from model.js.)
//
// Standards followed: Task Force of the ESC and NASPE 1996 (definitions, band edges, minimum durations); Shaffer &
// Ginsberg 2017 (metrics and norms); Lipponen & Tarvainen 2019 (artefact classes and adaptive thresholds); Laguna et
// al. 1998 (the Lomb–Scargle periodogram for unevenly spaced beats); Schäfer & Kratky 2008 (breathing rate from
// respiratory sinus arrhythmia); Brennan et al. 2001 (Poincaré SD1/SD2).
object Beats {
    const val RR_LO = 270.0
    const val RR_HI = 2200.0       // 27–222 bpm: anything outside is not a heartbeat
    val BAND = linkedMapOf("vlf" to (0.0033 to 0.04), "lf" to (0.04 to 0.15), "hf" to (0.15 to 0.4))

    // ---------- small robust statistics ----------
    private fun sortedCopy(a: List<Double>): DoubleArray = a.toDoubleArray().also { it.sort() }
    private fun qOf(s: DoubleArray, q: Double): Double? {
        if (s.isEmpty()) return null
        val i = (s.size - 1) * q; val lo = floor(i).toInt()
        return s[lo] + (s[min(lo + 1, s.size - 1)] - s[lo]) * (i - lo)
    }
    // Median of the w values centred on each index (shrinking at the ends).
    private fun rollMedian(a: List<Double>, w: Int): DoubleArray {
        val h = w shr 1
        return DoubleArray(a.size) { i -> qOf(sortedCopy(a.subList(max(0, i - h), min(a.size, i + h + 1))), 0.5)!! }
    }
    // Quartile deviation, (Q3 − Q1) / 2, of the values in a w-wide window around each index.
    private fun rollQD(a: List<Double>, w: Int): DoubleArray {
        val h = w shr 1
        return DoubleArray(a.size) { i -> val s = sortedCopy(a.subList(max(0, i - h), min(a.size, i + h + 1))); (qOf(s, 0.75)!! - qOf(s, 0.25)!!) / 2 }
    }

    // ---------- artefact correction ----------
    // Each beat is compared with the median of the 11 around it. The allowed distance adapts to how variable the
    // beats around it really are (5.2 quartile deviations of the signed distances over 91 beats), never tighter than
    // 12% of the local median. A beat that is out:
    //  - and about twice the local median is a missed beat: split in two, so the timeline stays true;
    //  - and, added to the next one, makes about one normal beat is an extra beat: the two are merged;
    //  - a short beat followed by a long one (an ectopic beat and its pause) is evened out across the pair;
    //  - anything else is replaced by the local median.
    // fix says what was done to each corrected beat (0 as recorded, then FIXK's order), src which beat it came from
    // (an index into the finite values of the input).
    val FIXK = listOf("", "missed", "extra", "ectopic", "other", "range")
    data class Kinds(var missed: Int = 0, var extra: Int = 0, var ectopic: Int = 0, var other: Int = 0, var range: Int = 0)
    data class Clean(val rr: List<Double>, val bad: Double, val n: Int, val kinds: Kinds, val fix: List<Int>, val src: List<Int>)

    fun rrClean(raw: List<Double?>?): Clean {
        val rr = (raw ?: emptyList()).filterNotNull().filter { it.isFinite() }
        val n0 = rr.size; val kinds = Kinds()
        val inRange = { x: Double -> x > RR_LO && x < RR_HI }
        if (n0 < 3) {
            val ok = rr.indices.filter { inRange(rr[it]) }
            return Clean(ok.map { rr[it] }, 0.0, n0, kinds, ok.map { 0 }, ok)
        }
        // Out of physiological range: replaced by the median of the in-range beats around it, before anything else.
        val inr = rr.map(inRange)
        val base = rr.mapIndexed { i, x ->
            if (inr[i]) x else {
                kinds.range++
                val nb = ArrayList<Double>()
                for (j in max(0, i - 5)..min(n0 - 1, i + 5)) if (j != i && inr[j]) nb.add(rr[j])
                if (nb.isNotEmpty()) qOf(sortedCopy(nb), 0.5) else null
            }
        }
        val ai = ArrayList<Int>(); val wasOut = ArrayList<Boolean>()
        base.forEachIndexed { i, x -> if (x != null) { ai.add(i); wasOut.add(!inr[i]) } }
        val a = ai.map { base[it]!! }
        val med = rollMedian(a, 11); val dev = a.mapIndexed { i, x -> x - med[i] }; val qd = rollQD(dev, 91)
        val out = ArrayList<Double>(); val fix = ArrayList<Int>(); val src = ArrayList<Int>()
        val put = { v: Double, k: Int, i: Int -> out.add(v); fix.add(k); src.add(ai[i]) }
        var fixed = kinds.range
        var i = 0
        while (i < a.size) {
            val m = med[i]; val thr = max(0.12 * m, 5.2 * qd[i]); val x = a[i]
            val nx = a.getOrNull(i + 1)
            when {
                abs(x - m) <= thr -> put(x, if (wasOut[i]) 5 else 0, i)
                abs(x / 2 - m) <= thr && x > m -> { fixed++; kinds.missed++; put(x / 2, 1, i); put(x / 2, 1, i) }
                nx != null && x < m && abs(x + nx - m) <= thr -> { fixed++; kinds.extra++; put(x + nx, 2, i); i++ }
                nx != null && x < m && nx > med[i + 1] && abs(nx - med[i + 1]) > max(0.12 * med[i + 1], 5.2 * qd[i + 1]) -> {
                    fixed += 2; kinds.ectopic++; val e = (x + nx) / 2; put(e, 3, i); put(e, 3, i + 1); i++
                }
                else -> { fixed++; kinds.other++; put(m, 4, i) }
            }
            i++
        }
        return Clean(out, if (n0 > 0) fixed.toDouble() / n0 else 0.0, n0, kinds, fix, src)
    }

    // ---------- the spectrum ----------
    // Lomb–Scargle periodogram of the beats against their own times, linear trend removed. Scaled so the bands add up
    // to the variance of the series, giving band powers in ms² comparable with the usual software.
    class Spectrum(val f: List<Double>, val p: List<Double>, val df: Double, val dur: Double)

    fun lombScargle(rr: List<Double>, fmax: Double = 0.5, df: Double = 0.002): Spectrum? {
        val n = rr.size
        if (n < 20) return null
        val t = DoubleArray(n)
        var acc = 0.0
        for (i in 0 until n) { acc += rr[i] / 1000; t[i] = acc }
        // detrend
        val mt = acc / 2
        var sx = 0.0; var sy = 0.0; var sxx = 0.0; var sxy = 0.0
        for (i in 0 until n) { sx += t[i]; sy += rr[i]; sxx += t[i] * t[i]; sxy += t[i] * rr[i] }
        val den = n * sxx - sx * sx
        val sl = (n * sxy - sx * sy) / (if (den != 0.0) den else 1.0); val ic = (sy - sl * sx) / n
        val y = DoubleArray(n)
        var v = 0.0
        for (i in 0 until n) { y[i] = rr[i] - (ic + sl * t[i]); v += y[i] * y[i] }
        v /= max(1, n - 1)
        val fs = ArrayList<Double>(); val P = ArrayList<Double>()
        var f = df
        while (f <= fmax + 1e-9) {
            val w = 2 * PI * f
            var s2 = 0.0; var c2 = 0.0
            for (i in 0 until n) { s2 += sin(2 * w * t[i]); c2 += cos(2 * w * t[i]) }
            val tau = atan2(s2, c2) / (2 * w)
            var yc = 0.0; var ys = 0.0; var cc = 0.0; var ss = 0.0
            for (i in 0 until n) { val a = w * (t[i] - tau); val c = cos(a); val s = sin(a); yc += y[i] * c; ys += y[i] * s; cc += c * c; ss += s * s }
            fs.add(f); P.add(0.5 * (yc * yc / (if (cc != 0.0) cc else 1.0) + ys * ys / (if (ss != 0.0) ss else 1.0)))
            f += df
        }
        val tot = P.sum() * df; val k = if (tot != 0.0) v / tot else 0.0
        return Spectrum(fs, P.map { it * k }, df, mt * 2)
    }

    fun bandPower(S: Spectrum, band: Pair<Double, Double>): Double {
        var s = 0.0
        for (i in S.f.indices) if (S.f[i] >= band.first && S.f[i] < band.second) s += S.p[i] * S.df
        return s
    }

    // The dominant frequency between a and b Hz, refined between grid points, and how clearly it stands out (its
    // power over the median in that range; infinite when the median is zero). null when there is no clear peak.
    data class Peak(val f: Double, val prom: Double)
    fun peakFreq(S: Spectrum, a: Double, b: Double, minProm: Double = 2.5): Peak? {
        var bi = -1; var bp = -1.0
        val inr = ArrayList<Double>()
        for (i in S.f.indices) if (S.f[i] >= a && S.f[i] <= b) { inr.add(S.p[i]); if (S.p[i] > bp) { bp = S.p[i]; bi = i } }
        if (bi < 1 || bi >= S.f.size - 1 || inr.isEmpty()) return null
        val md = qOf(sortedCopy(inr), 0.5)!!; val prom = if (md != 0.0) bp / md else Double.POSITIVE_INFINITY
        if (prom < minProm) return null
        val y0 = S.p[bi - 1]; val y1 = S.p[bi]; val y2 = S.p[bi + 1]; val den = y0 - 2 * y1 + y2
        val off = if (den != 0.0) Stats.clamp(0.5 * (y0 - y2) / den, -0.5, 0.5) else 0.0
        return Peak(S.f[bi] + off * S.df, prom)
    }

    // ---------- one reading, in full ----------
    // From the raw beats of a recording: time-domain, Poincaré and, when long enough, frequency-domain measures and
    // the breathing rate. Durations follow the Task Force: HF needs about a minute, LF two. null under 30 clean beats.
    // spectrum = false leaves the frequency measures out: for a long session in mixed states they mean nothing.
    // hf is set when the spectrum was read (dur ≥ 55 s), lf with lfhf and lfnu when dur ≥ 110 s, br and brProm
    // when breathing shows as a clear peak; hasLf tells an lfhf left out from an lfhf with no value.
    data class Metrics(
        val n: Int, val beats: Int, val dur: Double, val rr: Double, val hr: Double, val rmssd: Double, val ln: Double,
        val sdnn: Double, val pnn50: Double, val sd1: Double, val sd2: Double, val ratio: Double?, val q: Long, val kinds: Kinds,
        val minHr: Double, val maxHr: Double,
        val hf: Double? = null, val hasLf: Boolean = false, val lf: Double? = null, val lfhf: Double? = null, val lfnu: Double? = null,
        val br: Double? = null, val brProm: Double? = null,
    )

    fun hrvMetrics(raw: List<Double?>?, spectrum: Boolean = true): Metrics? {
        val C = rrClean(raw); val rr = C.rr; val n = rr.size
        if (n < 30) return null
        val m = Stats.mean(rr)!!; val dur = rr.sum() / 1000
        var ss = 0.0; var n50 = 0
        val d = ArrayList<Double>()
        for (i in 1 until n) { val x = rr[i] - rr[i - 1]; d.add(x); ss += x * x; if (abs(x) > 50) n50++ }
        val rm = sqrt(ss / d.size); val sdnn = Stats.sd(rr)!!; val sdsd = Stats.sd(d) ?: 0.0
        val sd1 = sqrt(0.5) * sdsd; val sd2 = sqrt(max(0.0, 2 * sdnn * sdnn - 0.5 * sdsd * sdsd))
        var out = Metrics(
            C.n, n, dur, m, 60000 / m, rm, ln(rm), sdnn, n50.toDouble() / d.size * 100, sd1, sd2, if (sd2 != 0.0) sd1 / sd2 else null,
            Math.round((1 - C.bad) * 100), C.kinds, 60000 / rr.max(), 60000 / rr.min(),
        )
        if (spectrum && dur >= 55) {
            val S = lombScargle(rr)
            if (S != null) {
                val hf = bandPower(S, BAND["hf"]!!)
                out = out.copy(hf = hf)
                if (dur >= 110) {
                    val lf = bandPower(S, BAND["lf"]!!)
                    out = out.copy(hasLf = true, lf = lf, lfhf = if (hf != 0.0) lf / hf else null, lfnu = if (lf + hf != 0.0) lf / (lf + hf) * 100 else null)
                }
                // Breathing shows as the strongest rhythm between 6 and 30 breaths a minute.
                peakFreq(S, 0.1, 0.5)?.let { out = out.copy(br = it.f * 60, brProm = it.prom) }
            }
        }
        return out
    }

    // ---------- a stretch of already-corrected beats ----------
    // The time-domain and Poincaré measures of rr[i0..i1), exactly as hrvMetrics computes them, without correcting
    // again (the explorer corrects once, then reads any window of the result). null under 10 beats.
    data class Window(
        val n: Int, val dur: Double, val rr: Double, val hr: Double, val rmssd: Double, val ln: Double, val sdnn: Double,
        val pnn50: Double, val sd1: Double, val sd2: Double, val minHr: Double, val maxHr: Double,
    )
    fun rrStats(rr: List<Double>, i0: Int = 0, i1: Int = rr.size): Window? {
        val n = i1 - i0
        if (n < 10) return null
        var s = 0.0; var ss = 0.0; var d2 = 0.0; var dsum = 0.0; var n50 = 0
        var lo = Double.POSITIVE_INFINITY; var hi = Double.NEGATIVE_INFINITY
        for (i in i0 until i1) {
            val x = rr[i]; s += x; ss += x * x; if (x < lo) lo = x; if (x > hi) hi = x
            if (i > i0) { val d = x - rr[i - 1]; d2 += d * d; dsum += d; if (abs(d) > 50) n50++ }
        }
        val m = s / n; val sdnn = sqrt(max(0.0, (ss - n * m * m) / (n - 1))); val nd = n - 1
        val rmssd = sqrt(d2 / nd); val sdsd = sqrt(max(0.0, (d2 - dsum * dsum / nd) / (nd - 1)))
        val sd1 = SQRT1_2 * sdsd; val sd2 = sqrt(max(0.0, 2 * sdnn * sdnn - 0.5 * sdsd * sdsd))
        return Window(n, s / 1000, m, 60000 / m, rmssd, ln(rmssd), sdnn, n50.toDouble() / nd * 100, sd1, sd2, 60000 / hi, 60000 / lo)
    }
    private val SQRT1_2 = sqrt(0.5)

    // RMSSD over the w beats ending at each beat: how beat-to-beat variability moves through a recording.
    fun rollingRmssd(rr: List<Double>, w: Int = 30): List<Double?> {
        val out = arrayOfNulls<Double>(rr.size)
        var acc = 0.0
        val d = { i: Int -> rr[i] - rr[i - 1] }
        for (i in 1 until rr.size) {
            acc += d(i) * d(i)
            if (i > w) acc -= d(i - w) * d(i - w)
            if (i >= w) out[i] = sqrt(max(0.0, acc) / w)
        }
        return out.toList()
    }

    // ---------- live helpers ----------
    // Beat-to-beat heart rate with a time for each beat, from the strap's intervals: times come from the intervals
    // themselves (the heart's own clock), anchored to the moment the last one arrived, so they never drift.
    data class Beat(val t: Double, val hr: Double)
    fun beatTimes(rr: List<Double>, endMs: Double): List<Beat> {
        val out = arrayOfNulls<Beat>(rr.size)
        var t = endMs
        for (i in rr.indices.reversed()) { out[i] = Beat(t, 60000 / rr[i]); t -= rr[i] }
        return out.map { it!! }
    }

    // Respiratory sinus arrhythmia during paced breathing: in each breath (start times from the pacer), the highest
    // minus the lowest beat-to-beat heart rate. The mean over full breaths is the classic biofeedback amplitude.
    data class Rsa(val amp: Double, val n: Int, val all: List<Double>)
    fun rsaCycles(beats: List<Beat>, t0: Double, period: Double): Rsa? {
        if (beats.isEmpty()) return null
        class Cyc(var lo: Double, var hi: Double, var n: Int)
        val by = LinkedHashMap<Long, Cyc>()
        for ((t, h) in beats) {
            val c = floor((t - t0) / period).toLong()
            if (c < 0) continue
            val x = by.getOrPut(c) { Cyc(Double.POSITIVE_INFINITY, Double.NEGATIVE_INFINITY, 0) }
            x.lo = min(x.lo, h); x.hi = max(x.hi, h); x.n++
        }
        val last = floor((beats.maxOf { it.t } - t0) / period).toLong()
        val amps = by.filter { (c, x) -> c < last && x.n >= 3 }.map { (_, x) -> x.hi - x.lo }
        return if (amps.isNotEmpty()) Rsa(Stats.mean(amps)!!, amps.size, amps) else null
    }

    // How much of the variability sits at the breathing rate: power within ±0.015 Hz of it, over all power from
    // 0.0033 to 0.4 Hz. Near 1 when heart rate rises and falls smoothly with each slow breath (resonance).
    fun rhythmShare(rr: List<Double?>?, fBreath: Double?): Double? {
        val S = lombScargle(rrClean(rr).rr, 0.4, 0.002)
        if (S == null || fBreath == null || fBreath == 0.0) return null
        val tot = bandPower(S, 0.0033 to 0.4); val at = bandPower(S, (fBreath - 0.015) to (fBreath + 0.015))
        return if (tot != 0.0) at / tot else null
    }

    // ---------- reading a number against your own history ----------
    // z against your own values, where today sits among them, and a plain word for it. Under 7 values there is no
    // usual yet. |z| < 1 is your usual day-to-day spread; beyond 2 is unusual for you. Values in the history that are
    // not finite numbers are left out.
    data class Versus(
        val n: Int, val word: String?, val m: Double? = null, val s: Double? = null, val z: Double? = null, val pct: Long? = null,
        val lo: Double? = null, val hi: Double? = null, val rec: String? = null,
    )
    fun versus(v: Double?, hist: List<Any?>?): Versus {
        val h = (hist ?: emptyList()).filterIsInstance<Double>().filter { it.isFinite() }
        if (v == null || h.size < 7) return Versus(h.size, null)
        val m = Stats.mean(h)!!; val s = Stats.sd(h) ?: 0.0; val z = if (s != 0.0) (v - m) / s else 0.0
        val below = h.count { it < v }
        val word = if (abs(z) < 1) "usual" else if (z >= 2) "very high" else if (z > 0) "high" else if (z <= -2) "very low" else "low"
        val lo = h.min(); val hi = h.max()
        return Versus(h.size, word, m, s, z, Math.round(below.toDouble() / h.size * 100), lo, hi, if (v > hi) "highest" else if (v < lo) "lowest" else null)
    }
}
