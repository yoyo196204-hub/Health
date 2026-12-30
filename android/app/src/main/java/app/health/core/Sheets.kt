package app.health.core

import app.health.engine.*
import app.health.engine.Model.Companion.fmt
import app.health.engine.Model.Companion.jsStr
import app.health.engine.Model.Companion.r1
import app.health.engine.Model.Companion.signed
import kotlin.math.abs
import kotlin.math.max

/** The sheets that rise over any screen: the log, the weigh-in and the waist, and what the day held (view-today.js). */
@Suppress("UNCHECKED_CAST")
class Sheets(private val c: Core) {
    private val M get() = c.M
    private fun name(m: String) = c.food.name(m)

    // ---------- the scale and the tape ----------
    private var ws = "weights"; private var wk = ""
    private fun vals(s: String) = c.sec(s)
    /** Your trend, or the last waist: what the reading is measured against. */
    private fun base(s: String): Double = if (s == "waist") vals(s).keys.maxOrNull()?.let { vals(s)[it] as Double } ?: (c.sec("profile")["waist0"] as Double)
        else r1(M.energy.result.w ?: M.weight.trendOn(c.today) ?: c.sec("profile")["w0"] as Double)
    private fun lastBefore(s: String, k: String) = vals(s).keys.filter { it < k }.maxOrNull()
    private fun weigh(): Map<String, Any?> {
        val s = ws; val w = s == "weights"; val k = wk; val now = c.today; val last = lastBefore(s, k); val B = LIMITS[s]!!
        val v = vals(s)[k] as? Double ?: last?.let { vals(s)[it] as Double } ?: base(s)
        return linkedMapOf("kind" to "weigh", "s" to s, "k" to k, "title" to if (w) "Weigh in" else "Waist",
            "hint" to if (w) "After the toilet, before food or water" else "Midway between the lowest rib and the hip bone, after breathing out",
            "days" to listOf(listOf(now, "Today"), listOf(Days.shift(now, -1), "Yesterday")), "v" to r1(v), "base" to r1(base(s)), "step" to if (w) 0.1 else 0.5, "unit" to if (w) "kg" else "cm",
            "lo" to B.first, "hi" to B.second, "first" to vals(s).isEmpty(), "last" to (last?.let { Text.wdShort(it) } ?: ""), "has" to (vals(s)[k] != null), "save" to if (w) "Save weight" else "Save waist")
    }
    /** A value you typed marks the day as yours; clearing it hands the day back to the watch (store.js setManual). */
    private fun put(s: String, k: String, v: Double?) {
        for (x in listOf("gone", "held", "ok")) if ((c.sec(x)[s] as? J)?.containsKey(k) == true) c.sub(x, s).remove(k)
        if (v == null) { vals(s).remove(k); if (s in MANUAL) c.sub("manual", s).remove(k) }
        else { vals(s)[k] = v; if (s in MANUAL) { c.sub("manual", s)[k] = 1.0; if (Sane.ok(s, v)) c.sub("ok", s)[k] = v } }
    }
    private fun saveWeight(remove: Boolean, typed: String) {
        val s = ws; val k = wk; val prev = vals(s)[k] as? Double; val man = (c.sec("manual")[s] as? J)?.containsKey(k) == true; val B = LIMITS[s]!!
        val v = if (remove) null else Store.num(typed.toDoubleOrNull() ?: prev ?: (lastBefore(s, k)?.let { vals(s)[it] as Double } ?: base(s)), B.first, B.second)?.let { r1(it) }
        if (!remove && (v == null || !Sane.ok(s, v))) { c.buzz("warn"); return c.toast("That value is out of range") }
        put(s, k, v); c.save(); c.close()
        val undo = { if (prev == null) put(s, k, null) else { vals(s)[k] = prev; if (s in MANUAL && !man) c.sub("manual", s).remove(k) }; c.save() }
        val off = if (s == "weights" && v != null) typo(k, v) else null
        if (off != null) { c.buzz("warn"); c.toast("${signed(off, 1)} kg from your trend. A typo?", 7000, "Undo", undo) }
        else { c.buzz(if (v == null) "heavy" else "ok"); c.toast(if (v == null) "Removed" else "${jsStr(v)} ${if (s == "weights") "kg" else "cm"} saved", 5000, "Undo", undo) }
    }
    /** How far a weigh-in is from the trend, when that is far enough to be a slip; null after a long gap (model.js weighCheck). */
    private fun typo(k: String, v: Double): Double? {
        val t = M.weight.trendOn(Days.shift(k, -1)) ?: return null; val last = M.weight.series.lastOrNull { it.k < k } ?: return null
        if (Days.gap(last.k, k) > Weight.GAP_DAYS) return null
        val d = v - t; return if (abs(d) > max(2.5, t * 0.03)) d else null
    }

    // ---------- the log ----------
    private var tagK: String? = null; private var strapOpen = false
    private fun tagDay(): String { val t = c.today; val y = Days.shift(t, -1); return tagK?.takeIf { it == t || it == y } ?: if (M.minute < 720 && c.sec("tags")[y] == null) y else t }
    private fun tile(icon: String, col: String, l: String, s: String, act: String, href: String = "", next: Boolean = false, vararg d: Pair<String, String>): J =
        linkedMapOf("l" to l, "s" to s, "icon" to icon, "c" to col, "next" to next, "act" to act, "href" to href, "d" to linkedMapOf(*d, "i" to icon))
    private fun group(h: String, tiles: List<J>): J = linkedMapOf("h" to h, "tiles" to tiles, "days" to emptyList<Any>(), "tags" to emptyList<Any>(), "note" to "")
    private fun log(): Map<String, Any?> {
        val now = c.today; val k = if (c.at != c.tab || c.tab == "food") c.day else now; val m = M.nextMeal(); val y = Days.shift(now, -1)
        val food = Ref.get.meals.map { x -> val t = M.totals(k, x); tile(Ref.get.mealIcon[x]!!, "fuel", name(x), if (t.n != 0) "${fmt(t.k)} kcal" else "", "addto", next = x == m && k == now, d = arrayOf("m" to x, "k" to k)) } +
            tile("bolt", "fuel", "Quick kcal", "a meal out", "addto", d = arrayOf("m" to m, "k" to k, "c" to "quick")) + tile("copy", "fuel", "Plates", "${(c.S["plates"] as List<*>).size + Text.thali.size}", "addto", d = arrayOf("m" to m, "k" to k, "c" to "thali")) +
            tile("search", "fuel", "Search", "any food", "addto", d = arrayOf("m" to m, "k" to k, "c" to "find")) + tile("scan", "fuel", "Barcode", "a pack", "scango", d = arrayOf("m" to m, "k" to k))
        val body = listOf(tile("body", "body", "Weight", (c.sec("weights")[now] as? Double)?.let { "${jsStr(r1(it))} kg" } ?: "", "weigh", d = arrayOf("s" to "weights")), tile("tape", "body", "Waist", "", "weigh", d = arrayOf("s" to "waist")),
            tile("move", "move", "Cardio", "", "cardioadd"), tile("sleep", "sleep", "Your day", "", "dayx", d = arrayOf("k" to now)))
        val tk = tagDay(); val on = c.sec("tags")[tk] as? List<String> ?: emptyList()
        val tags = linkedMapOf("h" to "What the day held", "tiles" to emptyList<Any>(), "days" to listOf(listOf(y, "Yesterday", tk == y), listOf(now, "Today", tk == now)),
            "tags" to Ref.get.dayTagWords.map { (id, l, full) -> linkedMapOf("l" to l, "full" to full, "on" to (id in on), "d" to linkedMapOf("v" to id, "k" to tk)) },
            "note" to if (on.isNotEmpty()) "Answered: what is not lit counts as not that day." else "Not answered yet: this day is left out of what moves your HRV.")
        val inUse = M.strapInUse(); fun nav(i: String, col: String, l: String, s: String, h: String) = tile(i, col, l, s, "popnav", h)
        val heart = if (inUse || strapOpen) listOf(nav("strap", "heart", "Strap", if (c.dev.strapOn) "${c.dev.bpm?.let { jsStr(it) } ?: "–"} bpm" else "${c.dev.recs} sessions", "#strap-live"),
            nav("heart", "heart", if (inUse) "Morning check" else "Morning", if (c.sec("hrv")[now] != null) "done" else "", "#recovery-rec"), nav("breathe", "pro", "Breathe", "", "#lab-breathe"), nav("pulse", "heart", "Spot check", "", "#lab-spot"),
            nav("insight", "heart", "Live", "", "#lab-live"), nav("wave", "good", "Resonance", "finder", "#lab-rf"), nav("stand", "sleep", "Stand-up", "test", "#lab-ortho"))
        else listOf(nav("heart", "heart", "Recovery", "", "#recovery-rec"), nav("breathe", "pro", "Breathe", "", "#lab-breathe"), tile("strap", "heart", "Strap tools", "5 more", "logstrap"))
        return linkedMapOf("kind" to "log", "title" to "What happened?", "hint" to "Log · ${if (k == now) "today" else Text.wdLong(k)}",
            "groups" to listOf(group("Food", food), group("Body", body), tags, group(if (inUse || strapOpen) "Heart, with the strap" else "Heart", heart)))
    }

    /** Does what a tap on these sheets, or one that opens them, asks; false when it is not one of these. */
    internal fun act(a: String, d: Map<String, String>): Boolean {
        val now = c.today
        when (a) {
            "log" -> if (c.pop?.kind != "log") c.open("log") { log() }
            "logstrap" -> { strapOpen = true; c.buzz("tick") }
            "tagday" -> { tagK = d["v"]; c.buzz("tick") }
            "daytag" -> { val k = d["k"] ?: return true; val v = d["v"] ?: return true; val was = c.sec("tags")[k] as? List<String> ?: emptyList()
                val next = Store.cleanTags(if (v == "none") (if ("none" in was) emptyList() else listOf("none")) else if (v in was) was - v else was - "none" + v)
                if (next != null) c.sec("tags")[k] = next else c.sec("tags").remove(k)
                tagK = k; c.save(); c.buzz(if (next?.contains(v) == true) "ok" else "tick") }
            "weigh" -> { ws = d["s"]?.takeIf { it in LIMITS } ?: "weights"; wk = now; c.open("weigh") { weigh() } }
            "wgday" -> { wk = d["v"] ?: now; c.buzz("tick") }
            "wgnat" -> if (c.pop?.kind == "weigh") { d["k"]?.takeIf { it == now || it == Days.shift(now, -1) }?.let { wk = it }; saveWeight(d["do"] == "wgdel", d["v"] ?: "") }
            "ritual" -> ritual(d["v"] ?: InsightsView(c.F).W.weekEnd())
            "tnoteok" -> { (c.meta["tnote"] as? J)?.let { c.meta["tnote"] = MJ(it).apply { put("seen", true) } }; c.save(); c.buzz("tick") }
            "welcomed" -> { c.meta["welcomed"] = true; c.save(); c.buzz("tick") }
            "remam" -> { val v = d["v"] ?: return true; c.set["remAm"] = v; c.save(); c.done("Reminder at $v for the morning check") { c.set["remAm"] = "off" } }
            else -> return false
        }
        return true
    }
    // ---------- the weekly review ----------
    /** Once a week: what moved, what was logged, one thing to keep and one to change (week.js vRitual). Saved as it was seen. */
    internal fun ritual(end: String) = c.open("ritual") {
        val R = InsightsView(c.F).W.ritual(end)
        c.drawn("ritual", "Your week", "${Facts.dateLabel(Days.shift(end, -6))} – ${Facts.dateLabel(end)}", true) {
            bean(R.say, R.up ?: "", R.logged.count { it.n >= 5 })
            lead("One thing to change", R.change.t); R.change.ev?.takeIf { Text.evid.containsKey(it) }?.let { p("<a href=\"#why-$it\">Why</a>") }
            small("Moved")
            if (R.moved.isEmpty()) text("Nothing past day-to-day wobble") else table(*R.moved.map { listOf(it.t, "", if (it.good == null) "" else if (it.good) "good" else "bad", "") }.toTypedArray())
            small("Logged")
            for (x in R.logged) table(listOf(x.label, "${x.n}/7", "", "")).also { dots(x.days.map { d -> if (d) 1 else 0 }, "${x.label}: ${x.n} of 7 days") }
            small("Keep"); R.keep.let { x -> if (x == null) text("Nothing clear yet") else p("<b>${x.t}</b>${if (x.ev != null && Text.evid.containsKey(x.ev)) " <a href=\"#why-${x.ev}\">Why</a>" else ""}") }
            R.exp?.let { p("<a href=\"#review-tests\">$it ›</a>") }
            buttons(Blocks.Btn(if (c.sec("reviews")[end] != null) "Save again" else "Done for this week", "solid") {
                fun pick(x: Week.Pick?) = x?.let { linkedMapOf<String, Any?>("t" to it.t).apply { if (it.ev != null) put("ev", it.ev) } }
                c.sec("reviews")[end] = linkedMapOf("at" to c.nowMs, "m" to R.moved.map { it.t }, "l" to R.logged.associate { it.id to it.n.toDouble() }, "keep" to pick(R.keep), "change" to pick(R.change), "exp" to R.exp)
                c.meta["wk"] = end; c.save(); c.buzz("done"); c.close(); c.toast("Saved. Insights › Week keeps it.") })
        }
    }
    companion object {
        private val LIMITS = mapOf("weights" to (30.0 to 250.0), "waist" to (40.0 to 200.0))
        private val MANUAL = setOf("weights", "steps", "sleep")
    }
}
