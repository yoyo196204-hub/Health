@file:Suppress("UNCHECKED_CAST")

package app.health.engine

import java.time.LocalDate
import kotlin.math.abs
import kotlin.math.floor

/**
 * One source of truth for every figure shown on more than one screen (facts.js): each worked out once, in the same
 * shape, with the one way it prints (factText) and how sure it is in words (sureText). Then the headline findings
 * (insights.js headline), which name the burn the way the burn fact prints it. Every rule is the web engine's;
 * ParityTest compares the two.
 *
 * Not here yet: the data checks' count (facts.js `checks`), since the checks themselves (view-checks.js runChecks) are
 * not in the native engine; and the HTML wrappers (fact, sureOf), which belong to the screens.
 */
class Facts(val X: Experiments, val K: Markers = Markers(X.I)) {
    companion object {
        const val DASH = "–"
        const val WATCH_OFF = 3
        /** The keys, in facts.js order (less `checks`). */
        val KEYS = listOf("burn", "burnUsed", "kcal", "protein", "recovery", "verdict", "hrvRange", "sleep", "weight", "proteinGap", "stepTarget",
            "morningCheck", "kcalNote", "experiment")
        val SURE_WORD = mapOf("none" to "no data yet", "formula" to "a textbook estimate", "low" to "a rough guide", "some" to "fairly sure", "good" to "sure")
        /** The keys sureText answers for, in facts.js order (SURE_BASIS, then SURE_OWN). */
        val SURE_KEYS = listOf("burn", "burnUsed", "kcal", "stepTarget", "recovery", "verdict", "hrvRange", "experiment", "weight")
        internal val MONTHS = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec")
        /** lib.js dateLabel with its default style ("5 Sept"), as the en-IN format gives it. */
        fun dateLabel(k: String): String { val d = LocalDate.parse(k); return "${d.dayOfMonth} ${MONTHS[d.monthValue - 1]}" }
        fun upper1(s: String) = if (s.isEmpty()) s else s.substring(0, 1).uppercase() + s.substring(1)
    }

    val I get() = X.I
    private val M get() = I.M
    private val R get() = Ref.get
    private fun sec(n: String) = M.sec(n)
    private val today get() = M.today
    private fun truthy(v: Double?) = v != null && v != 0.0
    private fun jsStr(v: Any?) = Model.jsStr(v)
    private val fmt = Model::fmt

    /**
     * One figure: [value] (a number, or a word for the verdict and an experiment), its range, how many [n] it rests on, where
     * it comes from, how sure ([confidence]: none, formula, low, some, good), its [word]s, the fact's own fields [x] (plain
     * values), and [read], what it was read from when a screen needs more of it (the protein plan, the experiment).
     */
    data class Fact(val value: Any?, val lo: Double?, val hi: Double?, val n: Int, val sources: List<String>, val confidence: String, val word: String,
                    val x: Map<String, Any?> = emptyMap(), val read: Any? = null)

    // ---------- the strap's place in recovery ----------
    data class Strap(val owned: Boolean, val last: String?, val stale: Boolean)
    /** Whether you have a strap and when its last morning check was; owned with no check in STRAP_DAYS is stale. */
    fun strapState(): Strap {
        val last = sec("hrv").keys.maxOrNull(); val owned = (M.S["meta"] as J)["h9"] != null || last != null
        return Strap(owned, last, owned && (last == null || Days.gap(last, today) >= R.strapDays))
    }
    /** The latest run of 3 or more nights the watch did not record that can still colour this week (facts.js watchOff). */
    data class Off(val from: String, val to: String, val n: Int, val whole: Boolean)
    fun watchOff(): Off? {
        val off = Days.range(14, Days.shift(today, -1)).filter { M.sleepOn(it) == null }
        val to = off.lastOrNull() ?: return null; var from = to; var n = 1
        if (Days.gap(to, today) >= 7) return null
        while (Days.shift(from, -1) in off) { from = Days.shift(from, -1); n++ }
        return if (n >= WATCH_OFF && sec("sleep").keys.any { it < from }) Off(from, to, n, n == 14) else null
    }
    /** What the app has too little of to read well: the stream, what that costs, and where to put it right (facts.js missingData). */
    fun missingData(): List<Map<String, Any?>> {
        val out = ArrayList<Map<String, Any?>>(); val back = Days.shift(today, -1)
        fun add(t: String, s: String, href: String) { out.add(linkedMapOf("t" to t, "s" to s, "href" to href)) }
        val full = Days.range(7, back).count { sec("food")[it] != null && M.isComplete(it) }
        val ws = sec("weights").keys.filter { it <= today }.sorted(); val wt = sec("waist").keys.filter { it <= today }.sorted()
        val near = ws.count { Days.gap(it, today) < 14 }; val nights = Days.range(14, back).count { M.sleepOn(it) != null }
        if (full < 5) add("Food: $full of the last 7 days complete", "The other days are left out, not counted as zero.", "#food")
        if (near < Energy.RATE_MIN) add(if (ws.isNotEmpty()) "Weight: last on ${dateLabel(ws.last())}" else "Weight: none yet", "${Energy.RATE_MIN} weigh-ins a fortnight show which way it is going.", "#review-body")
        if (wt.isEmpty() || Days.gap(wt.last(), today) >= 14) add(if (wt.isNotEmpty()) "Waist: last on ${dateLabel(wt.last())}" else "Waist: none yet", "Body fat is estimated from it.", "#review-body")
        if (nights < 10 && sec("sleep").isNotEmpty()) add("Sleep: $nights of the last 14 nights", "Wear the watch to bed: recovery is read from it.", "#recovery-sleep")
        return out
    }
    fun recoveryNote(RS: Insights.Recovery, st: Strap = strapState()): String {
        watchOff()?.let { o -> return if (o.whole) "The watch recorded no nights in the last two weeks."
            else "No nights from the watch ${if (o.from.take(7) == o.to.take(7)) o.from.drop(8).toInt() else dateLabel(o.from)}–${dateLabel(o.to)}, so this week rests on ${Model.plural(Days.range(7, today).count { M.sleepOn(it) != null }, "night")}." }
        val watchOnly = RS.parts.any { it.id == "whrv" } && RS.parts.none { it.id == "hrv" }
        val since = if (st.last != null) dateLabel(st.last) else "you paired it"
        if (st.stale && watchOnly) return "From the watch's overnight HRV only: no strap morning check since $since."
        if (st.stale) return "No strap morning check since $since."
        return ""
    }

    /** energy.js burnWords: the burn's spread and what it rests on, or why there is none. */
    fun burnWords(E: Energy.Result?): String {
        if (E?.unclean == true) return "${R.noClean}: some weigh-ins or logged days look wrong (see Data checks)."
        if (E?.e == null) return "Weigh in and log full days: the burn is learned from both."
        if (E.conf == "calibrating") return "Learning: ${Model.plural(E.nW, "weigh-in")} and ${Model.plural(E.nI, "complete day")} so far. Until about 2 weeks of both, it leans on the formula."
        return "Within ±${fmt(1.96 * E.sd!!)} kcal (95%), from ${Model.plural(E.nW, "weigh-in")} and ${Model.plural(E.nI, "complete day")} of food."
    }

    // ---------- the facts ----------
    fun factOf(key: String): Fact = M.cached("F$key") { make(key) }
    private fun make(key: String): Fact = when (key) {
        // What you burn a day: your own once past calibrating, else the formula, said so; none from inputs that look wrong.
        "burn" -> {
            val E = M.energy.result; val own = E.e != null && E.conf != "calibrating" && !E.unclean
            val value = if (E.unclean) null else if (own) E.e else M.targets().live.formula
            // With no value the web engine's range is null × 0.85, which is 0.
            Fact(value, if (own) E.lo else (value ?: 0.0) * 0.85, if (own) E.hi else (value ?: 0.0) * 1.15, E.nI,
                if (own) listOf("food log", "weigh-ins") else listOf("formula"),
                if (E.unclean) "none" else if (own) (if (E.conf == "tight") "good" else if (E.conf == "good") "some" else "low") else "formula", burnWords(E))
        }
        // The burn the calorie target is built on, labelled for what it is.
        "burnUsed" -> {
            val T = M.targets(); val B = M.burnUsed(T); val trust = T.live.trust
            Fact(B.v, null, null, T.live.model.nI, if (trust != 0.0) listOf("food log", "weigh-ins", "formula") else listOf("formula"),
                if (trust >= 1) "good" else if (trust != 0.0) "some" else "formula", B.label)
        }
        "kcal" -> { val T = M.targets(); Fact(T.kcal, null, null, if (T.live.trust > 0) T.live.model.nI else T.live.complete, listOf("burn", "pace"), if (T.live.trust <= 0) "formula" else if (T.locked && T.live.model.conf == "tight") "good" else "some", "kcal a day") }
        // The day's protein target: the whole of it, or the step towards it you are on.
        "protein" -> { val T = M.targets(); val P = T.step
            Fact(T.protein, null, null, 1, if (P != null) listOf("weight", "height", "food log") else listOf("weight", "height"), "good",
                if (M.proteinRose()) "Up from ${jsStr(Model.protAt(M.proteinFrom(), T.full))} g: you reached it." else if (P != null) "Step ${P.i + 1} of ${P.of} to ${jsStr(T.full)} g." else "g a day",
                linkedMapOf("full" to T.full, "step" to P?.let { it.i + 1.0 })) }
        // Recovery: a score only from 2 of the 4 signals; with one, that signal stands alone and there is no score.
        "recovery" -> {
            val RS = I.recoveryScore(); val on = RS.signals.filter { it.on }; val st = strapState()
            val confidence = if (RS.score == null) (if (RS.only != null) "low" else "none") else if (on.size >= 3 && watchOff() == null) "good" else "some"
            Fact(RS.score, null, null, on.size, on.map { it.label }, confidence, R.verdictWord[RS.level]!!,
                linkedMapOf("note" to recoveryNote(RS, st), "strap" to linkedMapOf("owned" to st.owned, "last" to st.last, "stale" to st.stale)))
        }
        // The day's verdict, in the one vocabulary.
        "verdict" -> {
            val Rd = M.readiness()
            Fact(Rd.level, null, null, Rd.why.size, listOfNotNull("strap".takeIf { Rd.strap }, "week".takeIf { Rd.week }, "night".takeIf { Rd.night }),
                if (Rd.level == "unknown") "none" else "some", R.verdictWord[Rd.level]!!)
        }
        // Your usual HRV range: the strap's morning checks; without a strap baseline, the watch's overnight HRV.
        "hrvRange" -> {
            val V = M.hrv.state(today)
            if (truthy(V.lo)) Fact(V.roll ?: V.now?.rmssd, V.lo, V.hi, V.n, listOf("strap"), if (V.provisional == true) "low" else "good", R.range)
            else {
                val N = M.hrv.nightly("hv", today, true)
                if (truthy(N.lo)) Fact(N.roll ?: N.now, N.lo, N.hi, N.n, listOf("watch overnight"), "low", R.range)
                else Fact(null, null, null, V.n, emptyList(), "none", R.range)
            }
        }
        "sleep" -> {
            val D = I.trioData()
            Fact(D.h, null, null, if (D.h == null) 0 else 1, listOf("watch"), if (D.h == null) "none" else "good", D.sleepWord, linkedMapOf("need" to D.need))
        }
        // The weight trend: the model's filtered weight, from the current stretch of weigh-ins only.
        "weight" -> {
            val T = M.targets(); val E = T.live.model; val G = M.weight.gaps.lastOrNull()
            // No weigh-ins: no value. The profile's start weight is a starting point, never a reading.
            val v = E.w ?: if (M.weight.series.isNotEmpty()) T.live.wt else null
            val sd = E.sdW
            Fact(v, if (truthy(sd) && v != null) v - 1.96 * sd!! else null, if (truthy(sd) && v != null) v + 1.96 * sd!! else null, E.nW, listOf("weigh-ins"),
                if (E.nW >= 6 && E.nR >= Energy.RATE_MIN) "good" else if (E.nW > 0) "low" else "none", if (E.rate != null) "${Model.signed(E.rate, 2)} kg a week" else "trend",
                linkedMapOf("recent" to E.nR.toDouble(), "since" to G?.to))
        }
        // What is left of today's protein, and the foods that would close it at the next meal.
        "proteinGap" -> {
            val P = M.proteinClose(); val at = P.m?.let { (R.mealNames[it] ?: it).lowercase() }
            val word = if (P.gap <= R.pclose["done"]!!) "Protein is on track."
                else "${jsStr(P.gap)} g short of ${jsStr(P.target)}.${if (P.picks.isNotEmpty() && at != null)
                    " ${P.picks.joinToString(", ") { it.n }} at $at would add ${jsStr(P.picks.fold(0.0) { a, x -> a + x.p })} g." else ""}"
            Fact(P.gap, null, null, P.picks.size, listOf("food log", "weight"), "good", word, read = P)
        }
        // The step target: yours and fixed, or the one that follows your own last nine days.
        "stepTarget" -> {
            val P = M.targets().live.stepPlan
            val word = if (P.mode == "fixed") "Fixed by you." else if (P.mode == "start") "An estimate for now."
                else if (P.t >= Model.STEP_CEIL) "At the ${fmt(Model.STEP_CEIL)} ceiling."
                else if (P.was != null && P.t != P.was) "${if (P.t > P.was) "Up" else "Down"} from ${fmt(P.was)} yesterday." else "From your last ${P.n} days."
            Fact(P.t, null, null, P.n, listOf("steps"), if (P.mode == "start") "formula" else "good", word, linkedMapOf("mode" to P.mode, "was" to P.was))
        }
        // The morning strap check: days since the last, and what is lost when it lapses.
        "morningCheck" -> {
            val st = strapState(); val k = today; val days = st.last?.let { Days.gap(it, k) }; val done = sec("hrv")[k] != null
            val lapsed = st.owned && (days == null || days > 7)
            val word = if (!st.owned) "" else if (done) "Morning check done."
                else if (lapsed) "${if (days == null) "No strap check yet" else "${Model.plural(days.toInt(), "day")} since the last strap check"}: recovery runs on the watch's overnight HRV alone."
                else if (days == null || days == 0L) "Not done yet." else "${Model.plural(days.toInt(), "day")} since the last."
            Fact(days?.toDouble(), null, null, sec("hrv").keys.count { Days.gap(it, k) < 28 }, listOf("strap"), if (!st.owned) "none" else if (lapsed) "low" else "good", word,
                linkedMapOf("owned" to st.owned, "done" to done, "lapsed" to lapsed))
        }
        // Why the calorie target last moved, for a week or until read.
        "kcalNote" -> {
            val n = (M.S["meta"] as J)["tnote"] as? J; val k = today; val on = n != null && Days.gap(n["at"] as String, k) < 7
            val word = if (n == null) "" else {
                val from = n["from"] as Double; val to = n["to"] as Double
                "Target moved ${fmt(from)} → ${fmt(to)}: ${if (n["why"] == "burn") "your logged days show you burn ${if (to > from) "more" else "less"}" else "your steps and training changed"}.${
                    if (n["capped"] == true) " It moves at most ${jsStr(Model.TARGET_STEP)} at a time." else ""}"
            }
            Fact(n?.get("to") as Double?, null, null, if (n != null) 1 else 0, if (n?.get("why") == "burn") listOf("food log", "weigh-ins") else listOf("formula"),
                if (n != null) "good" else "none", word, linkedMapOf("on" to on, "seen" to (n?.get("seen") == true)))
        }
        // The experiment running now, or the one that ended in the last fortnight: its verdict in a sentence.
        "experiment" -> {
            val E = X.now()
            if (E == null) Fact(null, null, null, 0, emptyList(), "none", "", linkedMapOf("nB" to null))
            else {
                val confidence = if (E.verdict == "few") (if (E.nA + E.nB != 0) "low" else "none") else if (!E.done || E.lowKept) "low"
                    else if (minOf(E.nA, E.nB) >= 14) "good" else "some"
                Fact(E.verdict, E.R?.lo, E.R?.hi, E.nA, listOf(E.O.t), confidence, X.words(E), linkedMapOf("nB" to E.nB.toDouble()), read = E)
            }
        }
        else -> error("no fact $key")
    }

    /** The one way each figure prints. */
    fun factText(key: String): String {
        val F = factOf(key); val v = F.value as? Double
        return when (key) {
            "burn" -> if (v == null) DASH else fmt(v)
            "burnUsed", "kcal", "stepTarget" -> fmt(v!!)
            "protein", "proteinGap" -> jsStr(v)
            "recovery", "morningCheck" -> if (v == null) DASH else jsStr(v)
            "verdict", "kcalNote" -> F.word
            "hrvRange" -> if (truthy(F.lo)) "${Math.round(F.lo!!)}–${Math.round(F.hi!!)}" else DASH
            "sleep" -> if (v == null) DASH else "${floor(v).toLong()}:${"%02d".format(Math.round((v % 1) * 60))}"
            "weight" -> if (v == null) DASH else jsStr(Model.r1(v))
            "experiment" -> F.word.ifEmpty { DASH }
            else -> error("no fact $key")
        }
    }

    // ---------- how sure each figure is, in words ----------
    /** "23 complete days · fairly sure": what stands behind a figure and how sure it is, worked out from the fact itself. */
    fun sureText(key: String): String {
        val F = factOf(key)
        if (key == "stepTarget") {
            val v = F.value as Double; val was = F.x["was"] as Double?; val sw = SURE_WORD[F.confidence]
            return when (F.x["mode"]) {
                "fixed" -> "Fixed by you"
                "start" -> "An estimate · ${Model.plural(F.n, "step day")} so far"
                else -> if (v >= Model.STEP_CEIL) "Levels off at ${fmt(Model.STEP_CEIL)} · $sw"
                    else if (was != null && v != was) "${Model.plural(F.n, "day")}, ${if (v > was) "up" else "down"} from ${fmt(was)} · $sw" else "${Model.plural(F.n, "recent day")} · $sw"
            }
        }
        if (key == "weight") { // a trend is as good as its last fortnight
            val near = M.targets().live.model.nR
            return if (F.value == null) "No data yet" else if (near >= Energy.RATE_MIN) "${Model.plural(F.n, "weigh-in")} · ${SURE_WORD[F.confidence]}"
                else "${if (near > 0) Model.plural(near, "weigh-in") else "No weigh-in"} in 14 days · ${SURE_WORD["low"]}"
        }
        val C = if (key == "verdict") factOf("recovery").confidence else F.confidence
        val (n, unit, of) = when (key) {
            "burn", "burnUsed", "kcal" -> Triple(F.n, "complete day", null)
            "recovery" -> Triple(F.n, "signal", 4)
            "verdict" -> Triple(factOf("recovery").n, "signal", 4)
            "hrvRange" -> Triple(F.n, if (F.sources.firstOrNull() == "strap") "morning check" else "night", null)
            "experiment" -> Triple(F.n, "day", null)
            else -> error("no sure text for $key")
        }
        val N = if (of != null) "$n of $of ${if (of == 1) unit else unit + "s"}" else Model.plural(n, unit)
        if (C == "none" || F.value == null && C != "formula") return if (n != 0) "${upper1(N)} · not enough yet" else "No data yet"
        if (C == "formula") return "Textbook formula · $N so far"
        return "${upper1(N)} · ${SURE_WORD[C]}"
    }

    // ---------- the headline findings (insights.js headline) ----------
    /** The effect of a link in words, "+4% per hour of sleep" without its interval (insights.js effText(L, false)). */
    fun effText(L: Insights.LinkRead): String {
        val eff = L.eff ?: return ""
        val u = if (L.L.pct) "%" else " ${L.L.unit}"; val d = if (L.L.pct) 0 else L.L.dp ?: 1
        return Model.signed(eff, d) + u
    }
    /** One finding: its domain, title, sentence, and the screen it opens ([href], the web app's route). */
    data class Finding(val dom: String, val t: String, val s: String, val href: String)
    fun headline(): List<Finding> = M.cached("headline") {
        if (I.dataDays() < Insights.DATA_MIN) return@cached emptyList<Finding>()
        val out = ArrayList<Finding>(); val E = M.energy.result; val P = I.intakePatterns(); val T = M.targets(); val L = I.allLinks().filter { it.status == "clear" }
        val formula = T.live.formula
        val gap = if (E.e == null) null else (E.e - formula) / formula * 100 // the same textbook figure as the burn card's ledger
        if (E.e != null && E.conf != "calibrating" && abs(gap!!) >= 8) out.add(Finding("food", "You burn about ${factText("burn")} kcal a day",
            "${Model.signed(gap)}% from the textbook ${fmt(formula)}, learned from your scale and your log. ${burnWords(E)}", "#review-energy"))
        val W = P.weekend
        if (W != null && !W.flat && W.lo!! > 100) out.add(Finding("food", "Weekends run ${fmt(W.d!!)} kcal higher",
            "Over ${W.n} complete days (95% interval ${fmt(W.lo)} to ${fmt(W.hi!!)}). Two such days a week take back about ${fmt(W.d * 2 / 7)} kcal a day of the deficit.", "#review-energy"))
        for (l in L.take(2)) out.add(Finding(l.L.dom[1], "${l.L.x} → ${l.L.y}",
            "${effText(l)} per ${l.L.xu}, across ${l.n} days. ${if (l.agrees == true) "Matches the research." else "Opposite to what the research expects; worth a closer look."}", "#review-links"))
        val Q = I.sri()
        if (Q.v != null && Q.v < 74) out.add(Finding("sleep", "Sleep regularity ${Math.round(Q.v)}",
            "Below the typical 74–86. Regularity predicted survival more strongly than sleep length in 61,000 adults.", "#recovery-sleep"))
        val pr = P.protein
        if (T.step == null && pr != null && (pr.third ?: 0.0) < 50) out.add(Finding("food", "${pr.first} of ${pr.second} main meals reached ${jsStr(T.perMeal)} g protein",
            "Spreading protein across meals (about 0.4 g/kg each) supports muscle better than one large serving.", "#food"))
        // The long game's biggest lever, when there is one worth naming.
        K.bestLever()?.let { out.add(Finding("heart", it.t, it.s, "#review-long")) }
        out
    }
}
