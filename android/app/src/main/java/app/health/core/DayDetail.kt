package app.health.core

import app.health.engine.*
import app.health.engine.Model.Companion.fmt
import app.health.engine.Model.Companion.jsStr
import app.health.engine.Model.Companion.plural
import app.health.engine.Model.Companion.r1
import app.health.engine.Model.Companion.signed
import app.health.core.TrainSheets.Companion.dur
import kotlin.math.max

/** One day in detail (view-records.js vDayDetail) and one saved morning check (h9.js vHrvInfo): the curve, the night, every reading against your usual. */
@Suppress("UNCHECKED_CAST")
class DayDetail(private val c: Core) {
    private val M get() = c.M
    private fun hm(m: Double) = Insights.hm(m)
    private fun n(x: J?, k: String) = x?.get(k) as? Double
    private fun nz(x: J?, k: String) = n(x, k) ?: 0.0

    internal fun act(a: String, d: Map<String, String>): Boolean {
        when (a) { "dayx" -> { val k = d["k"] ?: c.today; c.open("dayx") { day(k) } }; "hrinfo" -> { val k = d["k"] ?: return true; c.open("hrvinfo") { check(k) } }; else -> return false }
        return true
    }

    // ---------- a day ----------
    private fun day(k: String) = c.drawn("dayx-$k", Text.wdFull(k), "A day in detail", true) {
        val sx = c.sec("sleepx")[k] as? J; val x = c.sec("wx")[k] as? J; val prev = Days.range(28, Days.shift(k, -1))
        fun nav(d: Int): Blocks.Btn? { val to = Days.shift(k, d); return if (to > c.today) null else Blocks.Btn("${if (d < 0) "‹ " else ""}${Text.wdDay(to)}${if (d > 0) " ›" else ""}") { act("dayx", mapOf("k" to to)) } }
        buttons(nav(-1), Blocks.Btn("Timeline") { c.nav("day-${k.replace("-", "")}") }, nav(1))
        val curve = curve(k, sx)
        val seg = (sx?.get("seg") as? List<List<Double>>).orEmpty()
        if (seg.isNotEmpty()) { val on = n(sx, "on"); small("Last night${if (on != null) ", ${hm(on)} to ${hm(n(sx, "off") ?: (on + bed(sx!!)))}" else ""}"); night(sx!!, seg) }
        else if (sx != null) { small("Last night"); val t = listOf("bad" to "awake ${dur(nz(sx, "w"))}", "sleep:40" to "light ${dur(nz(sx, "l"))}", "sleep" to "deep ${dur(nz(sx, "d"))}", "pro" to "REM ${dur(nz(sx, "r"))}")
            if (nz(sx, "w") + nz(sx, "l") + nz(sx, "d") + nz(sx, "r") > 0) { share(listOf(nz(sx, "w"), nz(sx, "l"), nz(sx, "d"), nz(sx, "r")).zip(t.map { it.first })); marks(*t.toTypedArray()) } }
        val rows = ArrayList<List<String>>()
        fun row(l: String, note: String, v: Double?, u: String, good: Int, f: (Double) -> String, hist: (String) -> Double?) {
            if (v == null) return
            val V = Beats.versus(v, prev.map { hist(it) }); val w = V.word; val cls = if (w == null || w == "usual") "" else if (good == 0) "note" else if ((good > 0) == (V.z!! > 0)) "good" else "bad"
            val sub = if (w != null) "usual ${f(V.m!! - V.s!!)}–${f(V.m + V.s)}$u${if (V.rec != null) " · ${V.rec} in ${V.n} days" else ""}" else "${V.n} days so far: a usual needs 7"
            rows.add(listOf(l, "${f(v)}$u${if (w != null) " $w" else ""}", cls, if (note.isNotEmpty()) "$note · $sub" else sub))
        }
        val r0 = { v: Double -> Math.round(v).toString() }; val d1 = { v: Double -> jsStr(r1(v)) }; val f0 = { v: Double -> fmt(v) }
        fun wx(d: String, key: String) = n(c.sec("wx")[d] as? J, key)
        fun w(l: String, key: String, u: String, good: Int, f: (Double) -> String, note: String = "") = row(l, note, n(x, key), u, good, f) { wx(it, key) }
        fun abed(y: J?): Double? { if (y == null || nz(y, "bed") == 0.0 && nz(y, "w") == 0.0) return null; val a = nz(y, "d") + nz(y, "l") + nz(y, "r"); return a / (nz(y, "bed").takeIf { it != 0.0 } ?: (a + nz(y, "w"))) * 100 }
        row("Sleep", "", c.sec("sleep")[k] as? Double, " h", 1, d1) { c.sec("sleep")[it] as? Double }
        row("Asleep while in bed", "", abed(sx), "%", 0, r0) { abed(c.sec("sleepx")[it] as? J) }
        // Stages say how the watch scored the night, and are never judged: it agrees with a sleep lab only moderately.
        if (sx != null && nz(sx, "d") + nz(sx, "r") > 0) for ((l, q) in listOf("Deep sleep" to "d", "REM sleep" to "r")) rows.add(listOf(l, "${r0(nz(sx, q))} min", "", "the watch's estimate"))
        row("Sleeping heart rate", "", n(sx, "hr"), " bpm", -1, r0) { n(c.sec("sleepx")[it] as? J, "hr") }
        row("Lowest in sleep", "", n(sx, "lo"), " bpm", -1, r0) { n(c.sec("sleepx")[it] as? J, "lo") }
        row("Resting heart rate", "", M.restingHR(k, true)?.v, " bpm", -1, r0) { M.restingHR(it)?.v }
        w("Overnight HRV", "hv", " ms", 1, r0); w("Breathing in sleep", "br", "/min", -1, d1); w("Blood oxygen", "o2", "%", 0, d1)
        w("Blood oxygen in sleep", "o2n", "%", 0, d1, n(x, "o2c")?.takeIf { it != 0.0 }?.let { "${plural(it.toInt(), "reading")}, lowest ${jsStr(r1(nz(x, "o2l")))}%" } ?: "")
        if (n(x, "sk") != null) w("Skin temperature in sleep", "sk", " °C", 0, d1) else w("Skin temperature in sleep, change", "skd", " °C", 0, { signed(it, 1) })
        w("Body temperature, highest", "bt", " °C", 0, d1)
        row("Morning HRV (strap)", "", n(c.sec("hrv")[k] as? J, "rmssd"), " ms", 1, r0) { n(c.sec("hrv")[it] as? J, "rmssd") }
        row("Steps", "", c.sec("steps")[k] as? Double, "", 1, f0) { c.sec("steps")[it] as? Double }
        w("Brisk walking", "bm", " min", 1, f0, "minutes at 100+ steps a minute"); w("Climbed", "el", " m", 0, f0); w("Floors", "fl", "", 0, f0); w("Stress", "ss", "", 0, r0, "the watch’s own score")
        w("PAI", "pai", "", 0, r0, "the watch’s own score, last 7 days${n(x, "pat")?.let { "; ${jsStr(it)} today" } ?: ""}")
        if (rows.isNotEmpty()) { small("Against your previous four weeks"); table(*rows.toTypedArray())
            p("Usual is your own average ± one standard deviation over the 28 days before. Beyond it is <i>high</i> or <i>low</i> for you; beyond two is <i>very</i>. Green and red only where the direction has a known meaning.") }
        else text("Nothing from the watch for this day.")
        if (!curve && seg.isEmpty()) text("The 24-hour curve and the stage-by-stage night arrive with the next sync from Health Connect.")
    }
    private fun bed(sx: J) = nz(sx, "bed").takeIf { it != 0.0 } ?: (nz(sx, "d") + nz(sx, "l") + nz(sx, "r") + nz(sx, "w"))
    /** The 24 hours of watch heart rate in 5-minute steps, gaps left as gaps, with sleep shaded, workouts marked and your resting rate as a line. */
    private fun Blocks.curve(k: String, sx: J?): Boolean {
        val h = (c.sec("hrd")[k] as? List<Double?>)?.map { it ?: 0.0 } ?: return false; val ok = h.filter { it != 0.0 }; if (ok.size < 12) return false
        small("Heart rate, 24 hours")
        val W = 300.0; val H = 110.0; val lo = ok.min() - 4; val hi = ok.max() + 4
        fun X(m: Double) = m / 1440 * W
        fun Y(v: Double) = H - 14 - (v - lo) / (hi - lo) * (H - 22)
        val P = Pic(W, H + 6, "Heart rate through the day"); val nx = c.sec("sleepx")[Days.shift(k, 1)] as? J
        n(sx, "off")?.let { val a = max(0.0, nz(sx, "on")); P.rect(X(a), 0.0, X(it) - X(a), H - 12, "sleep", 0.16) }
        n(nx, "on")?.let { if (it < 0) P.rect(X(1440 + it), 0.0, X(-it), H - 12, "sleep", 0.16) }
        val rest = M.restingHR(k)?.v?.takeIf { it > lo && it < hi }; if (rest != null) P.line(0.0, Y(rest), W, Y(rest), "soft", 1.0, true)
        P.path(h.mapIndexed { i, v -> if (v == 0.0) null else X(i * 5 + 2.5) to Y(v) }, "heart", 1.8)
        fun at(t: Double) = java.time.Instant.ofEpochMilli(t.toLong()).atZone(c.zone).let { it.hour * 60.0 + it.minute }
        val ex = (c.sec("ex")[k] as? List<J>).orEmpty().mapNotNull { e -> val s = n(e, "s") ?: return@mapNotNull null; Triple(at(s), (nz(e, "e") - s) / 6e4, if (e["og"] == true || Model.STRENGTH.containsMatchIn(e["k"] as? String ?: "")) "move" else "accent") } +
            (c.sec("cardio")[k] as? List<J>).orEmpty().mapNotNull { e -> n(e, "t")?.takeIf { it != 0.0 && e["m"] == null }?.let { Triple(at(it), nz(e, "dur") / 60, "accent") } }
        for ((a, m, col) in ex) P.rect(X(a), H - 10, max(2.0, X(m)), 6.0, col)
        for (t in listOf(0, 6, 12, 18, 24)) P.text("%02d:00".format(t % 24), X(t * 60.0), H + 2, if (t == 0) "start" else if (t == 24) "end" else "middle")
        pics(P); marks(*listOfNotNull("heart" to "heart rate, 5-min steps", "sleep:40" to "asleep", if (rest != null) "soft" to "resting" else null, if (ex.isNotEmpty()) "accent" to "workout" else null).toTypedArray())
        text("Lowest ${jsStr(ok.min())} bpm at ${hm(h.indexOf(ok.min()) * 5.0)}, highest ${jsStr(ok.max())} at ${hm(h.indexOf(ok.max()) * 5.0)}. ${if (ok.size * 5 >= 1200) "Worn all day." else "Readings across about ${dur(ok.size * 5.0)}."}")
        return true
    }
    /** The night, stage by stage: awake on top, then REM, light and deep, the way sleep labs draw it. */
    private fun Blocks.night(sx: J, seg: List<List<Double>>) {
        val rows = mapOf(1 to 0, 4 to 1, 2 to 2, 3 to 3); val col = mapOf(1 to "bad", 2 to "sleep:40", 3 to "sleep", 4 to "pro")
        fun code(s: List<Double>) = s[2].toInt()
        val end = seg.maxOf { it[0] + it[1] }; val W = 300.0; val H = 96.0; val rh = H / 4
        fun X(m: Double) = m / end * W
        val P = Pic(W, H, "Sleep stages through the night")
        for (s in seg) P.rect(X(s[0]), rows[code(s)]!! * rh + 3, max(0.6, X(s[1])), rh - 6, col[code(s)]!!)
        P.path(seg.flatMap { s -> val y = (rows[code(s)]!! + 0.5) * rh; listOf(X(s[0]) to y, X(s[0] + s[1]) to y) }, "ink", 1.0, 0.3)
        pics(P, side = listOf("Awake", "REM", "Light", "Deep")); val on = n(sx, "on")
        ends(if (on != null) listOf(hm(on), hm(on + end / 2), hm(on + end)) else listOf("start", "", "end"))
        val cyc = seg.count { code(it) == 4 && it[1] >= 5 }; val deep = seg.firstOrNull { code(it) == 3 }; val rem = seg.firstOrNull { code(it) == 4 }; val awake = seg.count { code(it) == 1 && it[0] > 0 && it[0] + it[1] < end }
        p("${if (cyc > 0) "${plural(cyc, "REM period")}, roughly one per 90-minute cycle. " else ""}${if (deep != null) "First deep sleep ${jsStr(deep[0])} min after falling asleep${if (rem != null) ", first REM at ${jsStr(rem[0])} min" else ""}. " else ""}${if (awake > 0) "${plural(awake, "waking")} in the night." else ""} Deep sleep comes mostly early, REM mostly late. Watch staging agrees with a sleep lab only moderately, so read the shape, not the minutes. <a href=\"#why-stages\">Why</a>")
    }

    // ---------- a morning check ----------
    private var all = false
    private fun check(k: String): Map<String, Any?>? {
        val x = c.sec("hrv")[k] as? J ?: return null; val rr = x["rr"] as? List<Double>; val m = if ((rr?.size ?: 0) >= 30) Beats.hrvMetrics(rr) else null; val V = M.hrv.state(k)
        fun q(s: String) = n(x, s)
        return c.drawn("hrv-$k", "${jsStr(r1(q("rmssd")!!))} ms", "Morning check · ${Text.wdFull(k)}${q("t")?.takeIf { it != 0.0 }?.let { " · ${c.clock(it)}" } ?: ""}", true) {
            stats(listOf("${Math.round(q("hr")!!)}" to "bpm", (q("q")?.let { "${jsStr(it)}%" } ?: Facts.DASH) to "clean beats", (V.lo?.takeIf { it != 0.0 }?.let { "${Math.round(it)}–${Math.round(V.hi!!)}" } ?: Facts.DASH) to "usual range, ms"))
            val beats = "beats-h${k.replace("-", "")}"
            if (rr != null && rr.size >= 20) { beats(rr); p("<a href=\"#$beats\">Explore beat by beat</a>") }
            fold("All measures", all) { all = !all; c.buzz("tick") }
            if (all) { val T = ArrayList<List<String>>()
            fun row(l: String, v: String?, d: String) { if (v != null) T.add(listOf(l, v, "", d)) }
            fun o(v: Double) = jsStr(r1(v))
            val rm = m?.ln ?: q("rmssd")!!.takeIf { m != null }?.let { Math.log(it) }
                row("ln RMSSD", rm?.let { Experiments.fixed(it, 2) }, "the log scale the trials compare")
                row("SDNN", (m?.sdnn ?: q("sd"))?.let { "${o(it)} ms" }, "overall variability, all rhythms"); row("pNN50", (m?.pnn50 ?: q("pnn"))?.let { "${o(it)}%" }, "beats differing from the last by over 50 ms")
                row("SD1 / SD2", (m?.sd1 ?: q("sd1"))?.let { "${o(it)} / ${(m?.sd2 ?: q("sd2"))?.let(::o)} ms" }, "Poincaré: beat-to-beat / longer-term")
                row("HF power", (if (m != null) m.hf else q("hf"))?.let { "${fmt(it)} ms²" }, "0.15–0.4 Hz: breathing-linked, vagal"); row("LF power", (if (m != null) m.lf else q("lf"))?.let { "${fmt(it)} ms²" }, "0.04–0.15 Hz: from 2-minute recordings")
                row("LF / HF", m?.lfhf?.let(::o), "not a \"balance\": shifts with breathing rate"); row("Breathing", (if (m != null) m.br else q("br"))?.let { "${o(it)} /min" }, "from the rhythm in your beats")
                if (m != null) { row("Heart rate range", "${Math.round(m.minHr)}–${Math.round(m.maxHr)} bpm", "lowest to highest beat")
                    val K = m.kinds; val fixed = listOf(K.missed to "missed", K.extra to "extra", K.ectopic to "ectopic", K.other to "irregular", K.range to "out of range").filter { it.first > 0 }.joinToString(", ") { "${it.first} ${it.second}" }
                    row("Beats", "${m.beats} in ${Math.round(m.dur)} s", if (fixed.isNotEmpty()) "corrected: $fixed" else "none needed correcting") }
                table(*T.toTypedArray()); p("<a href=\"#why-metrics\">What each measure is</a>") }
            (x["pos"] as? String)?.let { text("Recorded $it${q("dur")?.takeIf { d -> d != 0.0 }?.let { d -> ", ${dur(d / 60)}" } ?: ""}.") }
            buttons(if (rr != null) Blocks.Btn("Explore beat by beat", "solid") { c.nav(beats) } else null, if (rr != null) Blocks.Btn("Save as a file") { c.ask("rrexp", "k" to k) } else null,
                Blocks.Btn("Hold to delete", "hold") { val was = c.sec("hrv").remove(k); c.save(); c.close(); c.undoable("Morning check of ${Facts.dateLabel(k)} deleted") { c.sec("hrv")[k] = was } })
        }
    }
    /** The check's heart rate beat by beat, and each beat against the next. */
    private fun Blocks.beats(raw: List<Double>) {
        val rr = Beats.rrClean(raw).rr; val W = 300.0; val H = 70.0; val hr = rr.map { 60000 / it }; val lo = hr.min() - 1; val hi = hr.max() + 1; val T = rr.sum(); var t = 0.0
        val A = Pic(W, H, "Heart rate beat by beat"); A.path(hr.mapIndexed { i, h -> val at = t / T * W; t += rr[i]; at to H - 3 - (h - lo) / (hi - lo) * (H - 6) }, "good", 1.8); pics(A)
        text("Beat by beat, ${Math.round(lo + 1)}–${Math.round(hi - 1)} bpm over ${Math.round(T / 1000)} s", "small")
        val a = rr.min(); val b = rr.max(); val pad = ((b - a) * 0.08).takeIf { it != 0.0 } ?: 20.0; val S = 120.0
        fun P(v: Double) = (v - a + pad) / (b - a + 2 * pad) * S
        val B = Pic(S, S, "Poincaré plot", true); B.line(0.0, S, S, 0.0, "line", 1.0, true); for (i in 1 until rr.size) B.dot(P(rr[i - 1]), S - P(rr[i]), 1.6, "pro", 0.7); pics(B)
        text("Each beat against the next", "small")
    }
}
