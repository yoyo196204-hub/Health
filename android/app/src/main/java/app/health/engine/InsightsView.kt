package app.health.engine

import java.math.BigDecimal
import java.math.RoundingMode
import java.time.LocalDate
import java.time.format.TextStyle
import java.util.Locale

// Insights as the shell draws it: a port of native.js shellInsights() for its parts and the Body (view-review.js
// bodyParts, monthSpan; train.js strength). Same shape and same words as the page's. The Brief is still read from the
// page and comes in a later step; the Data checks line stays the page's, because it reads the phone's storage.

@Suppress("UNCHECKED_CAST")
class InsightsView(val F: Facts) {
    private val I get() = F.I
    private val M get() = I.M
    private fun sec(n: String) = M.sec(n)
    private val today get() = M.today

    companion object {
        private const val DASH = Facts.DASH
        private val EVID = setOf("waist", "project", "comp", "markers")
        private val MONTHS = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec")
        private fun p(s: String?) = Front.plainText(s)
        private fun n(x: Double) = Model.jsStr(x)
        private fun r1(x: Double) = Model.jsStr(Model.r1(x))
        private fun sign(v: Double, d: Int = 0) = Model.signed(v, d)
        private fun kg(x: Double) = Model.jsStr(Math.round(x * 100) / 100.0)
        private fun label(k: String) = Facts.dateLabel(k)
        private fun mon(k: String) = MONTHS[LocalDate.parse(k).monthValue - 1]
        private fun monYear(k: String) = "${mon(k)} ${k.take(4)}"
        private fun wdy(k: String) = LocalDate.parse(k).let { "${it.dayOfWeek.getDisplayName(TextStyle.SHORT, Locale.ENGLISH)}, ${it.dayOfMonth} ${mon(k)}, ${"%02d".format(it.year % 100)}" }
        private fun why(key: String, t: String) = if (key in EVID) linkedMapOf("t" to t, "href" to "#why-$key") else null
        private fun fixed2(x: Double) = BigDecimal(x).setScale(2, RoundingMode.HALF_UP).toPlainString()

        /** A projected date's range as months (view-review.js monthSpan). */
        fun monthSpan(a: String, b: String?): String {
            if (b == null) return "${mon(a)} ${a.take(4)} or later"
            if (a.take(7) == b.take(7)) return ""
            return if (a.take(4) == b.take(4)) "${mon(a)} – ${mon(b)} ${b.take(4)}" else "${mon(a)} ${a.take(4)} – ${mon(b)} ${b.take(4)}"
        }
    }

    /** The phone's side: [wide] a tablet's two columns, which the page draws; [sub] the part open. */
    data class Dev(val sub: String = "body", val wide: Boolean = false)

    // ---------- strength (train.js e1rm, liftHistory, strength) ----------
    private fun e1rm(sets: List<*>?): Double {
        var b = 0.0
        for (s in sets ?: emptyList<Any?>()) { val a = s as? List<*> ?: continue; val w = (a.getOrNull(0) as? Number)?.toDouble() ?: continue; val r = (a.getOrNull(1) as? Number)?.toDouble() ?: continue
            if (w > 0 && r > 0 && r <= 15) b = maxOf(b, w * (1 + r / 30)) }
        return b
    }
    data class Strength(val pct: Double, val n: Int)
    fun strength(): Strength? {
        val by = LinkedHashMap<String, ArrayList<Pair<String, Double>>>(); val L = sec("lifts")
        for (k in L.keys.sorted()) for ((id, sets) in ((L[k] as? J)?.get("ex") as? J ?: emptyMap())) { val b = e1rm(sets as? List<*>); if (b != 0.0) by.getOrPut(id) { ArrayList() }.add(k to b) }
        val from = Days.shift(today, -84)
        val ratios = by.values.map { a -> a.filter { it.first >= from } }.filter { it.size >= 3 }
            .map { a -> a.takeLast(2).map { it.second }.average() / a.take(2).map { it.second }.average() }
        return if (ratios.isEmpty()) null else Strength((ratios.sum() / ratios.size - 1) * 100, ratios.size)
    }

    // ---------- links (view-review.js linksHold) ----------
    fun linksHold(): Boolean = I.hrvDrivers().factors.any { it.holds == true } || I.allLinks().any { it.status == "clear" }

    // ---------- the Body (native.js shellBody, view-review.js bodyParts) ----------
    fun body(): Map<String, Any?> {
        val T = M.targets(); val Mo = T.live.model; val prof = sec("profile"); val w = sec("weights"); val wst = sec("waist")
        val St = strength(); val P = M.projection()
        val G = M.weight.gaps.lastOrNull(); val w0 = if (G != null) (w[G.to] as Number).toDouble() else (prof["w0"] as Number).toDouble()
        val weighed = Mo.w != null || M.weight.series.isNotEmpty(); val dW = if (weighed) (Mo.w ?: T.live.wt) - w0 else 0.0
        val wks = wst.keys.sorted().filter { G == null || it >= G.to }; val waist = P.waistNow; val cut = P.cut; val hasWaist = wks.isNotEmpty()
        val dWaist = if (wks.size >= 2) (wst[wks.last()] as Number).toDouble() - (wst[wks.first()] as Number).toDouble() else null
        val since = (listOf(if (weighed) "${sign(dW, 1)} kg" else "no weigh-ins yet") + (if (dWaist != null) listOf("${sign(dWaist, 1)} cm waist") else emptyList())).joinToString(", ")
        val read = if (dW > -0.5) "Too early to read" else if (St == null || !hasWaist) "Needs a waist measurement and two sessions per lift to read"
            else if (St.pct >= -2 && dWaist != null && dWaist < 0) "Consistent with fat loss, muscle held" else if (St.pct < -5) "Weight is falling with strength: muscle at risk" else "Mixed signals; give it two more weeks"
        val hist = Mo.hist.takeLast(120); val days = hist.map { it.k }
        val dots = LinkedHashMap<String, Pair<Double, Boolean>>(); for (k in days) (w[k] as? Number)?.let { dots[k] = it.toDouble() to false }
        val line = LinkedHashMap<String, Double>(); for (h in hist) line[h.k] = h.w
        val look = { k: String -> if (dots[k] != null || line[k] != null) "${label(k)}${dots[k]?.let { " · ${kg(it.first)} kg" } ?: ""}${line[k]?.let { " · trend ${r1(it)}" } ?: ""}" else "" }
        val bf = M.energy.bodyFat(today); val h = (prof["h"] as Number).toDouble()
        val manual = (sec("manual")["weights"] as? J) ?: emptyMap()
        fun truthy(v: Any?) = when (v) { null -> false; is Boolean -> v; is Number -> v.toDouble() != 0.0 && !v.toDouble().isNaN(); is String -> v.isNotEmpty(); else -> true }
        return linkedMapOf(
            "chart" to if (days.size >= 7) HeartView.chart(days, dots = dots, line = line, now = true, read = look, dp = 1, c = "body") else null,
            "empty" to "Weigh in on two mornings and the trend line starts here.",
            "gap" to if (G != null) "No weigh-ins ${label(G.from)} to ${label(G.to)}. The trend starts again from ${label(G.to)}." else "",
            "stats" to listOf(
                linkedMapOf("v" to p(F.factText("weight")), "u" to "kg", "l" to (Mo.rate?.let { "trend, ${sign(it, 2)} kg a week" } ?: "trend"), "s" to p(F.sureText("weight"))),
                linkedMapOf("v" to r1(bf.pct), "u" to "%", "l" to if (bf.src == "rfm") "body fat, from waist" else "body fat, from BMI", "s" to ""),
                linkedMapOf("v" to (St?.let { sign(it.pct, 0) } ?: DASH), "u" to if (St != null) "%" else "", "l" to (St?.let { "strength, ${Model.plural(it.n, "lift")}" } ?: "strength"), "s" to ""),
            ),
            "read" to "$read. ${if (G != null) "Since ${label(G.to)}" else "Since the start"}: $since.", "flag" to read.contains("risk"),
            "waist" to why("waist", if (waist != null) "Waist ÷ height ${fixed2(waist / h)}${if (waist > cut) ", ${r1(waist - cut)} cm above ${n(cut)}" else ""}" else "Waist not measured yet"),
            "ahead" to P.items.map { i -> linkedMapOf("l" to i.label, "togo" to "${r1(i.togo)} kg to go", "date" to (i.date?.let { "≈ ${monYear(it)}" } ?: DASH),
                "span" to if (i.date != null && i.early != null && (i.late != null || i.open)) monthSpan(i.early, i.late) else "") },
            "rate" to if (P.items.isNotEmpty()) (if (P.rate != null && P.rate < -0.05) "At ${r1(-P.rate)} kg a week." else "Dates appear once the trend is falling.") else "",
            "project" to if (P.items.isNotEmpty()) why("project", "How projected") else null, "how" to why("comp", "How to read it"),
            "weights" to w.keys.sortedDescending().take(120).map { k -> linkedMapOf("k" to k, "d" to wdy(k), "t" to "${kg((w[k] as Number).toDouble())} kg${if (truthy(manual[k])) "" else " · from the watch or scale"}") },
            "waists" to wst.keys.sortedDescending().map { k -> linkedMapOf("k" to k, "d" to wdy(k), "t" to "${kg((wst[k] as Number).toDouble())} cm") },
        )
    }

    /** native.js shellInsights without the Brief and the checks line: null where the page draws Insights itself. */
    fun insights(d: Dev = Dev()): Map<String, Any?>? {
        if (d.wide || d.sub !in setOf("brief", "body")) return null
        val parts = listOf(listOf("brief", "Brief"), listOf("body", "Body"), listOf("long", "Long run")) + (if (linksHold()) listOf(listOf("links", "Links")) else emptyList())
        return linkedMapOf("sub" to d.sub, "parts" to parts, "due" to null, "body" to body())
    }
}
