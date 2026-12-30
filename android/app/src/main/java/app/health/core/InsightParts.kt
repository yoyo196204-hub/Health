package app.health.core

import app.health.engine.*
import app.health.engine.Model.Companion.fmt
import app.health.engine.Model.Companion.jsStr
import app.health.engine.Model.Companion.plural
import app.health.engine.Model.Companion.r1
import app.health.engine.Model.Companion.signed
import kotlin.math.abs
import kotlin.math.ln
import kotlin.math.max

/** Insights' other parts: Eating, any Week, Tests, the Long run and Links (view-review.js, week.js, view-tests.js, markers.js). */
class InsightParts(private val c: Core) {
    private val F get() = c.F
    private val I get() = F.X.I
    private val W get() = InsightsView(F).W
    private val open = HashSet<String>()
    private fun Blocks.more(k: String, l: String, f: Blocks.() -> Unit) { val on = k in open; fold(l, on) { if (!open.add(k)) open.remove(k); c.buzz("tick") }; if (on) f() }
    private val deep = mapOf("energy" to "Eating", "week" to "Week", "tests" to "Tests")

    internal fun draw(s: String): Map<String, Any?> {
        val V = InsightsView(F); val holds = V.linksHold()
        val page = c.drawn("in-$s", "", "") { when (s) { "energy" -> { burn(); eating() }; "week" -> week(); "tests" -> tests(); "long" -> long(); else -> { drivers(); links() } } }
        return LinkedHashMap(V.insights(c.dev.view())!!).apply { remove("brief"); remove("body"); put("sub", s); put("page", page); put("deep", deep[s] ?: if (s == "links" && !holds) "Links" else "") }
    }

    // ---------- eating ----------
    /** The burn your body has shown, its interval over time, and what it means this week. */
    private fun Blocks.burn() {
        val T = c.M.targets(); val L = T.live; val E = L.model; head("Your energy", "burn", "How")
        if (E.unclean) { kpi(Facts.DASH, Words.NO_CLEAN); p("Some weigh-ins or logged days look wrong: see <a href=\"#set-checks\">Data checks</a>."); return }
        val e = E.e; if (e == null) { text("Weigh in on a few mornings and log some complete days: your burn is learned from both."); return }
        kpi(F.factText("burn"), "kcal a day", InsightsView(F).burnSure(E), F.sureText("burn"))
        val hist = E.hist.takeLast(90); val days = hist.map { it.k }; val eaten = LinkedHashMap<String, Pair<Double, String>>()
        for (k in days) if (c.sec("food")[k] != null && c.M.isComplete(k)) eaten[k] = c.M.totals(k).k to "dim"
        val ch = if (days.size >= 7) HeartView(F).chart(days, line = hist.associate { it.k to it.e }, bars = eaten, goal = T.kcal, c = "fuel", now = true,
            read = { k -> hist.firstOrNull { it.k == k }?.let { "${Facts.dateLabel(k)} · ${fmt(it.e)}${eaten[k]?.let { x -> " · ate ${fmt(x.first)}" } ?: ""}" } ?: "" }) else null
        if (ch != null) { chart(ch + ("ci" to hist.map { listOf(it.e - 1.96 * it.sdE, it.e + 1.96 * it.sdE) }), 140)
            legend("fuel", "line" to "your burn", "band" to "95% interval", "bar" to "days eaten", "goal" to "target") }
        val rho = E.rho!!
        stats(listOf(fmt(L.formula) to "textbook burn", "${signed((e - L.formula) / L.formula * 100, 0)}%" to "yours vs textbook", fmt(rho) to "kcal in 1 kg of change"))
        E.week?.let { w -> // a gap inside the burn's own error is not called a deficit (view-review.js weekBalance)
            val b = abs(w.bal); val err = 1.96 * E.sd!!; val d = if (w.n == 7) "Last 7 days" else "Last 7 days, ${w.n} complete"
            p(if (b < err) "$d: <b>${fmt(b)}</b> kcal a day ${if (w.bal < 0) "under" else "over"} your burn. That is inside its ±${fmt(err)}, so your weight decides."
                else "$d: a ${if (w.bal < 0) "deficit" else "surplus"} of <b>${fmt(b)}</b> kcal a day, about ${jsStr(r1(b * 7 / rho))} kg a week.") }
        more("ledger", "The ledger, 21 days") {
            val n = Days.range(21, c.today).count { c.sec("food")[it] != null && c.M.isComplete(it) }
            table(listOf("Eaten, ${plural(n, "complete day")}", L.intake?.let { "${fmt(it)} kcal" } ?: Facts.DASH, "", ""),
                listOf("Weight trend${E.rate?.let { ", ${signed(it, 2)} kg a week" } ?: ""}", E.rate?.let { "${signed(it / 7 * rho, 0)} kcal" } ?: Facts.DASH, "", ""),
                listOf("You burn", "${F.factText("burn")} kcal", "", ""), listOf("Burn by formula", "${fmt(L.formula)} kcal", "", ""),
                listOf("Target, ${Math.round(L.trust * 100)}% from your data", "${F.factText("kcal")} kcal", "strong", F.sureText("kcal")))
        }
    }
    private fun Blocks.eating() {
        val P = I.intakePatterns(); val T = c.M.targets(); if (P.full < 3) return
        head("How you eat", "logging", "Why logging matters")
        val sd = P.sd; val avg = P.avg
        stats(listOf("${P.logged}/${P.days}" to "days logged, 4 weeks", "${P.on}/${P.full}" to "complete days within 10%",
            (if (sd != null && avg != null) "${fmt(avg)} ±${fmt(sd)}" else Facts.DASH) to if (P.flat) Words.TOO_FEW else "kcal a day, spread"))
        small("By day of the week, 8 weeks"); val top = max(T.kcal * 1.2, P.byWd.filterNotNull().maxOrNull() ?: 0.0)
        weekBars("fuel", P.byWd.mapIndexed { i, v -> listOf("MTWTFSS"[i].toString(), v?.let { "${Experiments.fixed(it / 1000, 1)}k" } ?: "", v?.div(top) ?: 0.0, i >= 5) })
        P.weekend?.let { w -> if (w.flat) text("Weekends against weekdays: ${Words.TOO_FEW}.") else
            p(if (w.lo!! > 100) "Weekends run <b>${fmt(w.d!!)}</b> kcal higher than weekdays." else if (w.hi!! < -100) "Weekends run ${fmt(-w.d!!)} kcal lower than weekdays." else "Weekends and weekdays are alike.") }
    }

    // ---------- any week ----------
    private var end: String? = null
    private fun span(e: String) = "${Facts.dateLabel(Days.shift(e, -6))} – ${Facts.dateLabel(e)}"
    private fun Blocks.week() {
        val last = W.weekEnd(); val e = end ?: last; val R = W.rows(e); val Fo = W.focus(R); val w = R.W; val L = R.L
        fun step(n: Int) { val to = Days.shift(e, n); end = if (to > last) last else to; c.buzz("tick") }
        pager("${span(e)} ${e.take(4)}", { step(-7) }, if (e < last) ({ step(7) }) else null)
        head("The week in numbers", "week", "How")
        val tiles = ArrayList<J>(); val need = { r: Week.Row -> "${r.n} of ${r.need} days" }
        fun tile(why: String, l: String, v: String, u: String, chg: String, cls: String, muted: Boolean = false) { tiles.add(this@week.tile("#why-$why", l, v, u, chg, cls, muted)) }
        val now = w.now; val ch = w.change
        if (now == null) tile("trend", "Weight", Facts.DASH, "", "${w.n} weigh-ins; needs 3", "same", true)
        else tile("trend", "Weight", jsStr(r1(now)), "kg", ch?.let { "${signed(it, 1)} kg · ${signed(w.pct!!, 1)}%" } ?: "", if (ch == null) "" else if (abs(w.pct!!) <= 1 && ch <= 0.05) "good" else if (ch > 0.3) "bad" else "")
        for (r in R.rows) { val n = r.now; val l = Week.SHORT[r.label] ?: r.label
            if (n == null) { tile(r.why, l, Facts.DASH, "", need(r), "same", true); continue }
            val x = if (r.ln) kotlin.math.exp(n) else n; val g = W.change(r)
            tile(r.why, l, if (r.d != 0) jsStr(r1(x)) else fmt(x), r.unit, if (r.was == null) "" else if (g == null) "about the same" else "${signed(g.d, r.d)} ${if (r.unit == "kcal") "" else r.unit}".trim(), if (r.was != null && g == null) "same" else if (g?.good == null) "" else if (g.good) "good" else "bad") }
        val per = L.per; tile("lift", "Lifting", "${L.lifts}", if (per != null) "of ${jsStr(per)}" else "", "${L.liftsB} the week before", "same")
        tile("zones", "Active min", "${Math.round(L.who)}", "", "WHO: 150", if (L.who >= 150) "good" else "")
        tiles(tiles)
        val V = R.V; if (V.state != null) text("HRV week ${if (V.state == "normal") "inside" else if (V.state == "low") "below" else "above"} ${Ref.get.range} (${Math.round(V.lo!!)}–${Math.round(V.hi!!)} ms).", "small")
        buttons(Blocks.Btn("Share this week") { c.ph.call("share", "My week", W.text(e)) })
        head("Next week: ${Fo.t}", Fo.why, "Why"); text(Fo.b)
        saved(e)
    }
    /** The review you saved for the week, as you saw it then. */
    private fun Blocks.saved(e: String) {
        val v = c.sec("reviews")[e] as? J
        if (v == null) { buttons(Blocks.Btn("Review") { c.sheets.ritual(e) }); return }
        val l = v["l"] as? J ?: emptyMap(); fun pick(k: String) = (v[k] as? J)?.get("t") as? String ?: Facts.DASH
        head("Your review · ${Facts.dateLabel(java.time.Instant.ofEpochMilli((v["at"] as Double).toLong()).atZone(c.zone).toLocalDate().toString())}")
        table(listOf("Keep", pick("keep"), "", ""), listOf("Change", pick("change"), "", ""))
        val said = listOf("food" to "Food", "wt" to "Weigh-ins", "sl" to "Nights", "st" to "Steps", "hrv" to "Strap").mapNotNull { (id, n) -> (l[id] as? Double)?.let { "$n ${jsStr(it)}/7" } }
        text((said + listOfNotNull(v["exp"] as? String)).joinToString(" · "), "small")
    }

    // ---------- tests ----------
    private var ex = "pbreak"; private var exOut: String? = null; private var exDays = 14
    private fun Blocks.tests() {
        val X = F.X; val A = X.active()
        if (A == null) {
            val C = X.changes[ex]!!; val o = exOut ?: C.o; val B = X.baseline(o)
            head("Test one change", "experiment", "How"); small("Change"); seg(X.changes.map { it.key to it.value.t }, ex) { ex = it; exOut = null; c.buzz("tick") }
            text(C.how(C.x?.invoke()), "small"); small("Watch"); seg(X.outcomes.map { it.key to it.value.t }, o) { exOut = it; c.buzz("tick") }
            seg(Experiments.DAYS.map { it to "$it days" }, exDays) { exDays = it; c.buzz("tick") }
            text(if (B.ok) "Baseline: ${plural(B.n, "day")}${if (B.watch) " from the watch" else ""}." else "Needs ${B.need} days of ${X.outcomes[o]!!.s} before starting; ${B.n} so far.", if (B.ok) "" else "flag")
            buttons(Blocks.Btn("Start today", "solid", !B.ok) { c.sec("exps"); if (!X.start(ex, o, exDays)) c.buzz("warn") else { c.save(); c.buzz("ok"); c.toast("Day 1 of $exDays. Change only this.") } })
        } else {
            val R = X.read(A); head("${R.C.t} → ${R.O.s}", "experiment", "How")
            kpi("${R.day}/${R.of}", "days · kept on ${R.yes}${if (R.told < R.day) ", ${R.day - R.told} unknown" else ""}")
            dots(List(R.of) { i -> if (i >= R.kept.size) 2 else when (R.kept[i]) { true -> 1; false -> 0; else -> -1 } }, "Kept on ${R.yes} of ${R.day} days")
            p("<b>${F.factText("experiment")}</b>"); R.R?.let { forest(it.lo, it.hi, it.d, if (R.verdict == "none") "soft" else if (R.good == true) "good" else "bad") }
            text(F.sureText("experiment"), "small")
            if (R.lowKept) text("Kept on ${R.yes} of ${R.told} days: the result cannot speak to the change.", "flag")
            buttons(Blocks.Btn("End now") { val exps = c.sec("exps"); val was = Merge.copy(exps[A.start]); val r = X.end(A.start); if (r != false) { c.save(); c.undoable(if (r == "gone") "Test removed" else "Test ended") { c.sec("exps")[A.start] = was } } })
        }
        val P = X.past().take(20); if (P.isEmpty()) return
        head("Tests you ran")
        for (E in P) { val R = X.read(E)
            gone("${R.C.t} → ${R.O.s}", "${Facts.dateLabel(E.start)} · ${plural(R.day, "day")} · ${Experiments.VERDICT[R.verdict]}${if (R.R != null) " · ${X.effect(R, false)}" else ""}") {
                val was = c.sec("exps").remove(E.start); c.save(); c.undoable("Test removed") { c.sec("exps")[E.start] = was } } }
    }

    // ---------- the long run ----------
    private fun Blocks.long() {
        val K = Markers(I); val M = K.markers(); val L = K.bestLever(M); val read = M.count { it.st != null }
        head("The long game", "markers", "What this is")
        if (read > 0) p("<b>${M.count { it.st == 2 }} of $read</b> where large cohorts found the most benefit.", "small")
        if (L != null) p("Worth the most now: <b>${L.t}</b>")
        for (m in M) link("#why-${m.ev}", m.t, "", if (m.v != null) jsStr(m.v) else Facts.DASH, if (m.v != null) m.u ?: "" else "", when (m.st) { 0 -> "bad"; 1 -> "mid"; 2 -> "good"; else -> "soft" })
    }

    // ---------- links ----------
    private fun Blocks.links() {
        val L = I.allLinks(); val clear = L.filter { it.status == "clear" }; val rest = L.filter { it.status == "hint" || it.status == "none" }; val wait = L.filter { it.status == "need" }
        fun row(l: Insights.LinkRead) { val u = if (l.L.pct) "%" else " ${l.L.unit}"; val d = if (l.L.pct) 0 else l.L.dp ?: 1; fun f(v: Double) = signed(v, d)
            val lab = if (l.status == "clear") (if (l.agrees == true) "Clear" else "Clear · unexpected") else if (l.status == "hint") "Hint" else "No link yet"
            finding("${l.L.x} → ${l.L.y}", lab, if (l.status == "clear") (if (l.agrees == true) "good" else "mid") else "soft",
                if (l.status == "none") "No clear effect across ${l.n} days" else "<b>${f(l.eff!!)}$u</b> (${f(l.elo!!)} to ${f(l.ehi!!)}$u) per ${l.L.xu}, ${l.n} days", l.elo!!, l.ehi!!, l.eff!!, if (l.status == "clear") l.L.test else "") }
        head("What moves what", "links", "Read with care")
        if (clear.isEmpty()) text(if (L.isNotEmpty()) "No link is clear yet. Keep logging." else "Links need 14 days with both halves of a pair.") else clear.forEach(::row)
        val wn = c.M.wearNote(Days.range(120, c.today), true); if (wn.isNotEmpty()) text("$wn.", "small")
        if (rest.size + wait.size > 0) more("links", "Not clear yet · ${rest.size + wait.size}") { rest.forEach(::row); wait.forEach { text("${it.L.x} → ${it.L.y}: ${it.need} more days", "small") } }
    }
    private fun Blocks.drivers() {
        val D = I.hrvDrivers(); val hold = D.factors.filter { it.holds == true }; val other = D.factors.filter { it.status == "tested" && it.holds != true }; val wait = D.factors.filter { it.status == "need" }; val need = Insights.DRV_MIN
        fun row(f: Insights.Driver) { val on = f.holds == true
            finding(f.F.x, if (on) "Holds" else "Not clear", if (on) "good" else "soft", "Morning HRV <b>${signed(f.eff!!, 0)}%</b> (${signed(f.lo!!, 0)} to ${signed(f.hi!!, 0)}%) ${f.F.yes}, against ${f.F.no}: ${f.n1} and ${f.n0} mornings",
                f.lo, f.hi, f.eff, if (on) "Test it: ${f.F.test}" else "") }
        head("What moves your HRV", "hrvdrivers", "How")
        if (D.mornings < 2 * need) { text("${plural(D.mornings, "morning check")} in the last six months. Each factor needs $need mornings after it and $need without; take the check most mornings."); return }
        if (hold.isNotEmpty()) { hold.forEach(::row); text("From ${plural(D.mornings, "morning check")}. Association, not proof.", "small") } else text("Nothing holds yet, from ${plural(D.mornings, "morning check")}.")
        if (other.size + wait.size > 0) more("hrvd", "Not clear yet · ${other.size + wait.size}") { other.forEach(::row)
            wait.forEach { f -> text("${f.F.x}: ${listOfNotNull(if (f.n1 < need) "${need - f.n1} more days after it" else null, if (f.n0 < need) "${need - f.n0} more days without it" else null).joinToString(", ")} (${f.n1} and ${f.n0} so far)", "small") } }
        if (c.sec("tags").size < 2 * need) text("Answer the morning day tags on Today to test alcohol, caffeine, illness and stress.", "small")
    }
}
