package app.health.engine

import kotlin.math.abs
import kotlin.math.floor

// Insights and You as the shell draws them: a port of native.js shellInsights() and shellYou(), and the values they are
// read from (view-review.js briefWeekData, briefCardData, linksLineData, bodyParts; view-tests.js expLineData; view-me.js
// meData; train.js strength). Same shape and same words as the page's, so the native screens can be fed from here.
// What only the phone knows comes in as [Dev]: the data checks' count (the checks themselves are still the page's,
// view-checks.js runChecks), the backup folder, whether Health Connect is allowed, the app's version and build, whether
// an update is due, and whether openGym's plan has changed since it was sent (its signature is opengym.js ogPlanSig).

@Suppress("UNCHECKED_CAST")
class InsightsView(val F: Facts) {
    private val I get() = F.I
    private val M get() = I.M
    private val R get() = Ref.get
    val W = Week(F)
    private val H = HeartView(F)
    private fun sec(n: String) = M.sec(n)
    private val today get() = M.today

    /** The data checks' count, as the page's checkSummary gives it. */
    data class Checks(val bad: Int = 0, val look: Int = 0, val ok: Int = 0, val na: Int = 0)

    /** The phone's side: [sub] the part of Insights on show, "brief" or "body"; [native] inside the app (else a browser). */
    data class Dev(
        val native: Boolean = false, val sub: String = "brief", val ck: Checks = Checks(), val backupFolder: Boolean = false,
        val synced: Boolean = false, val version: String = "", val build: String = "dev", val updateDue: Boolean = false, val ogStale: Boolean = false,
    )

    companion object {
        private const val DASH = Facts.DASH
        private fun p(s: String?) = Front.plainText(s)
        private fun js(x: Any?) = Model.jsStr(x)
        private fun r1(x: Double) = Model.jsStr(Model.r1(x))
        private fun sign(v: Double, d: Int = 0) = Model.signed(v, d)
        private fun fmt(x: Double) = Model.fmt(x)
        private fun plural(n: Int, one: String) = Model.plural(n, one)
        private fun label(k: String) = Facts.dateLabel(k)
        private fun month(k: String) = Facts.MONTHS[k.substring(5, 7).toInt() - 1]
        /** lib.js kg: to two places, as JavaScript prints it. */
        private fun kg(x: Double) = js(Math.round(x * 100) / 100.0)
        /** A projected date's range as months (view-review.js monthSpan). */
        fun monthSpan(a: String, b: String?): String {
            val y = { k: String -> k.take(4) }
            if (b == null) return "${month(a)} ${y(a)} or later"
            if (a.take(7) == b.take(7)) return ""
            return if (y(a) == y(b)) "${month(a)} – ${month(b)} ${y(b)}" else "${month(a)} ${y(a)} – ${month(b)} ${y(b)}"
        }
        /** A "sure" bar as values: the filled share, to the whole per cent it is drawn at, and its words (ui.js sureData). */
        fun sureData(frac: Double?, l: String): Map<String, Any?>? {
            if (frac == null || !frac.isFinite()) return null
            return linkedMapOf("f" to Experiments.fixed(Stats.clamp(frac, 0.08, 1.0) * 100, 0).toDouble() / 100, "l" to l)
        }
    }

    private fun why(key: String, t: String) = if (R.evidLv.containsKey(key)) linkedMapOf("t" to t, "href" to "#why-$key") else null
    private fun ago(ms: Double): String {
        val m = Math.round((M.nowMs - ms) / 6e4)
        return if (m < 1) "just now" else if (m < 60) "$m min ago" else if (m < 1440) "${Math.round(m / 60.0)} h ago" else "${Math.round(m / 1440.0)} d ago"
    }

    // ---------- the brief ----------
    /** The burn's bar (ui.js burnSureData). */
    fun burnSure(E: Energy.Result): Map<String, Any?>? {
        if (E.unclean) return linkedMapOf("f" to 0, "l" to R.noClean)
        if (E.e == null || E.conf == "calibrating") return sureData(0.9, "Estimated by formula while your own burn is learned: about ±15%")
        val h = 1.96 * E.sd!!
        return sureData(h / E.e / 0.25, "±${fmt(h)} kcal a day (95% interval)")
    }

    /** The week at the top of the brief (view-review.js briefWeekData), as the shell reads it. */
    private fun briefWeek(): Pair<String, List<Map<String, Any?>>> {
        val end = W.weekEnd(); val Rw = W.rows(end); val E = M.targets().live.model; val Wr = Rw.W
        fun same(t: String) = linkedMapOf<String, Any?>("t" to t, "cls" to "same")
        fun tile(href: String, l: String, v: String, u: String, chg: Map<String, Any?>?, muted: Boolean = false, sure: Map<String, Any?>? = null, fs: String = "") =
            linkedMapOf("href" to href, "l" to l, "v" to (p(v).ifEmpty { DASH }), "u" to u, "muted" to muted, "chg" to chg, "sure" to sure, "fs" to p(fs))
        fun row(href: String, r: Week.Row, l: String): Map<String, Any?> {
            if (r.now == null) return tile(href, l, DASH, "", same("${r.n} of ${r.need} days"), true)
            val x = if (r.ln) Math.exp(r.now) else r.now
            val chg = if (r.was == null) same("first week") else W.change(r)?.let { c ->
                linkedMapOf<String, Any?>("t" to p("${sign(c.d, r.d)} ${if (r.unit == "kcal") "" else r.unit}"), "cls" to when (c.good) { null -> ""; true -> "good"; false -> "bad" })
            } ?: same("about the same")
            return tile(href, l, if (r.d != 0) r1(x) else fmt(x), r.unit, chg)
        }
        val wt = if (Wr.now == null) tile("#review-body", "Weight", DASH, "", same("${Wr.n} of 3 weigh-ins"), true)
            else tile("#review-body", "Weight", r1(Wr.now), "kg", Wr.change?.let { c -> linkedMapOf<String, Any?>("t" to "${sign(c, 1)} kg", "cls" to if (c <= 0.05) "good" else if (c > 0.3) "bad" else "") } ?: same("first week"))
        val Fb = F.factOf("burn"); val learning = Fb.confidence == "formula" || Fb.value == null
        val burn = tile("#review-energy", "You burn", F.factText("burn"), "", if (learning) same(if (E.unclean) "unclear" else "learning") else null, learning, burnSure(E), F.sureText("burn"))
        return "${label(Days.shift(end, -6))} – ${label(end)} · vs week before" to
            listOf(wt, burn, row("#review-energy", Rw.row("kcal"), "Calories"), row("#review-energy", Rw.row("protein"), "Protein"), row("#review-week", Rw.row("steps"), "Steps"), row("#review-week", Rw.row("sleep"), "Sleep"))
    }

    /** What changed on a line since the same four weeks a week ago (view-review.js briefChangeData). */
    private fun change(x: Week.Line, P: Week.Brief, good: String): Map<String, Any?> {
        val pl = P.all[x.t]; val xn = x.n; val pn = pl?.n
        if (xn == null || pn == null) return linkedMapOf("t" to "new", "cls" to "new", "was" to "")
        val d = xn.v - pn.v; val lvl = abs(d) <= abs(pn.v) * 0.03; val up = d > 0
        val cls = if (lvl) "same" else if (up == (good == "up")) "good" else "bad"
        val t = if (lvl) "→ same" else "${if (up) "↑" else "↓"} from ${if (pn.d != null && pn.d != 0.0 && pn.d == xn.d) pn.a else pn.s}"
        return linkedMapOf("t" to p(t), "cls" to cls, "was" to p("Last week: ${pl.v.replace(Regex("<[^>]*>"), "")}"))
    }

    /** native.js shellBrief(): the week, the three lists, and the lines under them. */
    fun brief(): Map<String, Any?> {
        val (range, tiles) = briefWeek()
        val B = W.brief(); val P = W.brief(Days.shift(today, -7))
        val none = if (B.nMore + B.nCut + B.nKeep > 0) null else "Not enough logged yet." // nothing graded: nothing to say of any band
        fun list(cls: String, h: String, a: List<Week.Line>, all: Int, empty: String) = linkedMapOf(
            "cls" to cls, "h" to h, "of" to (if (all > a.size) "${a.size} of $all" else ""), "empty" to (if (a.isNotEmpty()) "" else empty),
            "items" to a.map { x -> linkedMapOf("href" to "#why-${x.ev}", "t" to p(x.t), "v" to p(x.v), "lv" to (R.evidLv[x.ev] ?: 0), "chg" to change(x, P, if (cls == "more") "up" else "down")) })
        val keep = B.keep.map { x ->
            val pl = P.all[x.t]; val d = if (x.n != null && pl?.n != null) x.n!!.v - pl.n!!.v else null
            val lvl = d == null || abs(d) <= abs(pl!!.n!!.v) * 0.03
            linkedMapOf("href" to "#why-${x.ev}", "t" to p(x.t), "s" to p("${x.v}${if (pl != null) "; last week ${pl.v}" else ""}"), "arr" to if (lvl) "" else if (d!! > 0) "↑" else "↓")
        }
        return linkedMapOf(
            "range" to range, "tiles" to tiles,
            "lists" to listOf(list("more", "Do more", B.more, B.nMore, none ?: "Nothing below its evidence band."), list("cut", "Cut down", B.cut, B.nCut, none ?: "Nothing over its band.")),
            "keep" to linkedMapOf("items" to keep, "more" to (if (B.nKeep > B.keep.size) "+${B.nKeep - B.keep.size}" else ""), "empty" to (if (B.keep.isNotEmpty()) "" else none ?: "Nothing in its best band yet.")),
            "gaps" to F.missingData(),
            "lines" to listOfNotNull(expLine(), if (linksHold()) null else linksLine()),
            "grades" to why("markers", "Grades"),
        )
    }

    /** Whether anything in the links holds: a factor that moves your HRV, or a link clear of zero (view-review.js linksHold). */
    fun linksHold(): Boolean = M.cached("LHOLD") { I.hrvDrivers().factors.any { it.holds == true } || I.allLinks().any { it.status == "clear" } }
    private fun linksLine(): Map<String, Any?> {
        val D = I.hrvDrivers(); val need = 2 * Insights.DRV_MIN
        return linkedMapOf("t" to "No link holds yet", "s" to if (D.mornings < need) "${plural(D.mornings, "morning check")}, need ~$need" else "${plural(D.tested, "factor")} tested", "href" to "#review-links")
    }
    private fun expLine(): Map<String, Any?> {
        val X = F.X; val A = X.active(); val Rd = A?.let { X.read(it) }
        return linkedMapOf("t" to p(if (Rd != null) "${Rd.C.t}: day ${Rd.day} of ${Rd.of}" else "Test one change"),
            "s" to p(if (Rd != null) Experiments.VERDICT[Rd.verdict] else "Against your baseline"), "href" to "#review-tests")
    }

    // ---------- the body ----------
    data class Strength(val pct: Double, val n: Int)
    /** Strength across lifts over the last 12 weeks: the first two sessions against the last two, per lift (train.js strength). */
    fun strength(): Strength? {
        val by = LinkedHashMap<String, ArrayList<Pair<String, Double>>>()
        val lifts = sec("lifts")
        for (k in lifts.keys.sorted()) for ((id, sets) in ((lifts[k] as? J)?.get("ex") as? J).orEmpty()) {
            var b = 0.0
            for (s in (sets as? List<*>).orEmpty()) { val x = s as? List<*> ?: continue; val w = (x.getOrNull(0) as? Double) ?: continue; val r = (x.getOrNull(1) as? Double) ?: continue
                if (w > 0 && r > 0 && r <= 15) b = maxOf(b, w * (1 + r / 30)) }
            if (b != 0.0) by.getOrPut(id) { ArrayList() }.add(k to b)
        }
        val from = Days.shift(today, -84)
        val ratios = by.values.map { a -> a.filter { it.first >= from } }.filter { it.size >= 3 }
            .map { a -> Stats.mean(a.takeLast(2).map { it.second })!! / Stats.mean(a.take(2).map { it.second })!! }
        return if (ratios.isNotEmpty()) Strength((Stats.mean(ratios)!! - 1) * 100, ratios.size) else null
    }

    /** native.js shellBody(): the trend chart, the figures, the read, where the trend leads, every weigh-in and waist. */
    fun body(): Map<String, Any?> {
        val T = M.targets(); val E = T.live.model; val pf = sec("profile"); val St = strength(); val P = M.projection()
        val weights = sec("weights"); val waists = sec("waist")
        val G = M.weight.gaps.lastOrNull(); val w0 = if (G != null) weights[G.to] as Double else pf["w0"] as Double
        val weighed = E.w != null || M.weight.series.isNotEmpty(); val dW = if (weighed) (E.w ?: T.live.wt) - w0 else 0.0
        val wks = waists.keys.sorted().filter { G == null || it >= G.to }; val waist = P.waistNow; val cut = P.cut
        val dWaist = if (wks.size >= 2) (waists[wks.last()] as Double) - (waists[wks.first()] as Double) else null
        val since = (listOf(if (weighed) "${sign(dW, 1)} kg" else "no weigh-ins yet") + listOfNotNull(dWaist?.let { "${sign(it, 1)} cm waist" })).joinToString(", ")
        val read = if (dW > -0.5) "Too early to read"
            else if (!M.ogOn() && dWaist != null) (if (dWaist < 0) "Weight and waist are both down, as fat loss should look" else "Weight is down but your waist is not; give it two more weeks")
            else if (!M.ogOn()) "Needs two waist measurements to read" else if (St == null || wks.isEmpty()) "Needs ${listOfNotNull("a waist measurement".takeIf { wks.isEmpty() }, "two sessions per lift".takeIf { St == null }).joinToString(" and ")} to read"
            else if (St.pct >= -2 && dWaist != null && dWaist < 0) "Consistent with fat loss, muscle held" else if (St.pct < -5) "Weight is falling with strength: muscle at risk" else "Mixed signals; give it two more weeks"
        val hist = E.hist.takeLast(120); val days = hist.map { it.k }
        val dots = LinkedHashMap<String, Pair<Double, Boolean>>(); for (k in days) (weights[k] as? Double)?.let { dots[k] = it to false }
        val line = LinkedHashMap<String, Double>(); for (h in hist) if (weights.keys.any { it <= h.k && Days.gap(it, h.k) <= 7 }) line[h.k] = h.w
        val look = { k: String -> if (dots[k] != null || line[k] != null) "${label(k)}${dots[k]?.let { " · ${kg(it.first)} kg" } ?: ""}${line[k]?.let { " · trend ${r1(it)}" } ?: ""}" else "" }
        val bf = M.energy.bodyFat(today); val h = pf["h"] as Double
        val manual = ((sec("manual")["weights"]) as? J).orEmpty()
        return linkedMapOf(
            "chart" to if (days.size >= 7) H.chart(days, dots = dots, line = line, now = true, read = look, dp = 1, c = "body") else null,
            "empty" to "Weigh in on two mornings and the trend line starts here.",
            "gap" to if (G != null) "No weigh-ins ${label(G.from)} to ${label(G.to)}. The trend starts again from ${label(G.to)}." else "",
            "stats" to listOf(
                linkedMapOf("v" to p(F.factText("weight")), "u" to "kg", "l" to if (E.rate != null) "trend, ${sign(E.rate, 2)} kg a week" else "trend", "s" to p(F.sureText("weight"))),
                linkedMapOf("v" to r1(bf.pct), "u" to "%", "l" to if (bf.src == "rfm") "body fat, from waist" else "body fat, from BMI", "s" to ""),
                linkedMapOf("v" to (St?.let { sign(it.pct, 0) } ?: DASH), "u" to if (St != null) "%" else "", "l" to if (St != null) "strength, ${plural(St.n, "lift")}" else "strength", "s" to ""),
            ),
            "read" to "$read. ${if (G != null) "Since ${label(G.to)}" else "Since the start"}: $since.", "flag" to read.contains("risk"),
            "waist" to why("waist", if (waist != null) "Waist ÷ height ${Experiments.fixed(waist / h, 2)}${if (waist > cut) ", ${r1(waist - cut)} cm above ${js(cut)}" else ""}" else "Waist not measured yet"),
            "ahead" to P.items.map { i -> linkedMapOf("l" to i.label, "togo" to "${r1(i.togo)} kg to go", "date" to (i.date?.let { "≈ ${month(it)} ${it.take(4)}" } ?: DASH),
                "span" to if (i.date != null && i.early != null && (i.late != null || i.open)) monthSpan(i.early, i.late) else "") },
            "rate" to if (P.items.isNotEmpty()) (if (P.rate != null && P.rate < -0.05) "At ${r1(-P.rate)} kg a week." else "Dates appear once the trend is falling.") else "",
            "project" to if (P.items.isNotEmpty()) why("project", "How projected") else null, "how" to why("comp", "How to read it"),
            "weights" to weights.keys.sortedDescending().take(120).map { k -> linkedMapOf("k" to k, "d" to HeartView.wdy(k), "t" to "${kg(weights[k] as Double)} kg${if (manual[k] != null && manual[k] != false) "" else " · from the watch or scale"}") },
            "waists" to waists.keys.sortedDescending().map { k -> linkedMapOf("k" to k, "d" to HeartView.wdy(k), "t" to "${kg(waists[k] as Double)} cm") },
        )
    }

    /** native.js shellInsights(): the Brief and the Body as plain values; null where the page draws Insights itself. */
    fun insights(d: Dev = Dev()): Map<String, Any?>? {
        if (d.sub != "brief" && d.sub != "body") return null
        val parts = listOf(listOf("brief", "Brief"), listOf("body", "Body"), listOf("long", "Long run")) + if (linksHold()) listOf(listOf("links", "Links")) else emptyList()
        return linkedMapOf(
            "sub" to d.sub, "parts" to parts, "due" to null, "page" to null, "deep" to "",
            "checks" to linkedMapOf("bad" to (d.ck.bad > 0), "t" to "Data checks", "s" to Words.checksLine(d.ck.ok, d.ck.bad, d.ck.look, d.ck.na, true)),
            "brief" to brief(), "body" to body(),
        )
    }

    // ---------- you ----------
    /** native.js shellYou(): your numbers and every setting's tile (view-me.js meData). */
    fun you(d: Dev = Dev()): Map<String, Any?> {
        val pf = sec("profile"); val set = sec("settings"); val meta = M.S["meta"] as J; val T = M.targets(); val L = T.live; val Hr = M.hrProfile(); val B = M.burnUsed(T)
        fun num(ev: String, l: String, v: String, u: String = "", hi: Boolean = false, f: String = "") =
            linkedMapOf("href" to "#why-$ev", "l" to l, "v" to v, "u" to u, "hi" to hi, "s" to if (f.isNotEmpty()) p(F.sureText(f)) else "")
        fun tile(href: String, l: String, s: String, icon: String, warn: Boolean = false) = linkedMapOf("href" to href, "l" to l, "s" to p(s), "warn" to warn, "icon" to icon)
        val short = { k: String -> label(k) }
        val backup = meta["backup"] as? String; val exported = meta["exported"] as? String
        val bk = if (!d.native) (if (exported != null) "Exported ${short(exported)}" else "Never exported") else if (d.backupFolder) (if (backup != null) "Daily · ${short(backup)}" else "Daily") else "No folder yet"
        val stale = d.native && d.backupFolder && backup != null && Days.gap(backup, today) >= 3
        val pace = set["pace"] as String; val rate = R.paceRate[pace] ?: 0.0
        val ogOn = M.ogOn(); val sync = (meta["sync"] as? Number)?.toDouble()
        val remind = listOf("remAm", "remWk", "remPm").any { set[it] != "off" }
        val tr = if (d.ogStale && ogOn) "Send to openGym" else if (ogOn) "${R.progShort[set["prog"]]} · ${if (pf["equip"] == "home") "home" else "gym"}" else "openGym off"
        return linkedMapOf(
            "eyebrow" to "${floor(M.ageYears()).toInt()} years · ${js(pf["h"])} cm · ${r1(L.wt)} kg",
            "stale" to if (stale) linkedMapOf("t" to "No backup since ${label(backup!!)}.", "b" to "Choose the folder again", "href" to "#set-data") else null,
            "nums" to listOf(
                num("kcal", "Calories", F.factText("kcal"), "kcal", true, "kcal"), num("protein", "Protein", F.factText("protein"), "g", true),
                num("spread", "Per meal", js(T.perMeal), "g"), num("fibre", "Fibre", js(T.fibre), "g"),
                num("steps", "Steps", F.factText("stepTarget"), f = "stepTarget"), num("burn", B.label, F.factText("burnUsed"), "kcal", f = "burnUsed"),
                num("zones", if (Hr.restDefault || Hr.maxSrc == "formula") "HR zones, est." else "HR zones", Hr.zones.take(3).joinToString("/") { js(it) }),
                num("lock", if (T.locked) "Held until" else "Next update", short(T.next)),
            ),
            "note" to if (B.note.isNotEmpty()) p("${B.note}.") else "",
            "groups" to listOf(
                linkedMapOf("h" to "Plan", "tiles" to listOf(
                    tile("#set-goal", "Goal", "${R.paceNames[pace]}${if (rate != 0.0) " · ${js(rate)}%/wk" else ""}", "goal"),
                    tile("#set-train", "Training", tr, "lift", d.ogStale && ogOn),
                    tile("#set-profile", "Profile", "From ${js(pf["w0"])} kg", "person"))),
                linkedMapOf("h" to "Watch and data", "tiles" to listOf(
                    tile("#set-sources", "Sources", if (d.native) (if (d.synced) "Synced ${if (sync != null && sync != 0.0) ago(sync) else "not yet"}" else "Not connected") else "Files, H9", "link", d.native && !d.synced),
                    tile("#watch", "Watch history", "By week, month", "watch"),
                    tile("#set-checks", "Data checks", Words.checksLine(d.ck.ok, d.ck.bad, d.ck.look, d.ck.na, true), "checks", d.ck.bad > 0),
                    tile("#set-records", "All data", "See or change", "list"),
                    tile("#set-data", "Backup", bk, "box", stale || (!d.native && exported == null)))),
                linkedMapOf("h" to "App", "tiles" to listOf(
                    tile("#set-feel", "Look and feel", "${mapOf("system" to "As the phone", "light" to "Light", "dark" to "Dark")[set["theme"]]} theme", "gear"),
                    tile("#set-remind", "Reminders", if (!d.native) "In the Android app" else if (remind) "On" else "Off", "bell"),
                    tile("#set-update", "Updates", if (d.updateDue) "New version to get" else "Build ${d.build}", "update", d.updateDue),
                    tile("#set-evid", "Evidence", "${R.evidLv.size} topics", "book"))),
            ),
            "build" to if (d.native) "Health ${d.version}, build ${d.build}. The internet is used only to check GitHub for updates: nothing you log leaves this phone." else "Build ${d.build}. Everything stays on this device.",
        )
    }
}
