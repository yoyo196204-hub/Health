package app.health.engine

import java.time.LocalDate
import java.time.LocalDateTime
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.pow
import kotlin.math.sqrt

// The week in review (week.js), and the four-week brief it keeps from (view-review.js briefData): Monday to Sunday
// against the week before, each figure with the days it rests on, a change called real only when Welch's 95% interval
// on the daily values leaves out zero, one focus for the next week, and the weekly review's keep and change.
// Nothing is filled in: a figure with too few days carries how many it has instead of a number.
class Week(val F: Facts) {
    data class Cmp(val d: Double, val lo: Double, val hi: Double, val es: Double?, val clear: Boolean)
    data class Num(val v: Double, val s: String, val a: String, val d: Double?)

    companion object {
        /** Days a week needs for a daily average (week.js WK_NEED). */
        const val NEED = 4
        /** At most three lines a list in the brief (view-review.js BRIEF_MAX). */
        const val BRIEF_MAX = 3
        /** The week focus's subject, as the brief's evidence key (view-review.js FOCUS_EV). */
        val FOCUS_EV = mapOf("protein" to "protein", "spread" to "protein", "sleep" to "sleepdur", "kcal" to "kcal", "steps" to "steps")
        val SHORT = mapOf("Resting heart rate" to "Resting HR", "Weight trend" to "Weight", "Morning HRV" to "HRV")

        /** The Sunday that ends the week to review: today from 17:00 on a Sunday, otherwise the Sunday before. */
        fun weekEnd(now: LocalDateTime): String {
            val d = now.toLocalDate(); val dow = d.dayOfWeek.value % 7
            if (dow == 0 && now.hour >= 17) return d.toString()
            return d.minusDays((if (dow == 0) 7 else dow).toLong()).toString()
        }

        /** Difference of two means with its 95% interval (Welch), and its size in the earlier period's spread (view-watch.js wvCompare). */
        fun compare(a: List<Double>, b: List<Double>, z0: Double? = null): Cmp? {
            if (a.size < 3 || b.size < 3) return null
            val ma = Stats.mean(a)!!; val mb = Stats.mean(b)!!; val sa = Stats.sd(a)!!; val sb = Stats.sd(b)!!
            val va = sa * sa / a.size; val vb = sb * sb / b.size; val se = sqrt(va + vb)
            val z = z0 ?: Insights.t975((va + vb).pow(2) / ((va * va) / (a.size - 1) + (vb * vb) / (b.size - 1)))
            val d = ma - mb
            return Cmp(d, d - z * se, d + z * se, if (sb > 0) d / sb else null, d - z * se > 0 || d + z * se < 0)
        }

        /** "a katori of usal (+9 g, 160 kcal) or whey (+24 g, 120 kcal)" (insights.js fixText). */
        fun fixText(F: List<Insights.Fix>) = F.joinToString(" or ") { "${it.n} (${it.u}, +${Model.jsStr(it.p)} g, ${Model.jsStr(it.k)} kcal)" }

        private val NUM = Regex("([+−-]?[\\d,]*\\.?\\d+)(?:/([\\d,]+))?(?: (g|h|kcal|min)\\b)?")
        private val TAG = Regex("<[^>]*>")
        /** A brief line's figure: the first number in it ("3/12 meals" as a share), and how it is shown (view-review.js briefNum). */
        fun briefNum(v: String): Num? {
            val m = NUM.find(v.replace(TAG, "")) ?: return null
            val a = m.groupValues[1].replace(",", "").replaceFirst("−", "-").toDouble()
            val b = m.groups[2]?.value?.replace(",", "")?.let { it.toDoubleOrNull() ?: Double.NaN }
            return Num(if (b != null && b != 0.0 && !b.isNaN()) a / b else a, m.value, m.groupValues[1], b)
        }
    }

    private val I get() = F.I
    private val M get() = I.M
    private val R get() = Ref.get
    private val X get() = F.X
    private fun sec(n: String) = M.sec(n)
    private fun range(n: Int, end: String) = Days.range(n, end)
    private fun shift(k: String, n: Int) = Days.shift(k, n)
    private fun ok(k: String) = R.ok[k]!!
    private fun js(v: Any?) = Model.jsStr(v)
    private fun r1(x: Double) = js(Model.r1(x))
    private fun round(x: Double) = js(Model.round(x))
    private fun fmt(x: Double) = Model.fmt(x)
    private fun sign(v: Double, d: Int = 0) = Model.signed(v, d)
    private fun truthy(v: Any?) = when (v) { null, false -> false; is Double -> v != 0.0 && !v.isNaN(); is String -> v.isNotEmpty(); else -> true }

    /** The Sunday that ends the week to review, now. */
    fun weekEnd(): String = weekEnd(LocalDateTime.of(LocalDate.parse(M.today), java.time.LocalTime.of(M.minute / 60, M.minute % 60)))

    // ---------- the week's figures ----------
    data class Row(
        val key: String, val label: String, val now: Double?, val was: Double?, val n: Int, val need: Int, val C: Cmp?,
        val unit: String, val target: Double?, val d: Int, val better: String, val why: String, val ln: Boolean = false,
    )
    data class WRow(val n: Int, val now: Double?, val was: Double?, val change: Double?, val pct: Double?) {
        val key = "weight"; val label = "Weight trend"; val unit = "kg"; val need = 3; val d = 1; val why = "trend"
    }
    data class Train(val lifts: Int, val liftsB: Int, val per: Double?, val who: Double, val whoB: Double)
    data class Rows(val end: String, val rows: List<Row>, val W: WRow, val L: Train, val V: Hrv.State, val foodDays: Int) {
        fun row(k: String) = rows.first { it.key == k }
    }

    fun full(k: String) = sec("food")[k] != null && M.isComplete(k)

    fun rows(end: String): Rows = M.cached("WK$end") {
        val T = M.targets(); val cur = range(7, end); val prev = range(7, shift(end, -7)); val kgw = T.live.wt
        fun vals(days: List<String>, f: (String) -> Double?) = days.mapNotNull(f).filter { it.isFinite() }
        fun row(key: String, label: String, unit: String, target: Double?, d: Int, better: String, why: String, need: Int = NEED, ln: Boolean = false, f: (String) -> Double?): Row {
            val a = vals(cur, f); val b = vals(prev, f)
            val now = if (a.size >= need) Stats.mean(a) else null; val was = if (b.size >= need) Stats.mean(b) else null
            return Row(key, label, now, was, a.size, need, if (now != null && was != null) compare(a, b) else null, unit, target, d, better, why, ln)
        }
        val rows = listOf(
            row("kcal", "Calories", "kcal", T.kcal, 0, "near", "logging") { if (full(it)) M.totals(it).k else null },
            row("protein", "Protein", "g", T.protein, 0, "up", "protein") { if (full(it)) M.totals(it).p else null },
            row("fibre", "Fibre", "g", T.fibre, 0, "up", "fibre") { if (full(it)) M.totals(it).fb else null },
            row("steps", "Steps", "", T.live.stepGoal, 0, "up", "steps") { M.stepsOn(it) },
            row("sleep", "Sleep", "h", ok("sleep"), 1, "up", "sleepdur") { M.sleepOn(it) },
            row("rhr", "Resting heart rate", "bpm", null, 0, "down", "rhr") { M.restingHR(it)?.v },
            row("hrv", "Morning HRV", "ms", null, 0, "up", "hrv", need = 3, ln = true) { k -> (sec("hrv")[k] as? J)?.let { (it["rmssd"] as? Double)?.let(::ln) } },
        )
        // Weight: the smoothed trend at each Sunday, not an average of raw weigh-ins.
        val t1 = M.weight.trendOn(end); val t0 = M.weight.trendOn(shift(end, -7)); val wn = cur.count { sec("weights")[it] != null }
        val now = if (wn >= 3) t1 else null
        val change = if (now != null && t0 != null) t1!! - t0 else null
        val W = WRow(wn, now, t0, change, change?.let { it / kgw * 100 })
        // Training: sessions done against the plan's days.
        val lifts = cur.count { truthy(sec("lifts")[it]) }; val liftsB = prev.count { truthy(sec("lifts")[it]) }
        val A = M.activityWeek(end); val Ab = M.activityWeek(shift(end, -7))
        val per = if (M.ogOn()) R.programPer[sec("settings")["prog"]]?.takeIf { it != 0.0 } else null
        Rows(end, rows, W, Train(lifts, liftsB, per, A.who, Ab.who), M.hrv.state(end), cur.count(::full))
    }

    // ---------- one focus for the next week ----------
    data class Focus(val t: String, val b: String, val why: String)
    /** The first of these that the data shows, in order of what moves the outcome most. */
    fun focus(Rw: Rows): Focus {
        val T = M.targets(); val p = Rw.row("protein"); val sl = Rw.row("sleep"); val st = Rw.row("steps"); val kc = Rw.row("kcal")
        if (Rw.foodDays < 4) return Focus("Log four complete days", "${if (Rw.foodDays > 0) "Only ${Model.plural(Rw.foodDays, "day")}" else "No day was"} marked complete; your burn is learned from complete days.", "logging")
        if (p.now != null && p.now < T.protein * ok("share")) return Focus("Protein to ${js(T.protein)} g", "You averaged ${round(p.now)} g. About ${js(T.perMeal)} g at each main meal gets there.", "protein")
        // Enough protein in the day, but not at each meal: the refinement, with foods from your own log.
        val PM = I.proteinMeals(Rw.end, 7)
        if (T.step == null && PM.tot >= 9 && PM.pct!! < 50 && PM.short != null) {
            val s = PM.short; val lbl = s.label.lowercase()
            return Focus("${js(PM.target)} g protein at $lbl",
                "${PM.hit} of ${PM.tot} main meals reached ${js(PM.target)} g this week; $lbl the least often (${s.hit} of ${s.logged}), about ${round(s.gap!!)} g short.${if (PM.fix.isNotEmpty()) " From your own foods: ${fixText(PM.fix)}." else ""}", "spread")
        }
        if (sl.now != null && sl.now < ok("sleepAvg")) return Focus("Sleep at least 7 hours", "You averaged ${r1(sl.now)} h.", "sleep")
        if (kc.now != null && kc.now > T.kcal * (1 + ok("kcal"))) return Focus("Calories to ${fmt(T.kcal)}", "You averaged ${fmt(kc.now)} kcal on complete days, ${fmt(kc.now - T.kcal)} over.", "kcal")
        if (st.now != null && st.now < T.live.stepGoal * ok("steps")) return Focus("Steps to ${fmt(T.live.stepGoal)}", "You averaged ${fmt(st.now)}.", "steps")
        val L = Rw.L
        if (L.per != null && L.lifts < L.per) return Focus("All ${js(L.per)} sessions", "${L.lifts} of ${js(L.per)} done.", "lift")
        return Focus("Keep it as it is", "Every target was met or close. Change nothing for a week.", "rate")
    }

    /** A week's figure as plain text: "1,840 kcal", "7.1 h" (weekVal without its markup). */
    fun value(r: Row, v: Double): String {
        val x = if (r.ln) exp(v) else v
        return (if (r.d != 0) r1(x) else fmt(x)) + if (r.unit.isNotEmpty()) " ${r.unit}" else ""
    }
    /** Whether a clear change went the right way: up, down, or nearer the target; null when neither applies. */
    private fun good(r: Row, d: Double): Boolean? = when (r.better) {
        "up" -> d > 0; "down" -> d < 0
        else -> if (r.target != null && r.target != 0.0) abs(r.now!! - r.target) < abs(r.was!! - r.target) else null
    }
    data class Change(val d: Double, val good: Boolean?)
    /** A change real only when its 95% interval leaves out zero; null for "about the same" (weekChange). */
    fun change(r: Row): Change? {
        if (r.now == null || r.was == null) return null
        val C = r.C ?: return null
        if (!C.clear) return null
        val d = if (r.ln) exp(r.now) - exp(r.was) else C.d
        return Change(d, good(r, d))
    }

    // ---------- what moved ----------
    data class Item(val t: String, val good: Boolean? = null)
    data class Moves(val moved: List<Item>, val held: List<Item>)
    /** What moved in the week (a change clear of the day-to-day spread) and what held, from the same rows as Insights › Week. */
    fun moves(end: String): Moves {
        val Rw = rows(end); val W = Rw.W; val moved = ArrayList<Item>(); val held = ArrayList<Item>()
        val name = { r: Row -> SHORT[r.label] ?: r.label }
        if (W.change != null) (if (abs(W.change) >= 0.2) moved else held).add(Item("Weight ${sign(W.change, 1)} kg", W.change <= 0.05))
        for (r in Rw.rows) {
            if (r.now == null) continue
            val c = change(r)
            if (c != null) moved.add(Item("${name(r)} ${sign(c.d, r.d)}${if (r.unit.isNotEmpty() && r.unit != "kcal") " " + r.unit else ""}", c.good))
            else if (r.was != null) held.add(Item("${name(r)} ${value(r, r.now)}"))
        }
        return Moves(moved, held)
    }

    /** The week as text to share (week.js weekText). */
    fun text(end: String): String {
        val Rw = rows(end); val Fo = focus(Rw); val W = Rw.W
        val lines = arrayListOf("Week ${Facts.dateLabel(shift(end, -6))} – ${Facts.dateLabel(end)}")
        if (W.now != null) lines.add("Weight trend ${r1(W.now)} kg${if (W.change != null) " (${sign(W.change, 1)} kg)" else ""}")
        for (r in Rw.rows) lines.add("${r.label}: ${if (r.now == null) "not enough days (${r.n})" else "${Experiments.fixed(if (r.ln) exp(r.now) else r.now, r.d)} ${r.unit}".trim()}")
        lines.add("Lifting ${Rw.L.lifts}${if (Rw.L.per != null) " of ${js(Rw.L.per)}" else ""} · active minutes ${round(Rw.L.who)}")
        val E = M.targets().live.model
        if (F.factOf("burn").confidence != "formula" && E.e != null) lines.add("Burn learned from intake and weight: ${F.factText("burn")} ± ${fmt(1.96 * E.sd!!)} kcal a day (95%)")
        lines.add("Next week: ${Fo.t}")
        return lines.joinToString("\n")
    }

    // ---------- the four-week brief ----------
    class Line(val w: Double, val t: String, val v: String, val ev: String) { var n: Num? = null }
    data class Brief(val more: List<Line>, val cut: List<Line>, val keep: List<Line>, val nMore: Int, val nCut: Int, val nKeep: Int,
                     val all: Map<String, Line>)
    /** Everything the app reads, in three lists: what to do more of, what to cut down, what to keep. Each line is one of your
     * numbers against the threshold the evidence sets; at most three a list, the largest gap first. */
    fun brief(end: String = M.today): Brief = M.cached("BR$end") {
        val more = ArrayList<Line>(); val cut = ArrayList<Line>(); val keep = ArrayList<Line>()
        val T = M.targets(); val P = I.intakePatterns(end); val Ms = F.K.markers(end)
        val days = range(28, end); val full = days.filter(::full)
        fun add(list: MutableList<Line>, w: Double, t: String, v: String, ev: String) { list.add(Line(w, t, v, ev)) }
        fun by(id: String) = Ms.firstOrNull { it.id == id }
        val st = by("steps"); if (st?.st != null) { if (st.st < 2) add(more, if (st.st == 0) 0.40 else 0.2, "Steps", "${js(st.v)} · aim ${fmt(if (M.ageYears() >= 60) 6000.0 else 8000.0)}", "steps") else add(keep, 0.0, "Steps", js(st.v), "steps") }
        val sm = by("str"); if (sm != null) { if (sm.st == 2) add(keep, 0.0, "Strength training", "${js(sm.v)} min a week", "msa") else add(more, if (sm.st == 0) 0.15 else 0.08, "Strength training", "${js(sm.v)} min a week · aim 30–60", "msa") }
        val ae = by("aer"); if (ae != null) { if (ae.st == 2) add(keep, 0.0, "Active minutes", "${js(ae.v)} a week", "zones") else add(more, if (ae.st == 0) 0.14 else 0.07, "Active minutes", "${js(ae.v)}/150 a week", "zones") }
        val sl = by("sleep"); if (sl?.st != null) { if (sl.st == 2) add(keep, 0.0, "Sleep", "${js(sl.v)} h a night", "sleepdur") else if (sl.at != null && sl.at > 9) add(cut, 0.05, "Time asleep", "${js(sl.v)} h · over 9", "sleepdur") else add(more, if (sl.st == 0) 0.12 else 0.06, "Sleep", "${js(sl.v)} h · aim 7–9", "sleepdur") }
        val sr = by("sri"); if (sr?.st != null) { if (sr.st == 2) add(keep, 0.0, "Sleep regularity", "SRI ${js(sr.v)}", "regular") else add(more, if (sr.st == 0) 0.10 else 0.04, "Regular sleep times", "SRI ${js(sr.v)} · median 81", "regular") }
        val sj = by("sjl"); if (sj?.st != null && sj.st < 2) add(cut, if (sj.st == 0) 0.08 else 0.04, "Weekend clock shift", "${js(sj.v)} h · keep under 1", "sjl")
        // Food: protein (daily and at each main meal), fibre, and energy against the target on complete days.
        if (P.pAvg != null && full.size >= 5) { if (P.pAvg >= T.protein * 0.9) add(keep, 0.0, "Protein", "${round(P.pAvg)} g", "protein") else add(more, 0.13, "Protein", "${round(P.pAvg)} g · target ${js(T.protein)}", "protein") }
        if (T.step == null && P.protein != null && (P.protein.third == null || P.protein.third!! < 50)) add(more, 0.09, "Protein at each meal", "${P.protein.first}/${P.protein.second} meals at ${js(T.perMeal)} g", "spread")
        val fb = full.takeLast(14).map { M.totals(it).fb }.filter { it > 0 }
        if (fb.size >= 5) { val m = Stats.mean(fb)!!; if (m >= T.fibre * 0.9) add(keep, 0.0, "Fibre", "${round(m)} g", "fibre") else add(more, 0.06, "Fibre", "${round(m)} g · target ${js(T.fibre)}", "fibre") }
        if (P.avg != null && full.size >= 5) {
            val d = P.avg - T.kcal
            if (d > T.kcal * ok("kcal")) add(cut, 0.2 + d / T.kcal, "Calories", "${fmt(P.avg)} · target ${fmt(T.kcal)} (+${fmt(d)})", "kcal")
            else if (d >= -T.kcal * ok("kcal")) add(keep, 0.0, "Calories on target", "${fmt(P.avg)} kcal", "kcal")
        }
        val we = P.weekend
        if (we != null && !we.flat && we.lo!! > 100) add(cut, 0.1, "Weekend eating", "+${fmt(we.d!!)} kcal a day (95% ${fmt(we.lo)} to ${fmt(we.hi!!)})", "logging")
        // Outcomes the cohorts read: shown where they are off, as the thing the behaviours above move.
        val wh = by("whtr"); if (wh?.st != null && wh.st < 2) add(cut, 0.12, "Waist", "${js(wh.v)} of height · under 0.5", "waist")
        // What your own HRV says, only factors that survived the false-discovery correction.
        for (f in I.hrvDrivers(end).factors.filter { it.holds == true }) {
            if (f.F.id == "ill" || f.F.id == "hard" || f.F.id == "load") continue
            val v = "HRV ${sign(f.eff!!)}% ${f.F.yes} (95% ${sign(f.lo!!)} to ${sign(f.hi!!)})"
            val t = f.F.x.replace(Regex(" the day before$"), "")
            if (f.eff < 0) add(cut, 0.1 + abs(f.eff) / 100, t, v, "hrvdrivers") else add(keep, 0.0, t, v, "hrvdrivers")
        }
        // The week's one focus is about the last week, these lists about four: a subject the last week slipped on is not one to keep.
        val wk = if (end == M.today) weekEnd() else weekEnd(LocalDate.parse(end).atTime(12, 0))
        val fev = FOCUS_EV[focus(rows(wk)).why]
        if (fev != null) keep.removeAll { it.ev == fev }
        // What was read in the last four weeks: each stream and its days.
        fun n(s: String) = days.count { k -> val x = sec(s)[k]; x != null && (x !is List<*> || x.isNotEmpty()) }
        val read = listOf("food days" to full.size, "weigh-ins" to n("weights"), "waists" to n("waist"), "strap checks" to n("hrv"),
            "watch nights" to n("sleep"), "step days" to n("steps"), "sessions" to n("lifts") + n("cardio"))
        val all = LinkedHashMap<String, Line>()
        for (x in more + cut + keep) { x.n = briefNum(x.v); all[x.t] = x }
        fun top(a: List<Line>) = a.sortedByDescending { it.w }.take(BRIEF_MAX)
        Brief(top(more), top(cut), keep.take(BRIEF_MAX), more.size, cut.size, keep.size, all)
    }

    // ---------- the weekly review ----------
    data class Stream(val id: String, val label: String, val days: List<Boolean>, val n: Int)
    data class Pick(val t: String, val ev: String?)
    data class Ritual(val end: String, val moved: List<Item>, val logged: List<Stream>, val keep: Pick?, val change: Pick, val exp: String?, val say: String, val up: String?)
    /** Once a week: what moved, what was logged (a dot a day), one thing to keep and one to change, and a running experiment. */
    fun ritual(end: String = weekEnd()): Ritual = M.cached("RV$end") {
        val Rw = rows(end); val Fo = focus(Rw); val days = range(7, end); val moved = moves(end).moved
        val streams = listOfNotNull(
            Triple("food", "Food") { k: String -> full(k) },
            Triple("wt", "Weigh-ins") { k: String -> sec("weights")[k] != null },
            Triple("sl", "Nights") { k: String -> M.sleepOn(k) != null },
            Triple("st", "Steps") { k: String -> M.stepsOn(k) != null },
            if (F.strapState().owned) Triple("hrv", "Strap") { k: String -> truthy(sec("hrv")[k]) } else null,
        )
        val logged = streams.map { (id, label, f) -> val d = days.map(f); Stream(id, label, d, d.count { it }) }
        val change = Pick(Fo.t, Fo.why)
        val B = brief(end); val bk = B.keep.firstOrNull { it.ev != Fo.why }; val good = moved.firstOrNull { it.good == true }
        val food = logged.firstOrNull { it.id == "food" }
        val keep = if (bk != null) Pick(bk.t, bk.ev) else if (good != null) Pick(good.t, null) else if (food != null && food.n >= 5) Pick("Logging most days", "logging") else null
        val E = X.list().firstOrNull { it.start <= end && X.last(it) >= shift(end, -6) }
        val Xr = E?.let { X.read(it, end) }
        val exp = Xr?.let { "${it.C.t}: ${if (it.done) Experiments.VERDICT[it.verdict]!!.lowercase() else "day ${it.day} of ${it.of}"}" }
        // What Bean says first: the logging when most of it is there, else what went well, else where to start.
        val say = if (food != null && food.n >= 5) "Food logged ${food.n} days of 7. That is what makes the rest work." else if (good != null) "${good.t}. That one is yours."
            else if (food != null && food.n > 0) "Food logged ${food.n} ${if (food.n == 1) "day" else "days"} of 7. Next week, one more." else "A quiet week. One meal logged is a fresh start."
        val up = if (M.proteinRose()) "Protein steps up to ${Model.jsStr(M.targets().protein)} g now: you reached the last step." else null
        Ritual(end, moved.take(3), logged, keep, change, exp, say, up)
    }
}
