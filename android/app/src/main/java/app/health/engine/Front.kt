package app.health.engine

import java.time.LocalDate
import java.time.format.TextStyle
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max

// Today as the shell draws it: a port of native.js shellToday() with the Next card it shows (view-today.js nextAction,
// flow.js proteinDue). The result has the same shape and the same words as the page's, so the native screen can be fed
// from here instead of from the page without a single figure changing.

@Suppress("UNCHECKED_CAST")
class Front(val F: Facts) {
    private val I get() = F.I
    private val M get() = I.M
    private val R get() = Ref.get
    private val T by lazy { Train(M) }
    private fun sec(n: String) = M.sec(n)

    companion object {
        private val DOM_COLOUR = mapOf("food" to "fuel", "heart" to "heart", "sleep" to "sleep", "body" to "body", "move" to "move", "train" to "move")
        /** native.js plainText: tags out, the two entities the copy uses, spaces folded. */
        fun plainText(s: String?): String = (s ?: "").replace(Regex("<[^>]+>"), "").replace("&nbsp;", " ").replace("&amp;", "&").replace(Regex("\\s+"), " ").trim()
        /** dateLabel(k, { weekday: 'long', day: 'numeric', month: 'long' }) in en-IN: "Friday, 20 November". */
        fun longDate(k: String): String {
            val d = LocalDate.parse(k)
            return "${d.dayOfWeek.getDisplayName(TextStyle.FULL, Locale.ENGLISH)}, ${d.dayOfMonth} ${d.month.getDisplayName(TextStyle.FULL, Locale.ENGLISH)}"
        }
        private fun go(act: String, vararg d: Pair<String, String>): Map<String, Any?> = linkedMapOf("act" to act, "d" to linkedMapOf(*d))
    }

    data class Next(val id: String, val c: String, val icon: String, val t: String, val s: String = "", val b: String, val go: Map<String, Any?>)

    private fun mealName(m: String) = R.mealNames[m] ?: m

    /** The one thing most worth doing now, from a fixed order: the morning check, the meal due, protein behind for the hour,
     *  a session that is due, the weigh-in; else nothing. */
    fun nextAction(): Next {
        val k = M.today; val h = M.minute / 60; val m = M.nextMeal(); val MC = F.factOf("morningCheck")
        if (MC.x["owned"] == true && MC.x["done"] != true && h >= 4 && h < 12)
            return Next("hrv", "heart", "heart", "Morning check not done", if (MC.x["lapsed"] == true) MC.word else "", "Start morning check", go("amstart"))
        if (h >= 6 && M.mealDue(k, m))
            return Next("meal", "fuel", R.mealIcon[m]!!, "${mealName(m)} not logged", "", "Log ${mealName(m).lowercase()}", go("addto", "m" to m))
        val P = F.factOf("proteinGap").read as Model.Protein
        if (P.behind && P.m != null)
            return Next("protein", "pro", "bolt", "Protein ${Model.jsStr(P.have)} of ${Model.jsStr(P.target)} g: ${F.factText("proteinGap")} to go", "", "Add protein", go("addto", "m" to P.m))
        val tomorrow = Days.shift(k, 1); val did = T.nextDay(tomorrow); val plan = T.sessionPlan(tomorrow, did)
        val last = sec("lifts").keys.filter { it < k }.maxOrNull()
        if (M.ogOn() && plan.lifts.isNotEmpty() && sec("lifts")[k] == null && h >= 6 && h < 21 && (last == null || Days.gap(last, k) >= 2) && M.readiness().level != "easy")
            return Next("session", "move", "train", "${plan.name} is due", "", "Start session", go("nextgo"))
        if (sec("weights")[k] == null && h >= 5 && h < 12)
            return Next("weight", "body", "body", "No weigh-in yet today", "", "Weigh in", go("weigh", "s" to "weights"))
        return Next("none", "good", "check", "All done for now", "", "Your week", linkedMapOf("href" to "#review-brief"))
    }

    /** native.js shellToday(): everything Today shows, as plain values. */
    fun today(): Map<String, Any?> {
        val k = M.today; val h = M.minute / 60; val W = I.widgetData(k); val Tg = M.targets(); val N = nextAction(); val E = Tg.live.model
        val ser = M.weight.series.filter { Days.gap(it.k, k) < 30 }; val w = sec("weights")[k] as? Double
        val rate = E.rate ?: Tg.live.slope?.let { it * 7 }
        val A = M.activityWeek(); val early = I.dataDays() < Insights.DATA_MIN; val H = if (early) emptyList() else F.headline(); val due = M.nextMeal()
        return linkedMapOf(
            "greet" to if (h < 5) "Late night" else if (h < 12) "Good morning" else if (h < 17) "Good afternoon" else "Good evening",
            "date" to longDate(k),
            "next" to linkedMapOf("id" to N.id, "c" to N.c, "icon" to N.icon, "t" to plainText(N.t), "s" to plainText(N.s), "b" to plainText(N.b), "go" to N.go),
            "rec" to W["rec"],
            "fuel" to LinkedHashMap(W["fuel"] as Map<String, Any?>).apply { put("eaten", Model.round(M.totals(k).k)); put("target", Tg.kcal) },
            "sleep" to W["sleep"], "line2" to W["line2"],
            "meals" to R.meals.map { m -> val t = M.totals(k, m)
                linkedMapOf("m" to m, "l" to mealName(m), "n" to t.n, "k" to Model.round(t.k), "p" to Model.round(t.p), "due" to (m == due), "icon" to R.mealIcon[m]) },
            "weight" to linkedMapOf(
                "today" to w?.let { Model.r1(it) }, "trend" to plainText(F.factText("weight")),
                "rate" to rate?.let { "${Model.signed(it, 2)} kg a week" },
                "spark" to ser.map { listOf(Days.gap(ser[0].k, it.k).toDouble(), Math.round(it.t * 100) / 100.0) },
                "span" to if (ser.isNotEmpty()) max(1L, Days.gap(ser[0].k, k)).toDouble() else 1.0),
            "steps" to linkedMapOf("v" to sec("steps")[k], "goal" to F.factOf("stepTarget").value, "active" to if (A.n != 0) Model.round(A.who) else null),
            "insights" to H.map { linkedMapOf("t" to plainText(it.t), "c" to (DOM_COLOUR[it.dom] ?: "accent"), "href" to it.href) },
            "start" to if (early) linkedMapOf("left" to (Insights.DATA_MIN - I.dataDays()).toDouble(), "strap" to M.strapInUse()) else null,
        )
    }
}
