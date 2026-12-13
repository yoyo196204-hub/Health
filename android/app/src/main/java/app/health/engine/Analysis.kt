package app.health.engine

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

// One strap recording, read the way dedicated HRV software reads it, as analysis.js works it out. Pure functions,
// line for line with analysis.js; test/parity.js checks both give the same figures (ParityTest.kt rec()).
//
// A recording keeps the beats exactly as the strap sent them (RR in its own 1/1024 s units) and, for each Bluetooth
// packet, which beat it ended on and when the phone received it. From those:
//  - the clock: beat times come from the intervals themselves (the heart's own clock); the packet times only find
//    where beats were lost in transit (time moved on with no beats), which becomes a gap that no beat-to-beat
//    difference is ever taken across;
//  - the corrected series: artefacts corrected as Beats.rrClean does, then your edits on top, which never change
//    what was recorded: a trim, stretches excluded, a single beat dropped or kept as recorded;
//  - runs: the stretches of included, contiguous beats. Every measure is worked out over runs.
// Measures and minimum lengths follow the Task Force (1996) and Shaffer & Ginsberg (2017); DFA follows Peng (1995),
// with α1 thresholds from Rogers (2021); the 30:15 ratio from Ewing (1978, 1985); TRIMP from Edwards (1993).
object Analysis {
    const val SX_GAP = 0.7   // seconds the packet clock may run ahead of the beats before it counts as beats lost

    // A recording as rec.js keeps it (cleanRec): beats in the strap's 1/1024 s (ru) or, for older recordings, ms (rr);
    // packets as [index of the last beat in it, ms from the start at arrival]; and your edits.
    data class Packet(val i: Int, val ms: Double)
    data class Rec(
        val rr: List<Double>? = null, val ru: List<Double>? = null, val pk: List<Packet> = emptyList(),
        val trim: Pair<Double, Double>? = null, val ex: List<Pair<Double, Double>> = emptyList(), val beat: Map<Int, String> = emptyMap(),
    )

    // ---------- the recording as beats on a clock ----------
    fun recRaw(r: Rec): List<Double> {
        if (!r.ru.isNullOrEmpty()) return r.ru.map { it * 1000 / 1024 }
        return r.rr?.toList() ?: emptyList()
    }

    // End time of every raw beat, in seconds from the recording's start, and the gaps where beats were lost.
    class Clock(val E: DoubleArray, val gaps: List<Pair<Double, Double>>)
    fun recClock(r: Rec, raw: List<Double>): Clock {
        val n = raw.size; val E = DoubleArray(n); val gaps = ArrayList<Pair<Double, Double>>()
        var acc = 0.0
        for (i in 0 until n) { acc += raw[i] / 1000; E[i] = acc }
        val pk = r.pk.filter { it.i >= 0 && it.i < n && it.ms.isFinite() }
        if (pk.size < 2) return Clock(E, gaps)
        // off: how far the packet clock runs ahead of the beat clock. A jump of more than SX_GAP that holds for this
        // packet and the next two (or as many as remain) is beats that never arrived; the gap is the smallest lead
        // among them, so jitter never adds time. A late packet alone is not a gap. off follows the clocks slowly.
        var off = pk[0].ms / 1000 - E[pk[0].i]; var lastI = pk[0].i
        val lead = { j: Int -> pk[j].ms / 1000 - E[pk[j].i] - off }
        for (j in 1 until pk.size) {
            val i = pk[j].i
            if (i <= lastI) continue
            var jump = Double.POSITIVE_INFINITY
            for (q in j until min(pk.size, j + 3)) if (pk[q].i > lastI) jump = min(jump, lead(q))
            if (jump > SX_GAP && jump < Double.POSITIVE_INFINITY) {
                // Everything from the first beat of this packet on moves later by the jump.
                val g0 = E[lastI]
                gaps.add(g0 to g0 + jump)
                for (k in lastI + 1 until n) E[k] += jump
            } else { val l = lead(j); if (abs(l) < SX_GAP) off += 0.02 * l }
            lastI = i
        }
        return Clock(E, gaps)
    }
    fun inSpans(t: Double, spans: List<Pair<Double, Double>>): Boolean = spans.any { (a, b) -> t >= a && t < b }
    fun lowerBound(T: DoubleArray, v: Double): Int {
        var lo = 0; var hi = T.size
        while (lo < hi) { val m = (lo + hi) shr 1; if (T[m] < v) lo = m + 1 else hi = m }
        return lo
    }

    // The series every measure reads: corrected beats with their times, what was done to each, which are included.
    // fix: 0 as recorded, 1 missed, 2 extra, 3 ectopic, 4 irregular, 5 out of range, 6 kept as recorded by you.
    class Series(
        val raw: List<Double>, val E: DoubleArray, val rr: List<Double>, val T: DoubleArray, val fix: IntArray, val src: IntArray,
        val inc: BooleanArray, val runs: List<Pair<Int, Int>>, val gaps: List<Pair<Double, Double>>, val dur: Double, val C: Beats.Clean, val n: Int,
    )

    fun recSeries(r: Rec): Series? {
        val raw = recRaw(r); val n0 = raw.size
        if (n0 < 3) return null
        val clock = recClock(r, raw); val E = clock.E; val C = Beats.rrClean(raw); val ov = r.beat
        // Groups: the corrected beats that came from one raw beat, and the raw beats each group covers.
        class Group(val s: Int, val k0: Int, var k1: Int, var e: Int = 0)
        val G = ArrayList<Group>()
        for (k in C.rr.indices) {
            if (k > 0 && C.src[k] == C.src[k - 1]) { G.last().k1 = k + 1; continue }
            G.add(Group(C.src[k], k, k + 1))
        }
        G.forEachIndexed { j, g -> g.e = if (j + 1 < G.size) G[j + 1].s else n0 }
        val rr = ArrayList<Double>(); val fix = ArrayList<Int>(); val src = ArrayList<Int>(); val T = ArrayList<Double>(); val drop = ArrayList<Boolean>()
        for (g in G) {
            var keep = false; var dr = false
            for (i in g.s until g.e) { if (ov[i] == "keep") keep = true; if (ov[i] == "drop") dr = true }
            val fixed = (g.k0 until g.k1).any { C.fix[it] != 0 }
            if (keep && fixed) {
                for (i in g.s until g.e) { rr.add(raw[i]); fix.add(6); src.add(i); T.add(E[i]); drop.add(dr) }
                continue
            }
            var t = E[g.s] - raw[g.s] / 1000
            for (k in g.k0 until g.k1) { t += C.rr[k] / 1000; rr.add(C.rr[k]); fix.add(C.fix[k]); src.add(g.s); T.add(t); drop.add(dr) }
        }
        val n = rr.size; val dur = max(E[n0 - 1], if (n > 0) T[n - 1] else 0.0)
        val trim = r.trim; val ex = r.ex
        val inc = BooleanArray(n) { k ->
            val c = T[k] - rr[k] / 2000
            !(drop[k] || (trim != null && (c < trim.first || c > trim.second)) || inSpans(c, ex))
        }
        // Runs of included beats that follow each other with no time between them.
        val runs = ArrayList<Pair<Int, Int>>()
        var a = -1
        for (k in 0..n) {
            val cont = k < n && inc[k] && a >= 0 && abs(T[k] - rr[k] / 1000 - T[k - 1]) < 0.25
            if (k < n && inc[k] && a < 0) { a = k; continue }
            if (cont) continue
            if (a >= 0) runs.add(a to k)
            a = if (k < n && inc[k]) k else -1
        }
        return Series(raw, E, rr, T.toDoubleArray(), fix.toIntArray(), src.toIntArray(), inc, runs, clock.gaps, dur, C, n)
    }

    fun runsIn(X: Series, a: Int = 0, b: Int = X.n): List<Pair<Int, Int>> {
        val out = ArrayList<Pair<Int, Int>>()
        for ((i0, i1) in X.runs) { val x = max(a, i0); val y = min(b, i1); if (y > x) out.add(x to y) }
        return out
    }
    // Corrected-beat index range whose beat centres fall in [t0, t1) seconds.
    fun idxAt(X: Series, t0: Double, t1: Double): Pair<Int, Int> {
        val c = { k: Int -> X.T[k] - X.rr[k] / 2000 }
        var lo = 0; var hi = X.n
        while (lo < hi) { val m = (lo + hi) shr 1; if (c(m) < t0) lo = m + 1 else hi = m }
        var lo2 = lo; var hi2 = X.n
        while (lo2 < hi2) { val m = (lo2 + hi2) shr 1; if (c(m) < t1) lo2 = m + 1 else hi2 = m }
        return lo to lo2
    }

    // ---------- the measures ----------
    // Time domain and Poincaré over runs. Successive differences only inside a run. null under 10 beats or 5 differences.
    data class RunStats(
        val n: Int, val nd: Int, val dur: Double, val rr: Double, val hr: Double, val rmssd: Double, val ln: Double, val sdnn: Double,
        val sdsd: Double, val pnn50: Double, val pnn20: Double, val sd1: Double, val sd2: Double, val ratio: Double?, val cv: Double,
        val minHr: Double, val maxHr: Double,
    )
    fun statsRuns(rr: List<Double>, runs: List<Pair<Int, Int>>): RunStats? {
        var n = 0; var s = 0.0; var ss = 0.0; var nd = 0; var d2 = 0.0; var dsum = 0.0; var n50 = 0; var n20 = 0
        var lo = Double.POSITIVE_INFINITY; var hi = Double.NEGATIVE_INFINITY
        for ((a, b) in runs) for (i in a until b) {
            val x = rr[i]; n++; s += x; ss += x * x; if (x < lo) lo = x; if (x > hi) hi = x
            if (i > a) { val d = x - rr[i - 1]; nd++; d2 += d * d; dsum += d; val ad = abs(d); if (ad > 50) n50++; if (ad > 20) n20++ }
        }
        if (n < 10 || nd < 5) return null
        val m = s / n; val sdnn = sqrt(max(0.0, (ss - n * m * m) / (n - 1))); val rmssd = sqrt(d2 / nd)
        val sdsd = sqrt(max(0.0, (d2 - dsum * dsum / nd) / max(1, nd - 1)))
        val sd1 = SQRT1_2 * sdsd; val sd2 = sqrt(max(0.0, 2 * sdnn * sdnn - 0.5 * sdsd * sdsd))
        return RunStats(n, nd, s / 1000, m, 60000 / m, rmssd, ln(rmssd), sdnn, sdsd, n50.toDouble() / nd * 100, n20.toDouble() / nd * 100,
            sd1, sd2, if (sd2 != 0.0) sd1 / sd2 else null, sdnn / m * 100, 60000 / hi, 60000 / lo)
    }
    private val SQRT1_2 = sqrt(0.5)

    // HRV triangular index: all beats over the height of their histogram's tallest bin (1/128 s bins, Task Force).
    fun triIndex(rr: List<Double>, runs: List<Pair<Int, Int>>): Double? {
        val h = HashMap<Double, Int>()
        var n = 0
        for ((a, b) in runs) for (i in a until b) { val bin = floor(rr[i] / 7.8125); h[bin] = (h[bin] ?: 0) + 1; n++ }
        val top = max(0, h.values.maxOrNull() ?: 0)
        return if (top != 0) n.toDouble() / top else null
    }

    // Lomb–Scargle periodogram of values y sampled at times t (s), linear trend removed, scaled so the bands add up
    // to the variance: no resampling, and gaps are simply time with no samples.
    fun lombScargleT(t: List<Double>, y0: List<Double>, fmax: Double = 0.5, df: Double = 0.002): Beats.Spectrum? {
        val n = t.size
        if (n < 20) return null
        var sx = 0.0; var sy = 0.0; var sxx = 0.0; var sxy = 0.0
        for (i in 0 until n) { sx += t[i]; sy += y0[i]; sxx += t[i] * t[i]; sxy += t[i] * y0[i] }
        val den = n * sxx - sx * sx
        val sl = (n * sxy - sx * sy) / (if (den != 0.0) den else 1.0); val ic = (sy - sl * sx) / n
        val y = DoubleArray(n)
        var v = 0.0
        for (i in 0 until n) { y[i] = y0[i] - (ic + sl * t[i]); v += y[i] * y[i] }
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
        return Beats.Spectrum(fs, P.map { it * k }, df, t[n - 1] - t[0])
    }
    fun specOf(X: Series, runs: List<Pair<Int, Int>>, fmax: Double = 0.45, df: Double = 0.002): Beats.Spectrum? {
        val t = ArrayList<Double>(); val y = ArrayList<Double>()
        for ((a, b) in runs) for (i in a until b) { t.add(X.T[i]); y.add(X.rr[i]) }
        return lombScargleT(t, y, fmax, df)
    }

    // Detrended fluctuation analysis: the scaling exponent over box sizes lo..hi beats.
    fun dfaAlpha(rr: List<Double>, lo: Int, hi: Int): Double? {
        val n = rr.size
        if (n < hi * 4 || n < 60) return null
        val m = Stats.mean(rr)!!
        var acc = 0.0
        val Y = DoubleArray(n) { acc += rr[it] - m; acc }
        val pts = ArrayList<Pair<Double, Double>>()
        for (s in lo..hi) {
            val boxes = n / s
            if (boxes < 4) continue
            var f = 0.0
            val sd = s.toDouble(); val sx = sd * (sd - 1) / 2; val sxx = (sd - 1) * sd * (2 * sd - 1) / 6; val d = sd * sxx - sx * sx
            for (b in 0 until boxes) {
                var sy = 0.0; var sxy = 0.0
                for (i in 0 until s) { val v = Y[b * s + i]; sy += v; sxy += i * v }
                val sl = (sd * sxy - sx * sy) / d; val ic = (sy - sl * sx) / sd
                for (i in 0 until s) { val r = Y[b * s + i] - (ic + sl * i); f += r * r }
            }
            pts.add(log10(sd) to log10(sqrt(f / (boxes * sd))))
        }
        val fit = if (pts.size >= 3) Stats.linfit(pts) else null
        return if (fit != null && fit.m.isFinite()) fit.m else null
    }
    fun concat(rr: List<Double>, runs: List<Pair<Int, Int>>): List<Double> {
        val o = ArrayList<Double>()
        for ((a, b) in runs) for (i in a until b) o.add(rr[i])
        return o
    }
    data class Fixed(val f: Int, val n: Int, val share: Double)
    fun fixedIn(X: Series, runs: List<Pair<Int, Int>>): Fixed {
        var f = 0; var n = 0
        for ((a, b) in runs) for (i in a until b) { n++; if (X.fix[i] != 0 && X.fix[i] != 6) f++ }
        return Fixed(f, n, if (n > 0) f.toDouble() / n else 0.0)
    }

    // Everything for beats [a, b) of a series. Each measure is set only when the stretch is long enough for it to mean
    // something: tri from 240 s (hasTri), α1 from 100 beats, α2 from 300; with the spectrum, hf from 55 s, lf, lfhf,
    // lfnu and hfnu from 110 s (hasLf), vlf and tp from 290 s (hasVlf), br and hfPeak when breathing shows as a clear
    // peak, lfPeak from 110 s when LF has one.
    data class Result(
        val stats: RunStats, val span: Double, val q: Long, val fixed: Int, val runs: Int,
        val hasTri: Boolean = false, val tri: Double? = null, val a1: Double? = null, val a2: Double? = null,
        val spec: Beats.Spectrum? = null, val hf: Double? = null,
        val hasLf: Boolean = false, val lf: Double? = null, val lfhf: Double? = null, val lfnu: Double? = null, val hfnu: Double? = null,
        val hasVlf: Boolean = false, val vlf: Double? = null, val tp: Double? = null,
        val br: Double? = null, val hfPeak: Double? = null, val lfPeak: Double? = null,
    )

    fun analyse(X: Series, a: Int = 0, b: Int = X.n, spectrum: Boolean = true): Result? {
        val runs = runsIn(X, a, b); val M = statsRuns(X.rr, runs) ?: return null
        val F = fixedIn(X, runs); val span = if (b > a) X.T[b - 1] - (X.T[a] - X.rr[a] / 1000) else 0.0
        var out = Result(M, span, Math.round((1 - F.share) * 100), F.f, runs.size)
        if (M.dur >= 240) out = out.copy(hasTri = true, tri = triIndex(X.rr, runs))
        val flat = concat(X.rr, runs)
        if (flat.size >= 100) dfaAlpha(flat, 4, 16)?.let { out = out.copy(a1 = it) }
        if (flat.size >= 300) dfaAlpha(flat, 16, 64)?.let { out = out.copy(a2 = it) }
        if (spectrum && M.dur >= 55) {
            val S = specOf(X, runs)
            if (S != null) {
                val hf = Beats.bandPower(S, Beats.BAND["hf"]!!)
                out = out.copy(spec = S, hf = hf)
                var lf: Double? = null
                if (M.dur >= 110) {
                    val l = Beats.bandPower(S, Beats.BAND["lf"]!!); lf = l
                    val lfnu = if (l + hf != 0.0) l / (l + hf) * 100 else null
                    out = out.copy(hasLf = true, lf = l, lfhf = if (hf != 0.0) l / hf else null, lfnu = lfnu, hfnu = lfnu?.let { 100 - it })
                }
                if (M.dur >= 290) { val vlf = Beats.bandPower(S, Beats.BAND["vlf"]!!); out = out.copy(hasVlf = true, vlf = vlf, tp = vlf + (lf ?: 0.0) + hf) }
                Beats.peakFreq(S, 0.1, 0.45)?.let { out = out.copy(br = it.f * 60, hfPeak = it.f) }
                val lp = if (M.dur >= 110) Beats.peakFreq(S, 0.04, 0.15, 2.0) else null
                if (lp != null) out = out.copy(lfPeak = lp.f)
            }
        }
        return out
    }

    // ---------- through the recording ----------
    // Minute by minute: heart rate, its range, RMSSD, SDNN, pNN50 and how many beats needed correcting.
    data class Minute(
        val m: Int, val a: Int, val b: Int, val n: Int, val out: Int, val hr: Double?, val minHr: Double?, val maxHr: Double?,
        val rmssd: Double?, val sdnn: Double?, val pnn50: Double?, val q: Long?,
    )
    fun perMinute(X: Series): List<Minute> {
        val out = ArrayList<Minute>(); val mins = ceil(X.dur / 60 - 1e-6).toInt()
        for (m in 0 until mins) {
            val (a, b) = idxAt(X, m * 60.0, (m + 1) * 60.0); val runs = runsIn(X, a, b); val M = statsRuns(X.rr, runs); val F = fixedIn(X, runs)
            val all = max(0, b - a)
            out.add(Minute(m, a, b, F.n, all - F.n, M?.hr, M?.minHr, M?.maxHr, M?.rmssd, M?.sdnn, M?.pnn50, if (F.n > 0) Math.round((1 - F.share) * 100) else null))
        }
        return out
    }

    // A point every `step` seconds: heart rate and RMSSD over the last `win` seconds, the share of clean beats, α1 over
    // the last two minutes (dropped when over 5% of its beats needed correcting, as in the exercise studies) and, at
    // rest, the breathing rate over the last minute.
    data class Point(val t: Double, val hr: Double?, val rmssd: Double?, val q: Long?, val a1: Double?, val br: Double?)
    fun timeline(X: Series, step0: Double = 15.0, win: Double = 60.0, a1: Boolean = true, br: Boolean = true): List<Point> {
        val out = ArrayList<Point>()
        var step = step0
        if (X.dur > 7200) step = max(step, ceil(X.dur / 480))
        var t = min(win, X.dur)
        while (t <= X.dur + 1e-6) {
            val (a, b) = idxAt(X, t - win, t); val runs = runsIn(X, a, b); val M = statsRuns(X.rr, runs); val F = fixedIn(X, runs)
            var pa1: Double? = null; var pbr: Double? = null
            if (a1 && t >= 120) {
                val (c, d) = idxAt(X, t - 120, t); val r2 = runsIn(X, c, d); val F2 = fixedIn(X, r2)
                if (F2.n >= 100 && F2.share <= 0.05) { val v = dfaAlpha(concat(X.rr, r2), 4, 16); if (v != null && v > 0.1 && v < 2.5) pa1 = v }
            }
            if (br && M != null && M.dur >= 50) { val S = specOf(X, runs, 0.5, 0.004); val pk = S?.let { Beats.peakFreq(it, 0.1, 0.5) }; if (pk != null) pbr = pk.f * 60 }
            out.add(Point(t, M?.hr, M?.rmssd, if (F.n > 0) Math.round((1 - F.share) * 100) else null, pa1, pbr))
            t += step
        }
        return out
    }

    // ---------- what particular tests measure ----------
    // The 30:15 ratio after standing up (Ewing 1978): the longest interval around the 30th beat over the shortest
    // around the 15th, counted from the moment of standing. Ewing 1985: 1.04 or more normal, 1.01–1.03 borderline,
    // 1.00 or less abnormal, in a supervised lying-to-standing test; it falls with age.
    data class Ratio3015(val r: Double, val short: Double, val long: Double)
    fun ratio3015(X: Series, standS: Double): Ratio3015? {
        val (k0) = idxAt(X, standS, X.dur + 1)
        val pick = { i0: Int, i1: Int -> val v = ArrayList<Double>(); for (k in k0 + i0..min(X.n - 1, k0 + i1)) if (X.inc[k]) v.add(X.rr[k]); v }
        val s15 = pick(10, 20); val l30 = pick(25, 35)
        if (s15.size < 5 || l30.size < 5) return null
        return Ratio3015(l30.max() / s15.min(), s15.min(), l30.max())
    }
    // Time in each tenth of maximum heart rate from 50% up (s), and Edwards' TRIMP (minutes × 1 to 5 by zone).
    data class Load(val z: List<Double>, val trimp: Double)
    fun hrLoad(X: Series, hrMax: Double): Load {
        val z = DoubleArray(5)
        for ((a, b) in X.runs) for (k in a until b) {
            val f = 60000 / X.rr[k] / hrMax
            if (f >= 0.5) z[min(4, floor((f - 0.5) * 10).toInt())] += X.rr[k] / 1000
        }
        var trimp = 0.0
        z.forEachIndexed { i, v -> trimp += v / 60 * (i + 1) }
        return Load(z.toList(), trimp)
    }
    // Heart rate where α1 crosses a level (0.75 for the first threshold, 0.5 for the second), from timeline points:
    // a straight line of α1 on heart rate through the points around it, only when the session crossed it.
    data class Cross(val hr: Long, val r: Double, val n: Int)
    fun a1Cross(pts: List<Point>, level: Double): Cross? {
        val w = pts.filter { it.a1 != null && it.hr != null && it.a1 >= level - 0.35 && it.a1 <= level + 0.35 }.map { it.hr!! to it.a1!! }
        if (w.size < 6 || w.none { it.second > level + 0.05 } || w.none { it.second < level - 0.05 }) return null
        val hrs = w.map { it.first }
        if (hrs.max() - hrs.min() < 10) return null
        val r = Stats.pearson(w); val fit = Stats.linfit(w)
        if (r == null || r > -0.6 || fit == null || fit.m >= 0) return null
        val hr = (level - fit.b) / fit.m
        return if (hr >= hrs.min() - 5 && hr <= hrs.max() + 5) Cross(Math.round(hr), r, w.size) else null
    }

    // ---------- reading a value against your own ----------
    // ln RMSSD against the person's earlier readings of the same kind and position: their mean, its SD, the smallest
    // worthwhile change (half an SD: Plews 2012, Buchheit 2014) and where today falls. Only n under 7 values (word
    // null). Values in the history that are not finite numbers are left out.
    data class Own(
        val n: Int, val m: Double? = null, val s: Double? = null, val swc: Double? = null, val z: Double? = null,
        val lo: Double? = null, val hi: Double? = null, val word: String? = null, val cv: Double? = null,
    )
    fun ownRef(v: Double?, hist: List<Any?>?): Own {
        val h = (hist ?: emptyList()).filterIsInstance<Double>().filter { it.isFinite() }
        if (v == null || h.size < 7) return Own(h.size)
        val m = Stats.mean(h)!!; val s = Stats.sd(h) ?: 0.0; val swc = 0.5 * s; val z = if (s != 0.0) (v - m) / s else 0.0
        return Own(h.size, m, s, swc, z, m - swc, m + swc, if (v < m - swc) "below" else if (v > m + swc) "above" else "within", s / abs(m) * 100)
    }
    // Short-term (about 5 minutes, lying) values in healthy adults, pooled across 44 studies (Nunan 2010): mean and SD.
    // A population reference only: people differ widely, and age lowers them (Voss 2015). Your own baseline says more.
    val NORMS = linkedMapOf("rmssd" to (42.0 to 15.0), "sdnn" to (50.0 to 16.0), "lf" to (519.0 to 291.0), "hf" to (657.0 to 777.0), "lfhf" to (2.8 to 2.6))
}
