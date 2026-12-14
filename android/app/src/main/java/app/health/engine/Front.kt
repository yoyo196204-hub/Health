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
        val pLeft = Tg.protein - t.p; val kLeft = Tg.kcal - t.k; val per = Tg.live.perMeal
        if (t.n == 0) return if (k == M.today && M.minute / 60 < 11) "Start with ${Model.jsStr(per)} g protein: whey, or dahi with chilla." else "Start with protein: whey, usal or dahi."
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
    private fun dueFood(day: String): Map<String, Any?>? {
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
        val left = Tg.kcal - t.k; val per = Tg.live.perMeal; val pmOk = R.ok["share"]!!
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
                    if (mt.n == 0 && my.n != 0) chips.add(linkedMapOf("t" to "Yesterday’s", "s" to Model.fmt(my.k), "icon" to "copy", "go" to go("copy", "m" to m)))
                    for (f in usualFor(day, m, if (chips.isNotEmpty()) 1 else 2))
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

    // ---------- Heart ----------
    // native.js shellHeart(): Recovery and Sleep as the shell draws them (Heart.kt), with the page's words and figures
    // (view-recovery.js). What only the phone knows comes in as [Live]: the strap's connection, the sync, which sub-tab
    // and chart are showing, and whether the watch apps and Usage access are there. The defaults are a closed app's.

    /** The phone's side of Heart: none of it is in the stored data. */
    data class Live(
        val native: Boolean = false, val wide: Boolean = false, val sub: String = "rec", val trend: String = "hrv",
        /** h9.js HR: the connection, a recording running, the live rate, and a morning check running or just read. */
        val strapConn: String = "idle", val strapMode: String? = null, val bpm: Double? = null, val amLive: Boolean = false,
        /** Opened for the morning check (flow.js CTX.am). */
        val ctxAm: Boolean = false,
        /** Which watch apps are on this phone (native.js APP.gb, APP.zepp). */
        val gb: Boolean = false, val zepp: Boolean = false,
        /** The sync line (native.js SYNC) as the frame shows it, Health Connect granted, and pull-to-sync running. */
        val sync: Map<String, Any?>? = null, val granted: Boolean = false, val pulling: Boolean = false,
        /** Phone after 10 pm: null when not offered, false until Usage access is allowed. */
        val scr: Boolean? = null,
        /** The Due card's done state just after an action (flow.js FLOW.show.recovery), which the engine never holds. */
        val dueDone: Map<String, Any?>? = null,
    )

    private fun why(key: String, t: String): Map<String, Any?>? = if (R.evid.contains(key)) linkedMapOf("t" to t, "href" to "#why-$key") else null
    private fun noWhy(s: String?): String = plainText((s ?: "").replace(Regex("<a class=\"why\"[^>]*>[\\s\\S]*?</a>"), ""))
    private fun num(v: Double) = Model.jsStr(v)
    private fun r1s(v: Double) = Model.jsStr(Model.r1(v))
    private fun rnd(v: Double) = Model.jsStr(Math.round(v).toDouble())
    private fun dl(k: String) = Facts.dateLabel(k)
    /** dateLabel(k, { weekday: 'short', day: 'numeric', month: 'short' }) in en-IN: "Fri, 20 Nov"; with the year: "Fri, 20 Nov, 26". */
    private fun dlw(k: String, year: Boolean = false): String {
        val d = LocalDate.parse(k)
        return "${d.dayOfWeek.getDisplayName(TextStyle.SHORT, Locale.ENGLISH)}, ${dl(k)}${if (year) ", %02d".format(d.year % 100) else ""}"
    }
    /** lib.js hm, which prints NaN for a night whose length is not known. */
    private fun hmJs(min: Double) = if (min.isNaN()) "NaN:NaN" else Insights.hm(min)
    private fun J.n(k: String): Double? = this[k] as? Double
    private fun truthy(v: Double?) = v != null && v != 0.0 && !v.isNaN()

    /** A watch app name as native.js watchApp() reads it: the one worn, else whichever is on this phone. */
    private fun watchApp(L: Live): String {
        val w = M.wornWatch()
        if (w == "Gadgetbridge" || w == "Zepp") return w
        return if (L.gb && !L.zepp) "Gadgetbridge" else "Zepp"
    }
    private fun watchAppHere(L: Live) = if (watchApp(L) == "Gadgetbridge") L.gb else L.zepp

    /** native.js shellChart: a chart as its series (points by day index), its band and goal, and the words under the finger. */
    private fun chart(days: List<String>, dots: Map<String, Any?> = emptyMap(), line: Map<String, Double> = emptyMap(), bars: Map<String, Any?> = emptyMap(),
                      band: List<Double>? = null, goal: Double? = null, zero: Boolean = false, dp: Int = 0, read: ((String) -> String)? = null, c: String? = null, now: Boolean = false): Map<String, Any?>? {
        fun v(x: Any?): Double? = when (x) { is Double -> x; is Map<*, *> -> x["v"] as? Double; else -> null }?.takeIf { it.isFinite() }
        val D = days.mapIndexedNotNull { i, k -> v(dots[k])?.let { listOf(i.toDouble(), it, if ((dots[k] as? Map<*, *>)?.get("hollow") == true) 1.0 else 0.0) } }
        val Ln = days.mapIndexedNotNull { i, k -> v(line[k])?.let { listOf(i.toDouble(), it) } }
        val B = days.mapIndexedNotNull { i, k -> v(bars[k])?.let { listOf(i.toDouble(), it, ((bars[k] as? Map<*, *>)?.get("cls") as? String) ?: "") } }
        if (D.size + Ln.size + B.size < 2) return null
        val n = days.size; val rd = read?.let { f -> days.map { plainText(f(it)) } }
        return linkedMapOf("n" to n.toDouble(), "x" to listOf(0, (n - 1) shr 1, n - 1).map { dl(days[it]) }, "dots" to D, "line" to Ln, "bars" to B,
            "band" to band, "goal" to goal, "zero" to zero, "dp" to dp.toDouble(), "c" to c, "now" to now,
            "read" to rd?.mapIndexed { i, t -> t.ifEmpty { "${dl(days[i])}: ${Facts.DASH}" } }, "last" to (rd?.indexOfLast { it.isNotEmpty() } ?: -1).toDouble())
    }

    /** view-recovery.js amCardDue: a morning check running, just read, or the strap paired with none done today. */
    private fun amCardDue(L: Live) = L.strapMode == "morning" || L.amLive || L.strapConn == "on" || ((M.S["meta"] as J)["h9"] != null && sec("hrv")[M.today] == null)

    /** view-recovery.js heroParts: each part of the number against your usual, and in its place a part that has nothing today. */
    private fun heroParts(RS: Insights.Recovery, L: Live): List<Map<String, Any?>> {
        val to = mapOf("hrv" to "rc-hrv", "whrv" to "rc-night", "rhr" to "rc-rhr", "sleep" to "rc-sleep", "br" to "rc-night"); val wa = watchApp(L)
        val have = RS.parts.map { p -> linkedMapOf<String, Any?>("l" to p.label, "note" to p.note, "v" to p.v, "z" to Stats.clamp(p.z, -2.5, 2.5), "to" to to[p.id]) }
        val none = listOf(
            listOf(listOf("hrv", "whrv"), "HRV", "rc-hrv", if (M.strapInUse()) "do a morning check" else if (M.watchSends("hrv", "hv")) "sync $wa" else "$wa sends none"),
            listOf(listOf("rhr"), "Resting HR", "rc-rhr", "none yet today"),
            listOf(listOf("sleep"), "Sleep", "rc-sleep", "sync $wa"),
            listOf(listOf("br"), "Breathing", "rc-night", if (M.watchSends("breathing", "br")) "sync $wa" else "$wa sends none"),
        ).filter { x -> RS.parts.none { p -> (x[0] as List<*>).contains(p.id) } }
            .map { x -> linkedMapOf<String, Any?>("l" to x[1], "note" to x[3], "v" to Facts.DASH, "z" to null, "to" to x[2]) }
        return have + none
    }

    /** view-recovery.js hrvRangeSure: how well the usual range is pinned down, against ±10% of it. */
    private fun hrvRangeSure(V: Hrv.State): Double { val s = kotlin.math.ln(V.hi!! / V.lo!!); val n = max(1, minOf(V.n, 28)); return 1.96 * s / Math.sqrt(n.toDouble()) / 0.1 }

    private fun hrvCard(): Map<String, Any?> {
        val V = M.hrv.state(M.today); val days = Days.range(30, M.today); val dots = LinkedHashMap<String, Any?>(); val line = LinkedHashMap<String, Double>()
        val H = sec("hrv")
        for (k in days) {
            ((H[k] as? J)?.n("rmssd"))?.let { dots[k] = it }
            val W = M.hrv.state(k); if (W.roll != null && W.week >= 3) line[k] = W.roll
        }
        val read = { k: String -> val d = dots[k] as Double?; val l = line[k]
            if (d != null || l != null) "${dl(k)}${if (d != null) " · ${r1s(d)} ms" else ""}${if (l != null) " · 7-day ${r1s(l)}" else ""}" else "" }
        val range = R.range; val hr = F.factText("hrvRange")
        val status = if (V.lo == null) "${Model.plural(V.n, "reading")} so far. ${V.need} more and $range appears."
            else if (V.state == null) "${Facts.upper1(range)} is $hr ms${if (V.provisional == true) " (provisional until 2 weeks of readings)" else ""}. Three readings this week give a 7-day average to compare with it."
            else "7-day average ${r1s(V.roll!!)} ms is ${if (V.state == "low") "below" else if (V.state == "high") "above" else "inside"} $range of $hr ms${if (V.provisional == true) " (provisional)" else ""}.${
                if (V.state == "high") " Usually good; persistently high after hard training can mean saturation." else ""}"
        val pat = if (V.state != null && V.hrDelta != null) " Morning heart rate over the same days: ${Model.signed(V.hrDelta, 1)} bpm against the baseline weeks${
            if (V.state == "low") (if (V.hrDelta >= 3) ", the pattern that usually means fatigue, illness, short sleep or alcohol." else ", so the fall in HRV is the weaker kind of signal.") else "."}" else ""
        val text = if (V.state == "normal" && V.provisional != true) "" else status + if (V.state == "low") pat else ""
        val hist = H.keys.sortedDescending().take(60).map { k -> val x = H[k] as J; val q = x.n("q")
            linkedMapOf("k" to k, "d" to dlw(k, true), "t" to "${r1s(x.n("rmssd")!!)} ms · ${rnd(x.n("hr")!!)} bpm${if (truthy(q)) " · ${num(q!!)}% clean" else ""}") }
        return linkedMapOf(
            "stats" to listOf(listOf(V.now?.let { r1s(it.rmssd) } ?: Facts.DASH, "today, ms"), listOf(V.roll?.let { r1s(it) } ?: Facts.DASH, "7-day average"),
                listOf(if (V.lo != null) plainText(hr) else Facts.DASH, "usual range")),
            "sure" to if (V.lo != null) linkedMapOf("f" to Stats.clamp(hrvRangeSure(V), 0.08, 1.0),
                "l" to "${Facts.upper1(range)} ${r1s(V.lo)} to ${r1s(V.hi!!)} ms, from ${Model.plural(V.n, "morning check")}${if (V.provisional == true) ", provisional" else ""}") else null,
            "chart" to chart(days, dots = dots, line = line, band = if (V.lo != null) listOf(V.lo, V.hi!!) else null, now = true, read = read, c = "heart"),
            "key" to listOf(listOf("dot", "daily"), listOf("line", "7-day average"), listOf("band", range)), "text" to noWhy(text), "flag" to (V.state == "low"),
            "hist" to hist, "how" to why("hrv", "How it is read"),
        )
    }

    private fun rhrCard(): Map<String, Any?> {
        val days = Days.range(30, M.today); val Rt = M.rhrTrend(); val C = M.calibration(); val dots = LinkedHashMap<String, Any?>(); val sleepHr = LinkedHashMap<String, Double>()
        for (k in days) M.restingHR(k, true)?.let { dots[k] = linkedMapOf("v" to it.v, "hollow" to (it.src == "watch" || it.odd)) }
        for (k in days) (sec("sleepx")[k] as? J)?.n("hr")?.takeIf { truthy(it) }?.let { sleepHr[k] = it }
        val read = { k: String -> val d = (dots[k] as? Map<*, *>)?.get("v") as Double?; val s = sleepHr[k]
            if (d != null || s != null) "${dl(k)}${if (d != null) " · resting ${rnd(d)}" else ""}${if (s != null) " · asleep ${rnd(s)}" else ""} bpm" else "" }
        val mode = M.rhrMode()
        val note = if (mode == "both") "Strap mornings are used as they are; watch days are shifted by ${Model.signed(-C.rest.bias!!, 1)} bpm to match the strap."
            else if (mode == "watch") "From the watch alone until 5 mornings have both a morning check and a watch reading; mixing them earlier would show the change of device as a change in you."
            else "From morning checks with the strap."
        val sh = M.sleepStats(7).hr
        return linkedMapOf(
            "stats" to listOf(listOf(if (truthy(Rt.now)) rnd(Rt.now!!) else Facts.DASH, "resting, 7 days"), listOf(Rt.delta?.let { Model.signed(it, 1) } ?: Facts.DASH, "bpm vs 3 weeks before"),
                listOf(if (truthy(sh)) rnd(sh!!) else Facts.DASH, "sleeping, 7 days")),
            "sure" to null, "chart" to chart(days, dots = dots, line = sleepHr, read = read, c = "heart"),
            "key" to listOf(listOf("dot", "resting, strap"), listOf("hollow", "resting, watch"), listOf("line", "sleeping, watch")),
            "text" to if (mode == "both") "" else note, "flag" to false, "hist" to emptyList<Any?>(), "how" to why("rhr", "What moves it"),
        )
    }

    /** view-today.js illReasons: the two nights' resting rate and HRV against your usual, and skin temperature when it rose too. */
    private fun illReasons(I: Model.Illness): List<String> {
        val a = I.nights[0]; val b = I.nights[1]; val src = { x: String? -> if (x == "strap") "strap" else "watch" }
        return listOf("Resting heart rate ${rnd(a.rhr!!.v)} and ${rnd(b.rhr!!.v)} bpm; your usual is ${rnd(a.rhr.m!!)} (${src(b.rhr.src)})",
            "HRV ${rnd(a.hrv.v!!)} and ${rnd(b.hrv.v!!)} ms; ${R.range} is ${rnd(b.hrv.lo!!)}–${rnd(b.hrv.hi!!)} (${if (b.hrv.src == "strap") "strap, morning" else "watch, overnight"})") +
            if (I.skinUp) listOf("Skin temperature in sleep ${Model.signed(a.skin!!.dev!!, 1)} and ${Model.signed(b.skin!!.dev!!, 1)} °C from your usual (watch)") else emptyList()
    }

    /** One night's length from its record: off, else on plus time in bed, else on plus the stages (NaN when one is missing, as JS adds them). */
    private fun nightEnd(x: J): Double {
        val on = x.n("on")!!
        x.n("off")?.let { return it }
        val bed = x.n("bed"); if (truthy(bed)) return on + bed!!
        val parts = listOf("d", "l", "r", "w").map { x.n(it) }
        return if (parts.any { it == null }) Double.NaN else on + parts.sumOf { it!! }
    }

    private fun sleepCard(L: Live): Map<String, Any?> {
        val k0 = M.today; val SL = sec("sleep"); val SX = sec("sleepx"); val ok = R.ok
        val Ls = M.sleepStats(14); val days = Days.range(14, k0); val bars = LinkedHashMap<String, Any?>()
        for (k in days) (SL[k] as? Double)?.let { bars[k] = linkedMapOf("v" to it, "cls" to if (it < ok["sleepLow"]!!) "low" else if (it >= ok["sleep"]!!) "ok" else "") }
        val read = { k: String -> (bars[k] as? Map<*, *>)?.let { "${dlw(k)} · ${r1s(it["v"] as Double)} h" } ?: "" }
        val Q = I.sri(); val Jl = F.K.socialJetlag()
        val bandWord = mapOf("high" to "more regular than most", "typical" to "typical", "low" to "less regular than most", "verylow" to "among the least regular")
        val reg = if (Q.v != null) "regularity ${rnd(Q.v)} (${bandWord[Q.band]})" else if (Ls.midSd != null) "timing ±${rnd(Ls.midSd)} min" else ""
        val fix = if (Jl.v != null && Jl.v >= 1) "Weekends run ${r1s(Jl.v)} h later: wake within an hour of your weekday time."
            else if (Ls.avg != null && Ls.avg < ok["sleepAvg"]!!) "Short: protect sleep before cutting calories."
            else if (Q.band == "low" || Q.band == "verylow" || (Ls.midSd ?: 0.0) > 60) "A fixed wake time, days off included, is the lever." else ""
        val left = if (Ls.out != 0) " ${Model.plural(Ls.out, "night")} left out: watch off during it." else ""
        val line = if (Ls.avg != null) "${r1s(Ls.avg)} h a night${if (reg.isNotEmpty()) " · $reg" else ""}.$left $fix" else "Bars under 6 h are marked."
        // The last seven nights, newest first.
        val nights = Days.range(7, k0).reversed().filter { SL[it] != null || SX[it] != null }.map { k ->
            val x = SX[k] as? J; val v = SL[k] as? Double
            val V = Beats.versus(v, Days.range(28, Days.shift(k, -1)).map { SL[it] })
            val t = listOf(if (x?.n("on") != null) "${hmJs(x.n("on")!!)}–${hmJs(nightEnd(x))}" else "", if (truthy(x?.n("hr"))) "sleeping ${rnd(x!!.n("hr")!!)} bpm" else "").filter { it.isNotEmpty() }.joinToString(" · ")
            val seg = x?.get("seg") as? List<*>
            linkedMapOf("k" to k, "d" to dlw(k), "h" to if (v != null) "${r1s(v)} h" else Facts.DASH, "t" to t,
                "vw" to if (V.word != null && V.word != "usual") V.word else "", "bad" to ((V.z ?: 0.0) < 0),
                "st" to if (x == null) null else if (!seg.isNullOrEmpty()) linkedMapOf("seg" to seg.map { s -> (s as List<*>).take(3) })
                    else linkedMapOf("w" to (x.n("w") ?: 0.0), "l" to (x.n("l") ?: 0.0), "d" to (x.n("d") ?: 0.0), "r" to (x.n("r") ?: 0.0)))
        }
        return linkedMapOf(
            "chart" to chart(days, bars = bars, goal = 7.0, zero = true, dp = 1, read = read, c = "sleep"), "text" to noWhy(line),
            "how" to why("sleep", "Why it matters"), "regular" to why("regular", "Timing"),
            "timing" to sleepTiming(), "nights" to nights, "screen" to screenCard(L), "night" to nightCard(),
        )
    }

    /** view-recovery.js sleepTimingData: when each of the last 30 nights began and ended, with your usual times. */
    private fun sleepTiming(): Map<String, Any?>? {
        val days = Days.range(30, M.today); val N = LinkedHashMap<String, Pair<Double, Double>>()
        for (k in days) {
            val x = sec("sleepx")[k] as? J ?: continue; val a = x.n("on") ?: continue
            var b = nightEnd(x); while (b <= a) b += 1440
            if (b - a >= 60 && b - a <= 960) N[k] = a to b
        }
        if (N.size < 5) return null
        val on = Stats.median(N.values.map { it.first })!!; val off = Stats.median(N.values.map { it.second })!!
        val y0 = Math.floor(N.values.minOf { it.first } / 60) * 60; val y1 = Math.ceil(N.values.maxOf { it.second } / 60) * 60
        val n = days.size
        return linkedMapOf("n" to n.toDouble(), "x" to listOf(0, (n - 1) shr 1, n - 1).map { dl(days[it]) }, "y0" to y0, "y1" to y1, "step" to if (y1 - y0 > 600) 180.0 else 120.0,
            "on" to on, "off" to off,
            "bars" to days.mapIndexedNotNull { i, d -> N[d]?.let { listOf(i.toDouble(), it.first, it.second, if (abs(it.first - on) > 60) 1.0 else 0.0) } },
            "read" to days.map { k -> N[k]?.let { "${dlw(k)} · ${hmJs(it.first)}–${hmJs(it.second)}" } ?: "${dl(k)}: ${Facts.DASH}" },
            "last" to days.indexOfLast { N[it] != null }.toDouble(), "usual" to "usual ${hmJs(on)}–${hmJs(off)}")
    }

    /** Minutes on the phone after 10 pm (steps 8 to 31 of the 20:00 to 04:00 night). */
    private fun scrLate(k: String): Double = (((sec("scr")[k] as J)["b"] as List<*>).drop(8)).sumOf { (it as? Double) ?: 0.0 }

    /** view-recovery.js screenData and screenLine: late phone use beside that night's sleep and overnight HRV. */
    private fun screenCard(L: Live): Map<String, Any?>? {
        if (L.scr == null) return null
        if (L.scr == false) return linkedMapOf("ask" to R.scrAsk)
        val SC = sec("scr"); val days = Days.range(30, M.today); val bars = LinkedHashMap<String, Any?>()
        for (k in days) if (SC[k] != null) bars[k] = scrLate(k)
        val read = { k: String -> if (SC[k] != null) { val a = ((SC[k] as J)["a"] as? J)?.keys?.firstOrNull()
            "${dlw(k)} · ${num(scrLate(k))} min${if (!a.isNullOrEmpty()) " · $a" else ""}" } else "" }
        val c = chart(days, bars = bars, zero = true, read = read, c = "sleep")
        return linkedMapOf("chart" to c, "text" to if (c != null) noWhy(screenLine()) else R.scrWait, "how" to why("screen", "The evidence"))
    }
    private fun screenLine(): String {
        val SX = sec("sleepx"); val WX = sec("wx")
        val ks = sec("scr").keys.filter { (SX[it] as? J)?.n("on") != null }
        if (ks.size < 14) return "${ks.size} of 14 nights with sleep so far; then your heavier and lighter phone nights are compared."
        val med = Stats.median(ks.map(::scrLate))!!; val hi = ks.filter { scrLate(it) > med }; val lo = ks.filter { scrLate(it) <= med }
        val hv = { a: List<String> -> a.mapNotNull { (WX[it] as? J)?.n("hv")?.takeIf { v -> v.isFinite() } } }
        val on = Week.compare(hi.map { (SX[it] as J).n("on")!! }, lo.map { (SX[it] as J).n("on")!! }); val hvC = Week.compare(hv(hi), hv(lo))
        fun side(C: Week.Cmp?, u: String, more: String, less: String) = if (C == null) "" else if (C.clear)
            "${rnd(abs(C.d))} $u ${if (C.d > 0) more else less} (95% interval ${rnd(C.lo)} to ${rnd(C.hi)})" else "no clear difference (${rnd(C.lo)} to ${rnd(C.hi)} $u)"
        return "On your ${hi.size} heavier phone nights against ${lo.size} lighter: asleep ${side(on, "min", "later", "earlier")}${if (hvC != null) "; overnight HRV ${side(hvC, "ms", "higher", "lower")}" else ""}. A link, not a cause."
    }

    /** view-recovery.js o2Line: blood oxygen in sleep, in one sentence. */
    private fun o2Line(O: Model.O2): String {
        val left = if (O.left.isNotEmpty()) " ${Model.plural(O.left.size, "night")} left out: under 3 readings in the sleep or the watch off." else ""
        if (O.nights.isEmpty()) return "Blood oxygen in sleep: no night has 3 or more readings inside the sleep yet; turn on all-day blood-oxygen monitoring for the watch.$left"
        val avg = r1s(Stats.mean(O.nights.map { it.v })!!)
        val head = if (O.on) "Blood oxygen in sleep under 92% on ${O.low.size} of ${Model.plural(O.nights.size, "night")} in the last two weeks: worth mentioning to a doctor."
            else "Blood oxygen in sleep: $avg% on average over ${Model.plural(O.nights.size, "night")} in the last two weeks${if (O.low.isNotEmpty()) ", under 92% on ${O.low.size}" else ""}.${
                if (O.ready) "" else " ${Model.plural(O.need, "more night")} before it is read for low nights."}"
        return "$head Wrist SpO2 is not medical grade.$left"
    }
    private fun v7(W: Hrv.Night) = if (W.state == "low") "Below range: a nudge toward an easier day when there is no strap reading." else if (W.state == "high") "Above range." else if (W.state != null) "Inside range." else ""

    /** view-recovery.js nightData: what the watch measures while you sleep, each against its own normal. */
    private fun nightCard(): Map<String, Any?>? {
        val k0 = M.today; val WX = sec("wx"); val days = Days.range(30, k0)
        val WH = M.hrv.nightly("hv", k0, true); val BR = M.hrv.nightly("br", k0); val O = M.spo2Nights()
        val o2 = LinkedHashMap<String, Double>(); val hv = LinkedHashMap<String, Any?>(); val br = LinkedHashMap<String, Any?>()
        for (k in days) { val x = WX[k] as? J ?: continue; x.n("hv")?.takeIf(::truthy)?.let { hv[k] = it }; x.n("br")?.takeIf(::truthy)?.let { br[k] = it }; x.n("o2")?.takeIf(::truthy)?.let { o2[k] = it } }
        if (hv.size + br.size + o2.size < 2 && O.nights.isEmpty() && O.left.isEmpty()) return null
        val vo = WX.keys.sortedDescending().find { truthy((WX[it] as J).n("vo")) }
        val lastK = WX.keys.maxOrNull(); val prev = if (lastK != null) Days.range(28, Days.shift(lastK, -1)) else emptyList()
        fun word(f: String, v: Double): String { val V = Beats.versus(v, prev.map { (WX[it] as? J)?.n(f) }); return if (V.word != null) " Last night: ${V.word} for you (z ${Model.signed(V.z!!, 1)})." else "" }
        val lastHv = lastK?.let { (WX[it] as J).n("hv") }
        val hvText = if (WH.lo != null) "7-day average ${if (truthy(WH.roll)) rnd(WH.roll!!) + " ms" else Facts.DASH} against its own range of ${rnd(WH.lo)}–${rnd(WH.hi!!)} ms. ${v7(WH)} Kept apart from the strap's morning check: a different measurement, and one Amazfit has not published a validation for.${
            if (truthy(lastHv)) word("hv", lastHv!!) else ""}"
            else "${Model.plural(WH.n, "night")} so far; its own range appears after ${WH.need} more."
        val brBand = if (BR.base != null) listOf(BR.base - max(1.0, 2 * BR.sd!!), BR.base + max(1.0, 2 * BR.sd)) else null
        val brText = if (BR.base != null) "Usually ${r1s(BR.base)} breaths a minute${if (BR.now != null) "; last night ${r1s(BR.now)}" else ""}. A rise of 1 or more above your usual, beyond the shaded spread, often comes with infection or fever before you feel it, so it nudges the day's verdict."
            else "${Model.plural(BR.n, "night")} so far; a baseline needs ${BR.need} more."
        val anyO2 = o2.isNotEmpty() || O.nights.isNotEmpty() || O.left.isNotEmpty()
        val more = if (anyO2 || vo != null) "${if (anyO2) o2Line(O) else ""} ${if (vo != null) "VO2max estimate ${r1s((WX[vo] as J).n("vo")!!)} (${dl(vo)}): a watch estimate, useful as a trend over months." else ""}" else ""
        return linkedMapOf(
            "hv" to chart(days, dots = hv, band = if (WH.lo != null) listOf(WH.lo, WH.hi!!) else null, read = { k -> (hv[k] as Double?)?.let { "${dl(k)} · ${rnd(it)} ms" } ?: "" }, c = "sleep"),
            "hvText" to noWhy(hvText),
            "br" to chart(days, dots = br, band = brBand, dp = 1, read = { k -> (br[k] as Double?)?.let { "${dl(k)} · ${r1s(it)} a minute" } ?: "" }, c = "sleep"),
            "brText" to noWhy(brText), "more" to noWhy(more), "how" to why("night", "How these are read"),
        )
    }

    /** native.js shellHeart(): Recovery and Sleep as plain values; null where the page keeps Heart (a tablet, Cardio, a
     *  morning check due or running, opened for the morning check). */
    fun heart(L: Live = Live()): Map<String, Any?>? {
        if (L.wide || L.sub == "cardio" || amCardDue(L) || (L.ctxAm && sec("hrv")[M.today] == null)) return null
        val k = M.today; val H = M.hrProfile(); val RS = I.recoveryScore(); val Rd = RS.R; val vd = R.verdictDo[Rd.level]!!; val O = RS.only
        val note = F.factOf("recovery").x["note"] as? String
        val rests = "${plainText(F.sureText("verdict"))}.${if (O != null && RS.score == null) " ${O.label} ${O.v}, ${O.word}." else ""}${if (!note.isNullOrEmpty()) " ${plainText(note)}" else ""}"
        val hc = sec("hrv")[k] as? J; val wa = watchApp(L)
        val hero = linkedMapOf(
            "level" to Rd.level, "zone" to plainText(F.factText("verdict")), "head" to vd[0], "sub" to vd[1],
            "ring" to if (RS.score != null) linkedMapOf("f" to RS.score / 100, "v" to plainText(F.factText("recovery")), "u" to "", "l" to "recovery")
                else if (O != null) linkedMapOf("f" to 0.0, "v" to Model.jsStr(O.n), "u" to if (O.u == "hours") "" else O.u, "l" to if (O.id == "whrv") "HRV" else O.label)
                else linkedMapOf("f" to 0.0, "v" to Facts.DASH, "u" to "", "l" to "learning"),
            "pips" to if (RS.score != null || O != null) RS.signals.map { linkedMapOf("l" to it.label, "on" to it.on) } else emptyList(),
            "parts" to heroParts(RS, L),
            "why" to Rd.why.map { linkedMapOf("t" to plainText(it.text), "href" to "#why-${it.kind}") },
            "note" to "$rests ${if (hc != null) "Morning check done · ${r1s(hc.n("rmssd")!!)} ms." else ""}".trim(), "how" to why("score", "How the number is made"),
            "btn" to if (hc != null) null else if (F.strapState().owned) linkedMapOf("t" to "Start morning check", "go" to linkedMapOf("act" to "amstart", "d" to linkedMapOf<String, Any?>()))
                else if (L.native && watchAppHere(L) && !Rd.night) linkedMapOf("t" to "Sync $wa", "go" to linkedMapOf("act" to "zepp", "d" to linkedMapOf<String, Any?>())) else null,
            "hint" to if (Rd.night || !L.native) null else linkedMapOf("t" to "No night synced. Open $wa, then pull down here.", "b" to if (watchAppHere(L)) "Open $wa" else ""),
        )
        val I0 = M.illness()
        val ill = linkedMapOf("on" to I0.on, "t" to if (I0.on) "Seen two nights in a row. ${illReasons(I0).joinToString(". ")}." else if (I0.ready) "Not seen in the last two nights." else "Not read yet: ${I0.missing.joinToString("; ")}.",
            "how" to why("ill", "How"))
        val n = if (sec("wx").size + sec("steps").size != 0) max(sec("wx").size, sec("steps").size) else 0
        val h = M.minute / 60
        val due = L.dueDone ?: if (L.sub == "rec" && L.native && sec("sleep")[k] == null && h >= 5 && h < 14 && L.granted)
            linkedMapOf("done" to false, "id" to "night", "c" to "sleep", "icon" to "sleep", "t" to "Last night not synced yet", "s" to "", "b" to "Sync now",
                "go" to linkedMapOf("act" to "sync", "d" to linkedMapOf<String, Any?>()), "picks" to emptyList<Any?>()) else null
        val tilde = { b: Boolean -> if (b) "~" else "" }
        return linkedMapOf(
            "sub" to if (L.sub == "sleep") "sleep" else "rec", "rest" to H.rest,
            "eyebrow" to "Resting ${tilde(H.restDefault)}${num(H.rest)} · max ${tilde(H.maxSrc == "formula")}${num(H.max)} bpm${if (H.restDefault || H.maxSrc == "formula") " (est.)" else ""}",
            "strap" to linkedMapOf("on" to (L.strapConn == "on"), "rec" to (L.strapMode != null), "bpm" to L.bpm),
            "sync" to if (L.native) L.sync else null, "pulling" to L.pulling,
            "due" to due, "hero" to hero, "trend" to if (L.trend == "rhr") "rhr" else "hrv", "hrv" to hrvCard(), "rhr" to rhrCard(), "ill" to ill, "sleep" to sleepCard(L),
            "watch" to if (n != 0) Model.plural(n, "day") else "Once the watch syncs",
        )
    }
}
