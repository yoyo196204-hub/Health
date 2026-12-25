package app.health.engine

import java.time.LocalDate
import java.time.format.TextStyle
import java.util.Locale
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

// Heart as the shell draws it: a port of native.js shellHeart() and the figures it is drawn from (view-recovery.js
// heroParts, hrvData, rhrData, sleepData, sleepTimingData, screenData, nightData; view-today.js illReasons). Same shape
// and same words as the page's, so the native Heart can be fed from here. What only the phone knows (the strap's live
// state, the sync line, a pull to refresh, the watch app installed, Usage access) comes in as [Dev].

@Suppress("UNCHECKED_CAST")
class HeartView(val F: Facts) {
    private val I get() = F.I
    private val M get() = I.M
    private val R get() = Ref.get
    private fun sec(n: String) = M.sec(n)
    private val today get() = M.today

    /** The phone's side: [said] what the strap last said; [am] a morning check is running or due on the strap, or Heart was opened for it; [scr] Usage
     *  access: null not offered, "ask" not allowed yet, "on" allowed. */
    data class Dev(
        val native: Boolean = false, val sub: String = "rec", val zepp: Boolean = false, val gb: Boolean = false, val scr: String? = null,
        val granted: Boolean = false, val am: Boolean = false, val trend: String = "hrv", val pulling: Boolean = false,
        val said: String = "", val strap: Map<String, Any?> = linkedMapOf("on" to false, "rec" to false, "bpm" to null), val sync: Map<String, Any?>? = null,
    )

    companion object {
        private const val DASH = Facts.DASH
        private val EVID = setOf("score", "hrv", "rhr", "ill", "sleep", "regular", "screen", "night", "spo2")
        const val SCR_ASK = "See late phone use beside that night’s sleep and next-morning HRV. Allow Usage access for Health in Android settings; it stays on the phone."
        const val SCR_WAIT = "Allowed. Nights show here from tomorrow; Android keeps about a week of detail, so the app saves each night as it reads it."
        private const val O2_LOW = 92; private const val O2_READS = 3
        private fun p(s: String?) = Front.plainText(s)
        private fun n(x: Double?) = Model.jsStr(x)
        private fun r1(x: Double) = Model.jsStr(Model.r1(x))
        private fun rd(x: Double) = Math.round(x).toString()
        private fun sign(v: Double, d: Int = 0) = Model.signed(v, d)
        private fun plural(k: Int, one: String) = Model.plural(k, one)
        private fun hm(m: Double) = Insights.hm(m)
        private fun label(k: String) = Facts.dateLabel(k)
        /** lib.js dateLabel with a short weekday and month, as en-IN gives them ("Wed, 30 Sept"). */
        internal fun wd(k: String) = LocalDate.parse(k).let { "${it.dayOfWeek.getDisplayName(TextStyle.SHORT, Locale.ENGLISH)}, ${it.dayOfMonth} ${Facts.MONTHS[it.monthValue - 1]}" }
        internal fun wdy(k: String) = "${wd(k)}, ${"%02d".format(LocalDate.parse(k).year % 100)}"
        private fun why(key: String, t: String) = if (key in EVID) linkedMapOf("t" to t, "href" to "#why-$key") else null
        private fun clamp(x: Double, a: Double, b: Double) = min(max(x, a), b)
        private fun J.d(k: String): Double? = (this[k] as? Number)?.toDouble()
    }

    private fun hrvOf(k: String) = sec("hrv")[k] as? J
    private fun sleepOf(k: String) = (sec("sleep")[k] as? Number)?.toDouble()
    private fun sx(k: String) = sec("sleepx")[k] as? J
    private fun wx(k: String) = sec("wx")[k] as? J
    private fun range(k: Int, end: String = today) = Days.range(k, end)

    private fun watchApp(d: Dev): String { val w = M.wornWatch(); return if (w == "Gadgetbridge" || w == "Zepp") w else if (d.gb && !d.zepp) "Gadgetbridge" else "Zepp" }
    private fun appHere(d: Dev) = if (watchApp(d) == "Gadgetbridge") d.gb else d.zepp

    /** A chart as its series (native.js shellChart). */
    internal fun chart(days: List<String>, dots: Map<String, Pair<Double, Boolean>> = emptyMap(), line: Map<String, Double> = emptyMap(), bars: Map<String, Pair<Double, String>> = emptyMap(),
                      band: List<Double>? = null, goal: Double? = null, zero: Boolean = false, dp: Int = 0, read: ((String) -> String)? = null, c: String? = null, now: Boolean = false): Map<String, Any?>? {
        val D = days.mapIndexedNotNull { i, k -> dots[k]?.takeIf { it.first.isFinite() }?.let { listOf(i, it.first, if (it.second) 1 else 0) } }
        val L = days.mapIndexedNotNull { i, k -> line[k]?.takeIf { it.isFinite() }?.let { listOf(i, it) } }
        val B = days.mapIndexedNotNull { i, k -> bars[k]?.takeIf { it.first.isFinite() }?.let { listOf(i, it.first, it.second) } }
        if (D.size + L.size + B.size < 2) return null
        val sz = days.size; val r = read?.let { f -> days.map { p(f(it)) } }
        return linkedMapOf("n" to sz, "x" to listOf(0, (sz - 1) shr 1, sz - 1).map { label(days[it]) }, "dots" to D, "line" to L, "bars" to B, "band" to band, "goal" to goal,
            "zero" to zero, "dp" to dp, "c" to c, "now" to now,
            "read" to r?.mapIndexed { i, t -> t.ifEmpty { "${label(days[i])}: $DASH" } }, "last" to (r?.indexOfLast { it.isNotEmpty() } ?: -1))
    }

    private fun heroParts(RS: Insights.Recovery, d: Dev): List<Map<String, Any?>> {
        val to = mapOf("hrv" to "rc-hrv", "whrv" to "rc-night", "rhr" to "rc-rhr", "sleep" to "rc-sleep", "br" to "rc-night"); val app = watchApp(d)
        val have = RS.parts.map { linkedMapOf<String, Any?>("l" to it.label, "note" to it.note, "v" to it.v, "z" to clamp(it.z, -2.5, 2.5), "to" to to[it.id]) }
        val miss = listOf(
            listOf(listOf("hrv", "whrv"), "HRV", "rc-hrv", if (M.strapInUse()) "do a morning check" else if (M.watchSends("hrv", "hv")) "sync $app" else "$app sends none"),
            listOf(listOf("rhr"), "Resting HR", "rc-rhr", "none yet today"),
            listOf(listOf("sleep"), "Sleep", "rc-sleep", "sync $app"),
            listOf(listOf("br"), "Breathing", "rc-night", if (M.watchSends("breathing", "br")) "sync $app" else "$app sends none"),
        ).filter { (ids) -> RS.parts.none { it.id in (ids as List<String>) } }
            .map { (_, l, t, w) -> linkedMapOf<String, Any?>("l" to l, "note" to w, "v" to DASH, "z" to null, "to" to t) }
        return have + miss
    }

    private fun hrvSure(V: Hrv.State): Double { val s = ln(V.hi!! / V.lo!!); val k = max(1, min(V.n, 28)); return 1.96 * s / sqrt(k.toDouble()) / 0.1 }

    private fun hrv(): Map<String, Any?> {
        val k = today; val V = M.hrv.state(k); val days = range(30); val dots = LinkedHashMap<String, Pair<Double, Boolean>>(); val line = LinkedHashMap<String, Double>()
        for (d in days) { hrvOf(d)?.d("rmssd")?.let { dots[d] = it to false }; val W = M.hrv.state(d); if (W.roll != null && W.week >= 3) line[d] = W.roll }
        val read = { d: String -> if (dots[d] != null || (line[d] ?: 0.0) != 0.0) "${label(d)}${dots[d]?.let { " · ${r1(it.first)} ms" } ?: ""}${line[d]?.takeIf { it != 0.0 }?.let { " · 7-day ${r1(it)}" } ?: ""}" else "" }
        val RANGE = R.range; val fr = F.factText("hrvRange")
        val status = if (V.lo == null) "${plural(V.n, "reading")} so far. ${V.need} more and $RANGE appears."
            else if (V.state == null) "${Facts.upper1(RANGE)} is $fr ms${if (V.provisional == true) " (provisional until 2 weeks of readings)" else ""}. Three readings this week give a 7-day average to compare with it."
            else "7-day average ${r1(V.roll!!)} ms is ${when (V.state) { "low" -> "below"; "high" -> "above"; else -> "inside" }} $RANGE of $fr ms${if (V.provisional == true) " (provisional)" else ""}.${
                if (V.state == "high") " Usually good; persistently high after hard training can mean saturation." else ""}"
        val pat = if (V.state != null && V.hrDelta != null) " Morning heart rate over the same days: ${sign(V.hrDelta, 1)} bpm against the baseline weeks${
            if (V.state == "low") (if (V.hrDelta >= 3) ", the pattern that usually means fatigue, illness, short sleep or alcohol." else ", so the fall in HRV is the weaker kind of signal.") else "."}" else ""
        val text = if (V.state == "normal" && V.provisional != true) "" else status + (if (V.state == "low") pat else "")
        val hist = sec("hrv").keys.sortedDescending().take(60).map { d -> val x = hrvOf(d)!!; linkedMapOf("k" to d, "d" to wdy(d),
            "t" to "${r1(x.d("rmssd")!!)} ms · ${rd(x.d("hr")!!)} bpm${x.d("q")?.takeIf { it != 0.0 }?.let { " · ${n(it)}% clean" } ?: ""}") }
        return linkedMapOf(
            "stats" to listOf(listOf(V.now?.let { r1(it.rmssd) } ?: DASH, "today, ms"), listOf(V.roll?.let { r1(it) } ?: DASH, "7-day average"), listOf(if (V.lo != null) p(fr) else DASH, "usual range")),
            "sure" to if (V.lo != null) linkedMapOf("f" to clamp(hrvSure(V), 0.08, 1.0), "l" to "${Facts.upper1(RANGE)} ${r1(V.lo)} to ${r1(V.hi!!)} ms, from ${plural(V.n, "morning check")}${if (V.provisional == true) ", provisional" else ""}") else null,
            "chart" to chart(days, dots = dots, line = line, band = if (V.lo != null) listOf(V.lo, V.hi!!) else null, now = true, read = read, c = "heart"),
            "key" to listOf(listOf("dot", "daily"), listOf("line", "7-day average"), listOf("band", RANGE)), "text" to p(text), "flag" to (V.state == "low"),
            "hist" to hist, "how" to why("hrv", "How it is read"))
    }

    private fun rhr(): Map<String, Any?> {
        val days = range(30); val Rt = M.rhrTrend(); val C = M.calibration(); val dots = LinkedHashMap<String, Pair<Double, Boolean>>(); val sh = LinkedHashMap<String, Double>()
        for (d in days) M.restingHR(d, true)?.let { dots[d] = it.v to (it.src == "watch" || it.odd) }
        for (d in days) sx(d)?.d("hr")?.takeIf { it != 0.0 }?.let { sh[d] = it }
        val read = { d: String -> if (dots[d] != null || sh[d] != null) "${label(d)}${dots[d]?.let { " · resting ${rd(it.first)}" } ?: ""}${sh[d]?.let { " · asleep ${rd(it)}" } ?: ""} bpm" else "" }
        val mode = M.rhrMode()
        val note = when (mode) {
            "both" -> "Strap mornings are used as they are; watch days are shifted by ${sign(-(C.rest.bias ?: 0.0), 1)} bpm to match the strap."
            "watch" -> "From the watch alone until 5 mornings have both a morning check and a watch reading; mixing them earlier would show the change of device as a change in you."
            else -> "From morning checks with the strap."
        }
        val s7 = M.sleepStats(7).hr
        val st = listOf(listOf(Rt.now?.takeIf { it != 0.0 }?.let { rd(it) } ?: DASH, "resting, 7 days"), listOf(Rt.delta?.let { sign(it, 1) } ?: DASH, "bpm vs 3 weeks before"),
            listOf(s7?.takeIf { it != 0.0 }?.let { rd(it) } ?: DASH, "sleeping, 7 days"))
        return linkedMapOf("stats" to st, "sure" to null, "chart" to chart(days, dots = dots, line = sh, read = read, c = "heart"),
            "key" to listOf(listOf("dot", "resting, strap"), listOf("hollow", "resting, watch"), listOf("line", "sleeping, watch")),
            "text" to if (mode == "both") "" else note, "flag" to false, "hist" to emptyList<Any?>(), "how" to why("rhr", "What moves it"))
    }

    private fun ill(): Map<String, Any?> {
        val il = M.illness(); val RANGE = R.range
        val t = if (il.on) {
            val (a, b) = il.nights; fun src(x: String?) = if (x == "strap") "strap" else "watch"
            val rs = mutableListOf("Resting heart rate ${rd(a.rhr!!.v)} and ${rd(b.rhr!!.v)} bpm; your usual is ${rd(a.rhr.m!!)} (${src(b.rhr.src)})",
                "HRV ${rd(a.hrv.v!!)} and ${rd(b.hrv.v!!)} ms; $RANGE is ${rd(b.hrv.lo!!)}–${rd(b.hrv.hi!!)} (${if (b.hrv.src == "strap") "strap, morning" else "watch, overnight"})")
            if (il.skinUp) rs.add("Skin temperature in sleep ${sign(a.skin!!.dev!!, 1)} and ${sign(b.skin!!.dev!!, 1)} °C from your usual (watch)")
            "Seen two nights in a row. ${rs.joinToString(". ")}."
        } else if (il.ready) "Not seen in the last two nights." else "Not read yet: ${il.missing.joinToString("; ")}."
        return linkedMapOf("on" to il.on, "t" to t, "how" to why("ill", "How"))
    }

    private fun bedEnd(x: J, a: Double): Double = x.d("off") ?: (a + ((x.d("bed")?.takeIf { it != 0.0 }) ?: ((x.d("d") ?: 0.0) + (x.d("l") ?: 0.0) + (x.d("r") ?: 0.0) + (x.d("w") ?: 0.0))))

    private fun timing(): Map<String, Any?>? {
        val days = range(30); val N = LinkedHashMap<String, Pair<Double, Double>>()
        for (k in days) { val x = sx(k) ?: continue; val a = x.d("on") ?: continue; var b = bedEnd(x, a); while (b <= a) b += 1440.0; if (b - a in 60.0..960.0) N[k] = a to b }
        if (N.size < 5) return null
        val on = Stats.median(N.values.map { it.first })!!; val off = Stats.median(N.values.map { it.second })!!
        val y0 = floor(N.values.minOf { it.first } / 60) * 60; val y1 = ceil(N.values.maxOf { it.second } / 60) * 60; val step = if (y1 - y0 > 600) 180 else 120
        val sz = days.size
        return linkedMapOf("n" to sz, "x" to listOf(0, (sz - 1) shr 1, sz - 1).map { label(days[it]) }, "y0" to y0, "y1" to y1, "step" to step, "on" to on, "off" to off,
            "bars" to days.mapIndexedNotNull { i, k -> N[k]?.let { listOf(i, it.first, it.second, if (abs(it.first - on) > 60) 1 else 0) } },
            "read" to days.map { k -> N[k]?.let { "${wd(k)} · ${hm(it.first)}–${hm(it.second)}" } ?: "${label(k)}: $DASH" },
            "last" to days.indexOfLast { N[it] != null }, "usual" to "usual ${hm(on)}–${hm(off)}")
    }

    private fun scrLate(k: String): Double = (((sec("scr")[k] as J)["b"] as List<Any?>).drop(8)).sumOf { (it as Number).toDouble() }
    private fun screen(d: Dev): Map<String, Any?>? {
        if (d.scr == null) return null
        if (d.scr == "ask") return linkedMapOf("ask" to SCR_ASK)
        val days = range(30); val bars = LinkedHashMap<String, Pair<Double, String>>()
        for (k in days) if (sec("scr")[k] != null) bars[k] = scrLate(k) to ""
        val read = { k: String -> (sec("scr")[k] as? J)?.let { s -> "${wd(k)} · ${n(scrLate(k))} min${((s["a"] as? J)?.keys?.firstOrNull())?.let { " · $it" } ?: ""}" } ?: "" }
        val c = chart(days, bars = bars, zero = true, read = read, c = "sleep")
        return linkedMapOf("chart" to c, "text" to if (c != null) p(screenLine()) else SCR_WAIT, "how" to why("screen", "The evidence"))
    }
    private fun screenLine(): String {
        val ks = sec("scr").keys.filter { sx(it)?.d("on") != null }
        if (ks.size < 14) return "${ks.size} of 14 nights with sleep so far; then your heavier and lighter phone nights are compared."
        val med = Stats.median(ks.map { scrLate(it) })!!; val hi = ks.filter { scrLate(it) > med }; val lo = ks.filter { scrLate(it) <= med }
        val hv = { a: List<String> -> a.mapNotNull { wx(it)?.d("hv")?.takeIf { v -> v.isFinite() } } }
        val on = Week.compare(hi.map { sx(it)!!.d("on")!! }, lo.map { sx(it)!!.d("on")!! }); val hvC = Week.compare(hv(hi), hv(lo))
        fun side(C: Week.Cmp?, u: String, more: String, less: String) = if (C == null) "" else if (C.clear)
            "${rd(abs(C.d))} $u ${if (C.d > 0) more else less} (95% interval ${rd(C.lo)} to ${rd(C.hi)})" else "no clear difference (${rd(C.lo)} to ${rd(C.hi)} $u)"
        return "On your ${hi.size} heavier phone nights against ${lo.size} lighter: asleep ${side(on, "min", "later", "earlier")}${if (hvC != null) "; overnight HRV ${side(hvC, "ms", "higher", "lower")}" else ""}. A link, not a cause."
    }

    private fun o2Line(O: Model.O2): String {
        val left = if (O.left.isNotEmpty()) " ${plural(O.left.size, "night")} left out: under $O2_READS readings in the sleep or the watch off." else ""
        if (O.nights.isEmpty()) return "Blood oxygen in sleep: no night has $O2_READS or more readings inside the sleep yet; turn on all-day blood-oxygen monitoring for the watch.$left"
        val avg = r1(Stats.mean(O.nights.map { it.v })!!)
        val head = if (O.on) "Blood oxygen in sleep under $O2_LOW% on ${O.low.size} of ${plural(O.nights.size, "night")} in the last two weeks: worth mentioning to a doctor."
            else "Blood oxygen in sleep: $avg% on average over ${plural(O.nights.size, "night")} in the last two weeks${if (O.low.isNotEmpty()) ", under $O2_LOW% on ${O.low.size}" else ""}.${
                if (O.ready) "" else " ${plural(O.need, "more night")} before it is read for low nights."}"
        return "$head Wrist SpO2 is not medical grade.$left"
    }

    private fun night(): Map<String, Any?>? {
        val days = range(30); val WH = M.hrv.nightly("hv", today, true); val BR = M.hrv.nightly("br", today); val O = M.spo2Nights()
        val hv = LinkedHashMap<String, Pair<Double, Boolean>>(); val br = LinkedHashMap<String, Pair<Double, Boolean>>(); val o2 = ArrayList<Double>()
        for (k in days) { val x = wx(k) ?: continue; x.d("hv")?.takeIf { it != 0.0 }?.let { hv[k] = it to false }; x.d("br")?.takeIf { it != 0.0 }?.let { br[k] = it to false }; x.d("o2")?.takeIf { it != 0.0 }?.let { o2.add(it) } }
        if (hv.size + br.size + o2.size < 2 && O.nights.isEmpty() && O.left.isEmpty()) return null
        val wk = sec("wx").keys.sorted(); val vo = wk.reversed().firstOrNull { (wx(it)?.d("vo") ?: 0.0) != 0.0 }; val lastK = wk.lastOrNull()
        val prev = if (lastK != null) range(28, Days.shift(lastK, -1)) else emptyList()
        fun word(f: String, v: Double): String { val V = Beats.versus(v, prev.map { wx(it)?.get(f) }); return if (V.word != null) " Last night: <b>${V.word}</b> for you (z ${sign(V.z!!, 1)})." else "" }
        val v7 = when (WH.state) { "low" -> "Below range: a nudge toward an easier day when there is no strap reading."; "high" -> "Above range."; null -> ""; else -> "Inside range." }
        val lastHv = lastK?.let { wx(it)?.d("hv") }?.takeIf { it != 0.0 }
        val hvText = if (WH.lo != null && WH.lo != 0.0)
            "7-day average ${WH.roll?.takeIf { it != 0.0 }?.let { rd(it) + " ms" } ?: DASH} against its own range of ${rd(WH.lo)}–${rd(WH.hi!!)} ms. $v7 Kept apart from the strap's morning check: a different measurement, and one Amazfit has not published a validation for.${lastHv?.let { word("hv", it) } ?: ""}"
            else "${plural(WH.n, "night")} so far; its own range appears after ${WH.need} more."
        val brText = if (BR.base != null) "Usually ${r1(BR.base)} breaths a minute${BR.now?.let { "; last night ${r1(it)}" } ?: ""}. A rise of 1 or more above your usual, beyond the shaded spread, often comes with infection or fever before you feel it, so it nudges the day's verdict."
            else "${plural(BR.n, "night")} so far; a baseline needs ${BR.need} more."
        val anyO2 = o2.isNotEmpty() || O.nights.isNotEmpty() || O.left.isNotEmpty()
        val more = if (anyO2 || vo != null) "${if (anyO2) o2Line(O) else ""} ${vo?.let { "VO2max estimate ${r1(wx(it)!!.d("vo")!!)} (${label(it)}): a watch estimate, useful as a trend over months." } ?: ""}" else ""
        return linkedMapOf(
            "hv" to chart(days, dots = hv, band = if (WH.lo != null && WH.lo != 0.0) listOf(WH.lo, WH.hi!!) else null, read = { k -> hv[k]?.let { "${label(k)} · ${rd(it.first)} ms" } ?: "" }, c = "sleep"),
            "hvText" to p(hvText),
            "br" to chart(days, dots = br, band = BR.base?.let { b -> val s = max(1.0, 2 * (BR.sd ?: 0.0)); listOf(b - s, b + s) }, dp = 1, read = { k -> br[k]?.let { "${label(k)} · ${r1(it.first)} a minute" } ?: "" }, c = "sleep"),
            "brText" to p(brText), "more" to p(more), "how" to why("night", "How these are read"))
    }

    private fun sleep(d: Dev): Map<String, Any?> {
        val L = M.sleepStats(14); val days = range(14); val ok = R.ok; val bars = LinkedHashMap<String, Pair<Double, String>>()
        for (k in days) sleepOf(k)?.let { bars[k] = it to (if (it < ok["sleepLow"]!!) "low" else if (it >= ok["sleep"]!!) "ok" else "") }
        val read = { k: String -> bars[k]?.let { "${wd(k)} · ${r1(it.first)} h" } ?: "" }
        val Q = I.sri(); val Jt = Markers(I).socialJetlag()
        val reg = if (Q.v != null) "regularity ${rd(Q.v)} (${mapOf("high" to "more regular than most", "typical" to "typical", "low" to "less regular than most", "verylow" to "among the least regular")[Q.band]})"
            else if (L.midSd != null) "timing ±${rd(L.midSd)} min" else ""
        val fix = if (Jt.v != null && Jt.v >= 1) "Weekends run ${r1(Jt.v)} h later: wake within an hour of your weekday time."
            else if (L.avg != null && L.avg < ok["sleepAvg"]!!) "Short: protect sleep before cutting calories."
            else if (Q.band == "low" || Q.band == "verylow" || (L.midSd ?: 0.0) > 60) "A fixed wake time, days off included, is the lever." else ""
        val left = if (L.out > 0) " ${plural(L.out, "night")} left out: watch off during it." else ""
        val line = if (L.avg != null) "${r1(L.avg)} h a night${if (reg.isNotEmpty()) " · $reg" else ""}.$left $fix" else "Bars under 6 h are marked."
        val nights = range(7).reversed().filter { sleepOf(it) != null || sx(it) != null }.map { k ->
            val x = sx(k); val V = Beats.versus(sleepOf(k), range(28, Days.shift(k, -1)).map { sleepOf(it) })
            val t = listOf(x?.d("on")?.let { a -> "${hm(a)}–${hm(bedEnd(x, a))}" } ?: "", x?.d("hr")?.takeIf { it != 0.0 }?.let { "sleeping ${rd(it)} bpm" } ?: "").filter { it.isNotEmpty() }.joinToString(" · ")
            val seg = x?.get("seg") as? List<List<Any?>>
            linkedMapOf("k" to k, "d" to wd(k), "h" to (sleepOf(k)?.let { "${r1(it)} h" } ?: DASH), "t" to t,
                "vw" to (V.word?.takeIf { it != "usual" } ?: ""), "bad" to ((V.z ?: 0.0) < 0),
                "st" to if (x == null) null else if (!seg.isNullOrEmpty()) linkedMapOf("seg" to seg.map { listOf(it[0], it[1], it[2]) })
                    else linkedMapOf("w" to (x.d("w") ?: 0.0), "l" to (x.d("l") ?: 0.0), "d" to (x.d("d") ?: 0.0), "r" to (x.d("r") ?: 0.0)))
        }
        return linkedMapOf("chart" to chart(days, bars = bars, goal = 7.0, zero = true, dp = 1, read = read, c = "sleep"), "text" to p(line),
            "how" to why("sleep", "Why it matters"), "regular" to why("regular", "Timing"), "timing" to timing(), "nights" to nights, "screen" to screen(d), "night" to night())
    }

    /** native.js shellHeart(): everything Recovery and Sleep show, as plain values; null when the page draws Heart itself. */
    fun heart(d: Dev = Dev()): Map<String, Any?>? {
        val k = today
        // Cardio is read off the page's own cards, which only the page has; a morning check while it runs (am) is the page's.
        if (d.sub == "cardio" || d.am) return null
        val H = M.hrProfile(); val RS = I.recoveryScore(); val Rd = RS.R; val (head, sub) = R.verdictDo[Rd.level]!!; val O = RS.only; val app = watchApp(d)
        val note = (F.factOf("recovery").x["note"] as? String).orEmpty()
        val rests = "${p(F.sureText("verdict"))}.${if (O != null && RS.score == null) " ${O.label} ${O.v}, ${O.word}." else ""}${if (note.isNotEmpty()) " ${p(note)}" else ""}"
        val am = hrvOf(k)
        val hero = linkedMapOf(
            "level" to Rd.level, "zone" to p(F.factText("verdict")), "head" to head, "sub" to sub,
            "ring" to if (RS.score != null) linkedMapOf("f" to RS.score / 100, "v" to p(F.factText("recovery")), "u" to "", "l" to "recovery")
                else if (O != null) linkedMapOf("f" to 0, "v" to n((O.n as? Number)?.toDouble()), "u" to (if (O.u == "hours") "" else O.u), "l" to (if (O.id == "whrv") "HRV" else O.label))
                else linkedMapOf("f" to 0, "v" to DASH, "u" to "", "l" to "learning"),
            "pips" to if (RS.score != null || O != null) RS.signals.map { linkedMapOf("l" to it.label, "on" to it.on) } else emptyList(),
            "parts" to heroParts(RS, d),
            "why" to Rd.why.map { linkedMapOf("t" to p(it.text), "href" to "#why-${it.kind}") },
            "note" to "${d.said} $rests ${if (am != null) "Morning check done · ${r1(am.d("rmssd")!!)} ms." else ""}".trim(), "how" to why("score", "How the number is made"),
            "btn" to if (am != null) null else if (F.strapState().owned) linkedMapOf("t" to "Start morning check", "go" to linkedMapOf("act" to "amstart", "d" to linkedMapOf<String, Any?>()))
                else if (d.native && appHere(d) && !Rd.night) linkedMapOf("t" to "Sync $app", "go" to linkedMapOf("act" to "zepp", "d" to linkedMapOf<String, Any?>())) else null,
            "hint" to if (Rd.night || !d.native) null else linkedMapOf("t" to "No night synced. Open $app, then pull down here.", "b" to if (appHere(d)) "Open $app" else ""),
        )
        val h = M.minute / 60
        val due = if (d.sub == "rec" && d.native && sleepOf(k) == null && h in 5..13 && d.granted)
            linkedMapOf("done" to false, "id" to "night", "c" to "sleep", "icon" to "sleep", "t" to "Last night not synced yet", "s" to "", "b" to "Sync now",
                "go" to linkedMapOf("act" to "sync", "d" to linkedMapOf<String, Any?>()), "picks" to emptyList<Any?>()) else null
        val nw = sec("wx").size; val ns = sec("steps").size; val cnt = if (nw + ns > 0) max(nw, ns) else 0
        val restS = n(H.rest); val maxS = n(H.max)
        return linkedMapOf(
            "sub" to if (d.sub == "sleep") "sleep" else "rec", "cardio" to null, "am" to null, "rest" to H.rest,
            "eyebrow" to "Resting ${if (H.restDefault) "~" else ""}$restS · max ${if (H.maxSrc == "formula") "~" else ""}$maxS bpm${if (H.restDefault || H.maxSrc == "formula") " (est.)" else ""}",
            "strap" to d.strap, "sync" to if (d.native) d.sync else null, "pulling" to d.pulling,
            "due" to due, "hero" to hero, "trend" to if (d.trend == "rhr") "rhr" else "hrv", "hrv" to hrv(), "rhr" to rhr(), "ill" to ill(), "sleep" to sleep(d),
            "watch" to if (cnt > 0) plural(cnt, "day") else "Once the watch syncs",
        )
    }
}
