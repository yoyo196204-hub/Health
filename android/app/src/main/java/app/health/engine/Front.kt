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
class Front(val F: Facts, private val noBackup: Boolean = false) {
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
     *  a session that is due, the weigh-in, a snack after a short night, a backup folder; else nothing. */
    fun nextAction(): Next {
        val k = M.today; val h = M.minute / 60; val m = M.nextMeal(); val MC = F.factOf("morningCheck")
        if (MC.x["owned"] == true && MC.x["done"] != true && h >= 4 && h < 12)
            return Next("hrv", "heart", "heart", "Morning check not done", if (MC.x["lapsed"] == true) MC.word else "", "Start morning check", go("amstart"))
        // After a short night, the calories stay and a filling snack is planned (EVID sleep): in the afternoon, when a snack
        // is the meal due, and otherwise when nothing else is.
        val sl = M.sleepOn(k); val Q = if (sl != null && sl < Model.SHORT_NIGHT && h >= 11 && h < 20 && M.totals(k, "snack").n == 0) M.proteinClose(k) else null
        val pick = if (Q != null && Q.kcalLeft >= 150) Q.picks.firstOrNull() else null
        val snack = if (pick == null) null else Next("snack", "sleep", "sleep", "Short night: plan a filling snack", "Same calories, more protein. ${pick.n} gives ${Model.jsStr(pick.p)} g.", "Add snack", go("addto", "m" to "snack"))
        if (snack != null && m == "snack") return snack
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
        if (snack != null) return snack
        if (noBackup && sec("food").size >= 3) return Next("backup", "accent", "copy", "No backup yet", "Pick a folder once. A copy goes there every day.", "Choose folder", go("bkpick"))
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
            "pet" to ((M.S["settings"] as? J)?.get("pet") != "off"),
        )
    }

    // ---------- Food ----------
    // native.js shellFood(): the diary of one day as the shell draws it (Food.kt), with the same words and figures as the
    // page's Food (view-food.js). Two things are the screen's own and come in from it: whether the day's summary is open
    // (fsumOpen) and the done state of the Due card just after an action (flow.js FLOW), which the engine never holds.

    private fun J.d(k: String): Double? = this[k] as? Double
    private fun entries(k: String): List<J> = (sec("food")[k] as? List<J>) ?: emptyList()
    private val MONTHS_LONG = listOf("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December")
    private fun dayName(k: String) = LocalDate.parse(k).dayOfWeek.getDisplayName(TextStyle.FULL, Locale.ENGLISH)

    /** view-food.js dayColor: within OK.kcal of the target good, past it over, under it fuel; nothing logged track. */
    private fun dayColour(k: String, Tg: Model.Targets): String {
        val t = M.totals(k); val f = t.k / Tg.kcal; val ok = R.ok["kcal"]!!
        return if (t.n == 0) "track" else if (f > 1 + ok) "mid" else if (f >= 1 - ok) "good" else "fuel"
    }

    /** view-food.js usualFor: the foods you log most at a meal, then the meal's usual list, less what is logged already. */
    private fun usualFor(day: String, m: String, n: Int): List<J> {
        val fr = (sec("freq")[m] as? J) ?: emptyMap()
        val logged = entries(day).filter { it["m"] == m }.map { it["id"] }.toHashSet()
        val ids = LinkedHashSet<String>(fr.keys.sortedByDescending { (fr[it] as? Double) ?: 0.0 }).apply { addAll(R.usual[m] ?: emptyList()) }
        return ids.mapNotNull { M.food(it) }.filter { !logged.contains(it["id"]) }.take(n)
    }

    /** view-food.js coach: one concrete suggestion, built from what is left of the day. */
    fun coach(Tg: Model.Targets, t: Model.Tot, k: String): String {
        val pLeft = Tg.protein - t.p; val kLeft = Tg.kcal - t.k; val per = Tg.perMeal
        if (t.n == 0) return if (k == M.today && M.minute / 60 < 11) "Start with ${Model.jsStr(per)} g protein: whey or dahi." else "Start with protein: whey, usal or dahi."
        if (kLeft < -100) return "${Model.fmt(-kLeft)} kcal over. One day does not move the trend; the 7-day average does. Log it and carry on."
        if (pLeft <= 8) return if (t.fb < Tg.fibre - 8) "Protein done. Fibre is short: a peru, koshimbir, or bhakri instead of poli closes it." else "Protein done. Whatever calories remain are yours to spend."
        val low = if (k == M.today) R.meals.filter { it != "snack" && M.totals(k, it).n != 0 && M.totals(k, it).p < per * 0.6 }.map { mealName(it).lowercase() } else emptyList()
        val wheyToday = entries(k).filter { it["id"] == "whey" }.sumOf { it.d("q") ?: 0.0 }
        val pick = ArrayList<J>(); var p = 0.0; var kc = 0.0
        for (id in R.gap) {
            val f = M.food(id)
            if (f == null || pick.size >= 3 || pLeft - p <= 8) break
            val fk = f.d("k") ?: 0.0
            if ((id == "whey" && wheyToday >= 2) || kc + fk > kLeft) continue
            pick.add(f); p += f.d("p") ?: 0.0; kc += fk
        }
        val lead = if (low.isEmpty()) "" else "${low.joinToString(" and ").replaceFirstChar { it.uppercase() }} ${if (low.size > 1) "were" else "was"} light on protein. "
        if (pick.isEmpty()) return "$lead${Math.round(pLeft)} g protein short with ${Model.fmt(max(0.0, kLeft))} kcal left. Whey in water is the leanest fix: 24 g for 120 kcal."
        return "$lead${Math.round(pLeft)} g protein to go. ${pick.joinToString(" + ") { "${(it["u"] as String).replace(Regex(" \\(.*"), "")} ${(it["n"] as String).lowercase()}" }} gives ${Math.round(p)} g for ${Model.fmt(kc)} kcal."
    }

    /** play.js blockPlan: protein as blocks of ten grams (twenty on a very large target). */
    private fun blockPlan(have: Double, target: Double): Map<String, Any?> {
        val size = if (target > 240) 20.0 else 10.0; val need = max(1.0, Math.ceil(target / size)); val h = max(0.0, have) / size
        val full = Math.floor(h + 1e-9); val slots = minOf(need + 4, max(need, Math.ceil(h - 1e-9)))
        return linkedMapOf("slots" to slots, "full" to minOf(full, slots), "part" to if (full >= slots) 0.0 else Math.round((h - full) * 1000) / 1000.0,
            "at" to target / size, "crossed" to (have >= target))
    }

    /** flow.js DUE.food: on today from 6 am, the meal that is due, else protein behind for the hour; null otherwise. */
    internal fun dueFood(day: String): Map<String, Any?>? {
        val k = M.today; val m = M.nextMeal()
        if (day != k || M.minute / 60 < 6) return null
        if (M.mealDue(k, m)) return linkedMapOf("done" to false, "id" to "meal", "c" to "fuel", "icon" to R.mealIcon[m], "t" to "${mealName(m)} not logged", "s" to "",
            "b" to "Log ${mealName(m).lowercase()}", "go" to go("addto", "m" to m), "picks" to emptyList<Any?>(), "m" to m)
        val P = F.factOf("proteinGap").read as Model.Protein
        if (!P.behind || P.m == null) return null
        return linkedMapOf("done" to false, "id" to "protein", "c" to "pro", "icon" to "bolt", "t" to "Protein ${Model.jsStr(P.have)} of ${Model.jsStr(P.target)} g: ${F.factText("proteinGap")} to go",
            "s" to "", "b" to "Add protein", "go" to go("addto", "m" to P.m),
            "picks" to P.picks.map { x -> linkedMapOf("t" to "+ ${x.n}${if (x.q == 1.0) "" else " ×${Model.qtxt(x.q)}"}", "s" to "${Model.jsStr(x.p)} g",
                "go" to go("q", "m" to P.m, "id" to x.id, "d" to Model.jsStr(x.q))) }, "m" to P.m)
    }

    /** view-food.js proteinLineText: protein at each main meal over 14 days, in words; null under three meals. */
    fun proteinLineText(): String? {
        val P = I.proteinMeals(M.today, 14)
        if (P.tot < 3) return null
        val s1 = P.short
        val tip = if (s1 == null) "" else " ${s1.label} short most, by about ${Math.round(s1.gap!!)} g${if (P.fix.isNotEmpty()) ": ${Week.fixText(P.fix)}" else ""}."
        return "${P.hit} of ${P.tot} main meals reached ${Model.jsStr(P.target)} g.$tip"
    }

    /** view-food.js foodHrvText: late and large dinners against the next morning's HRV, or how many mornings each still needs. */
    fun foodHrvText(): String {
        if (sec("hrv").isEmpty()) return ""
        val D = I.hrvDrivers(); val lines = ArrayList<String>(); val need = ArrayList<Triple<String, Int, Int>>()
        for ((id, short) in listOf("late" to "Dinner after 9 pm", "big" to "Large dinner")) {
            val f = D.factors.find { it.F.id == id } ?: continue
            if (f.status == "need") need.add(Triple(short, max(0, Insights.DRV_MIN - f.n1), max(0, Insights.DRV_MIN - f.n0)))
            else lines.add("$short: HRV ${Model.signed(f.eff!!)}% next morning (95% ${Model.signed(f.lo!!)} to ${Model.signed(f.hi!!)})${if (f.holds == true) "" else ", not clear"}")
        }
        if (need.size == 2) lines.add("Late and large dinners: ${max(need[0].second, need[1].second)} more of each to read")
        else for ((short, a, b) in need) lines.add("$short: $a more such and $b other mornings to read")
        if (lines.isEmpty()) return ""
        val h = I.lastMealHour(Days.shift(M.today, -1))
        val last = if (h != null) "Last eaten yesterday at ${Insights.hm(Math.round((h % 24) * 60).toDouble())}${if (h >= 21) " (late)" else ""}. " else ""
        return "$last${lines.joinToString(". ")}."
    }

    /** native.js shellFood(): everything Food shows for `day`, as plain values. */
    fun food(day: String = M.today, open: Boolean = true): Map<String, Any?> {
        val Tg = M.targets(); val t = M.totals(day); val now = M.today; val isToday = day == now; val y = Days.shift(day, -1); val ws = M.weekStart(day)
        val left = Tg.kcal - t.k; val per = Tg.perMeal; val pmOk = R.ok["share"]!!
        val carbRef = max(50.0, (Tg.kcal - 4 * Tg.protein - 0.3 * Tg.kcal) / 4); val fatRef = 0.3 * Tg.kcal / 9
        val B = blockPlan(t.p, Tg.protein); val N = dueFood(day)
        val ym = M.nextMeal(); val dupe = N != null && N["id"] == "meal" && N["m"] == ym; val yt = M.totals(y)
        val list = entries(day)
        fun mac(l: String, c: String, v: Double, of: Double?, ref: Double) = linkedMapOf<String, Any?>("l" to l, "c" to c, "v" to Model.round(v), "of" to of, "f" to if (ref != 0.0) v / ref else 0.0)
        val lines = ArrayList<Map<String, Any?>>()
        proteinLineText()?.let { lines.add(linkedMapOf("t" to "Protein at each meal, 14 days", "s" to plainText(it), "href" to "", "icon" to "bolt", "c" to "pro")) }
        foodHrvText().takeIf { it.isNotEmpty() }?.let { lines.add(linkedMapOf("t" to "Food and your mornings", "s" to plainText(it), "href" to "#review-links", "icon" to "heart", "c" to "heart")) }
        val logged = sec("food")[day] != null
        return linkedMapOf(
            "k" to day, "isToday" to isToday,
            "title" to if (isToday) "Today" else if (day == Days.shift(now, -1)) "Yesterday" else dayName(day),
            "sub" to "Food · ${LocalDate.parse(day).dayOfMonth} ${MONTHS_LONG[LocalDate.parse(day).monthValue - 1]}", "tl" to "#day-${day.replace("-", "")}",
            "prev" to y, "next" to if (day < now) Days.shift(day, 1) else null,
            "week" to (0..6).map { i -> val k = Days.shift(ws, i); val x = M.totals(k)
                linkedMapOf("k" to k, "w" to dayName(k).take(1), "n" to k.substring(8).toDouble(), "f" to if (x.n != 0) minOf(1.0, x.k / Tg.kcal) else 0.0,
                    "c" to dayColour(k, Tg), "on" to (k == day), "today" to (k == now), "fut" to (k > now), "full" to (sec("food")[k] != null && M.isComplete(k))) },
            "sum" to linkedMapOf(
                "left" to abs(Model.round(left)), "over" to (left < 0), "eaten" to Model.round(t.k), "target" to Tg.kcal, "f" to t.k / Tg.kcal,
                "targetTxt" to plainText(F.factText("kcal")), "targetSure" to plainText(F.sureText("kcal")), "burn" to plainText(F.factText("burn")), "burnSure" to plainText(F.sureText("burn")),
                "macs" to listOf(mac("Protein", "pro", t.p, Tg.protein, Tg.protein), mac("Carbs", "carb", t.c, null, carbRef), mac("Fat", "fat", t.ft, null, fatRef), mac("Fibre", "fibre", t.fb, Tg.fibre, Tg.fibre)),
                "known" to if (t.n != 0 && t.kn < t.k * 0.97) "Carbs and fat known for ${Math.round(t.kn / t.k * 100)}% of the day's energy." else "",
                "coach" to plainText(coach(Tg, t, day)), "open" to open),
            "blocks" to LinkedHashMap(B).apply { remove("size"); put("p", Model.round(t.p)); put("target", Tg.protein) },
            "due" to N?.let { LinkedHashMap(it).apply { remove("m") } },
            "find" to if (dupe) null else linkedMapOf("m" to ym, "l" to "Find ${mealName(ym).lowercase()}"),
            "copy" to if (t.n == 0 && yt.n != 0 && day <= now) Model.round(yt.k) else null,
            "meals" to R.meals.map { m ->
                val mt = M.totals(day, m); val main = m != "snack"; val my = M.totals(y, m); val sk = main && mt.n == 0 && M.mealSkipped(day, m)
                val chips = ArrayList<Map<String, Any?>>()
                if (!sk) {
                    val U = if (mt.n != 0) null else M.usualMeal(m, day); val has = U?.items?.map { it["id"] }.orEmpty()
                    if (U != null) chips.add(linkedMapOf("t" to M.usualMealWord(U), "s" to Model.fmt(U.k), "icon" to "copy", "go" to go("copyusual", "m" to m)))
                    if (mt.n == 0 && my.n != 0 && Model.round(my.k) != (U?.let { Model.round(it.k) } ?: -1.0)) chips.add(linkedMapOf("t" to "Yesterday’s", "s" to Model.fmt(my.k), "icon" to "copy", "go" to go("copy", "m" to m)))
                    for (f in usualFor(day, m, 5).filter { it["id"] !in has }.take(if (chips.isNotEmpty()) 1 else 2))
                        chips.add(linkedMapOf("t" to "+ ${(f["n"] as String).replaceFirst(Regex(" \\(.*| /.*"), "")}", "s" to Model.fmt(f.d("k") ?: 0.0), "go" to go("q", "m" to m, "id" to f["id"] as String, "d" to "1")))
                    while (chips.size > 3) chips.removeAt(chips.size - 1)
                }
                if (main && mt.n == 0 && day <= now) chips.add(linkedMapOf("t" to if (sk) "✓ Skipped" else "Skipped", "s" to "", "on" to sk, "go" to go("skip", "m" to m)))
                linkedMapOf("m" to m, "l" to mealName(m), "icon" to R.mealIcon[m], "k" to Model.round(mt.k), "p" to Model.round(mt.p), "per" to if (main) per else 0.0,
                    "pOk" to (main && mt.p >= per * pmOk), "n" to mt.n.toDouble(),
                    "rows" to list.withIndex().filter { it.value["m"] == m }.map { (i, e) -> val q = e.d("q") ?: 0.0
                        linkedMapOf<String, Any?>("i" to i.toDouble(), "id" to e["id"], "n" to e["n"], "s" to "${M.portion(e)} · ${Model.jsStr(Model.r1((e.d("p") ?: 0.0) * q))} g protein",
                            "kc" to Model.round((e.d("k") ?: 0.0) * q), "k1" to e["k"], "p1" to e["p"], "q" to e["q"]).apply { if (e.containsKey("u")) put("u", e["u"]) } },
                    "chips" to chips, "plate" to (list.count { it["m"] == m } >= 2))
            },
            "again" to if (day < now) "Add today" else "Again",
            "full" to if (logged) linkedMapOf("done" to M.isComplete(day), "t" to if (M.isComplete(day)) "Counts toward learning your burn."
                else if (isToday && M.mealsMissing(day).isNotEmpty()) "Still going: left out of your burn until each meal is logged or skipped." else "Looks incomplete, so it is left out of learning your burn.") else null,
            "split" to if (t.n != 0) linkedMapOf(
                "per" to per,
                "pbars" to R.meals.filter { it != "snack" }.map { m -> val p = M.totals(day, m).p; linkedMapOf("l" to mealName(m), "p" to Model.round(p), "f" to p / per) },
                "kcal" to R.meals.filter { M.totals(day, it).n != 0 }.map { m -> val k = M.totals(day, m).k; linkedMapOf("l" to mealName(m), "k" to Model.round(k), "pct" to Model.round(k / t.k * 100)) },
            ) else null,
            "lines" to lines,
        )
    }
}
