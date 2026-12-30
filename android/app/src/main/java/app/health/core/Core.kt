package app.health.core

import app.health.engine.*
import java.time.ZonedDateTime

/**
 * The app itself, with no web page in it: it holds your data, does what each tap asks, saves, and says what every screen it
 * owns shows. Today, Food and everything you add or change there, You and its settings, the weigh-in, the log sheet and
 * the evidence sheets are worked out here from the app's own engine (engine/). Shell.kt draws what [Phone.show] is given.
 *
 * What it does not do yet it hands to the page by name ([Phone.web]), and shows the page's screen until that is closed. The
 * two share one copy of your data: each save here is read by the page, and each of the page's is merged in (Merge.kt).
 *
 * Everything runs on one thread (CoreHost.kt). Each tap is replayed against the web app's own answer in CoreParityTest.kt.
 */
@Suppress("UNCHECKED_CAST")
class Core(internal val ph: Phone, raw: String?) {
    // ---------- the data ----------
    internal var S: MJ = Store.sanitize(raw?.let { Json.parse(it) } ?: emptyMap<String, Any?>())
    internal var foods = Foods()
        set(v) { field = v; model = null }
    /** What only the phone knows, for the strap line, You and the reminders. */
    internal var dev = Dev()
    private var model: Model? = null
    private var facts: Facts? = null
    private var modelMin = -1L
    /** The day's model over the data as it stands: made again after a change and when the minute turns. */
    internal val M: Model get() {
        val n = ph.now(); val min = n.toEpochSecond() / 60
        model?.let { if (min == modelMin) return it }
        modelMin = min; facts = null
        return Model(S, n.toLocalDate().toString(), n.toInstant().toEpochMilli(), n.hour * 60 + n.minute, foods, dev.strapOn).also { model = it }
    }
    internal val F: Facts get() { val m = M; return facts ?: Facts(Experiments(Insights(m, ph.now().zone))).also { facts = it } }
    internal val today: String get() = ph.now().toLocalDate().toString()
    internal val nowMs: Double get() = ph.now().toInstant().toEpochMilli().toDouble()

    internal fun sec(k: String): MJ = S[k].let { m -> if (m is LinkedHashMap<*, *>) m as MJ else MJ(m as? J ?: emptyMap()).also { S[k] = it } }
    /** A part of a section, changeable in place. */
    internal fun sub(k: String, j: String): MJ = sec(k).let { m -> m[j].let { x -> if (x is LinkedHashMap<*, *>) x as MJ else MJ(x as? J ?: emptyMap()).also { m[j] = it } } }
    internal val set get() = sec("settings")
    internal val meta get() = sec("meta")
    internal fun str(k: String) = set[k] as? String ?: ""

    private var dirty = false
    private var seqHi = (meta["seq"] as? Double) ?: 0.0
    internal var savedAt = 0.0
    /** The data changed: every figure is worked out again, and the new state is written once this tap is done. */
    internal fun save() {
        Store.hold(S); model = null; facts = null
        seqHi = maxOf(seqHi, (meta["seq"] as? Double) ?: 0.0) + 1
        meta["seq"] = seqHi; meta["edit"] = nowMs; savedAt = nowMs; dirty = true
    }
    // The last copy the page and this both had, so a change the page makes to an older one can be merged (Merge.kt);
    // whether anything was saved here since; and what was sent and not yet read there, by its save number.
    private var had: String = raw ?: "{}"
    private var ahead = false
    private val sent = java.util.TreeMap<Long, String>()
    private fun flush() {
        if (!dirty) return
        dirty = false; ahead = true; val t = JsonText.write(S); val n = seqHi.toLong(); sent[n] = t
        while (sent.size > 4) sent.remove(sent.firstKey())
        ph.write(t, n); ph.web("core", mapOf("seq" to seqHi))
    }
    private var saveErr: String? = null
    /** Whether the last save reached the phone's storage (Vault.kt): when it did not, every tab says so until one does. */
    fun saving(err: String?) { if ((err == null) != (saveErr == null)) step { saveErr = err; if (err != null) buzz("warn") else toast("Saving works again") } }
    /** The page has read the state saved here with this number. */
    fun pageRead(seq: Long) { val t = sent[seq] ?: return; had = t; ahead = sent.lastKey() != seq || dirty; sent.headMap(seq, true).clear() }
    /** The page saved: taken as it is when it had everything saved here, else the two are merged and handed back. */
    fun fromPage(text: String) {
        val theirs = Json.parse(text); val alone = !ahead && !dirty
        S = Store.sanitize(if (alone) theirs else Merge.three(Json.parse(had), Json.parse(JsonText.write(S)), theirs)); model = null; facts = null
        had = text; sent.clear(); seqHi = maxOf(seqHi, (meta["seq"] as? Double) ?: 0.0)
        if (alone) ph.write(text, seqHi.toLong()) else { save(); flush() }
        push()
    }

    // ---------- saying things ----------
    private var toastFn: (() -> Unit)? = null
    private var undoFn: (() -> Unit)? = null
    private var undoAt = 0.0
    internal val canUndo get() = undoFn != null
    internal fun toast(msg: String, ms: Long = 2400, label: String = "", fn: (() -> Unit)? = null) {
        var f = fn
        if (label == "Undo" && fn != null) { lateinit var once: () -> Unit; once = { if (undoFn === once) undoFn = null; fn() }; undoFn = once; undoAt = nowMs; f = once }
        toastFn = f; ph.toast(Front.plainText(msg), ms, if (f != null) label else "")
    }
    /** Something was removed: said with Undo. */
    internal fun undoable(msg: String, undo: () -> Unit) { buzz("heavy"); toast(msg, 6000, "Undo") { undo(); save(); buzz("tick"); toast("Put back") } }
    internal fun done(msg: String, undo: () -> Unit) { buzz("ok"); toast(msg, 5000, "Undo") { undo(); save(); buzz("tick"); toast("Undone") } }
    private fun undoLast() {
        val u = undoFn
        if (u == null || nowMs - undoAt > 120_000) { undoFn = null; buzz("warn"); toast("Nothing to undo"); return }
        u()
    }
    private var buzzAt = 0.0; private var buzzRank = -1
    /** A buzz and a sound, by what happened (feel.js): one touch never buzzes twice, and a choice changing is seen, not felt. */
    internal fun buzz(kind: String) {
        val now = nowMs; val r = RANK[kind] ?: 1
        if (now - buzzAt < 90 && r <= buzzRank) return
        buzzAt = now; buzzRank = r
        val snd = str("sound"); if (snd == "all" || (snd == "key" && kind in LOUD)) sound(kind)
        if (kind == "tick") return
        val mode = str("haptics")
        if (mode == "off" || (mode == "subtle" && kind !in OUTCOME)) return
        ph.call("haptic", kind)
    }

    internal fun sound(kind: String) = ph.call("sound", kind, str("sndVol"), str("sndRing"))

    // ---------- where you are ----------
    // The addresses the app's screens go by (#food, #set-goal, #add-lunch, #why-kcal), newest last, as Back walks them.
    internal val trail = arrayListOf("today")
    internal val at: String get() = trail.last()
    private fun kind(h: String) = h.substringBefore('-')
    internal fun key(h: String) = h.substringAfter('-', "")
    private fun isTab(h: String) = tabOf(h) in TABS
    /** The tab under whatever is open. */
    internal val tab: String get() = trail.last { isTab(it) }.let(::tabOf)
    /** The page under an evidence sheet, or the page itself; null on a tab. */
    private val base: String? get() { for (h in trail.reversed()) { if (isTab(h)) return null; if (kind(h) != "why") return h }; return null }
    internal var day = today
    private var lastToday = today
    /** A sheet over the screen: what draws it, and what it is called. */
    internal var pop: Sheet? = null
    internal class Sheet(val kind: String, val draw: () -> Map<String, Any?>?)

    internal fun mine(h: String): Boolean = when (kind(h)) {
        "add" -> key(h) in Ref.get.meals; "scan", "day", "watch" -> true; "why" -> Text.evid.containsKey(key(h)); "set" -> key(h) in SettingsPages.MINE
        else -> isTab(h)
    }
    internal fun nav(to: String) {
        val h = to.removePrefix("#").ifEmpty { "today" }
        pop = null; form.clear()
        if (isTab(h) && key(h).isNotEmpty() && tabOf(h) in subs) subs[tabOf(h)] = key(h)
        if (!mine(h) && !isTab(h)) { toPage(); ph.web("goto", mapOf("hash" to h)); return }
        if (h == at) return
        // A tab opened again is gone back to, not stacked on itself: Back from it leaves the app, as it always has.
        if (kind(h) == "add" && kind(at) != "add") food.opened(key(h))
        trail.add(h); if (trail.size > 40) trail.removeAt(1)
        if (isTab(h)) { food.leftTab(); toWeb() }
    }
    private fun tabOf(h: String) = ALIAS.getOrDefault(kind(h), kind(h))
    /** Heart and Insights are switched at the top: which part each shows. */
    private val subs = hashMapOf("recovery" to "rec", "review" to "brief")
    private var trend = "hrv"
    /** The page follows on Heart, where cardio with the strap is still its own. */
    internal fun toWeb() { if (tab == "recovery") ph.web("goto", mapOf("hash" to "$tab-${subs[tab]}")) }
    internal fun replace(h: String) { trail[trail.size - 1] = h; form.clear() }
    /** Back, as the phone's gesture: a sheet, then a page, then the tab before. False when there is nowhere left to go. */
    fun back(): Boolean {
        if (webUp) { ph.web("back", emptyMap()); return true }
        if (pop != null) { pop = null; form.clear(); return true }
        if (trail.size < 2) return false
        trail.removeAt(trail.size - 1); form.clear()
        if (isTab(at)) toWeb()
        return true
    }
    internal fun open(kind: String, draw: () -> Map<String, Any?>?) { form.clear(); pop = Sheet(kind, draw); buzz("tick") }
    internal fun close() { pop = null; form.clear() }

    // ---------- the page, for what is still its own ----------
    private var page: J = emptyMap()
    /** The page has something of its own open over the tab (a chart, a recording): it is shown until it closes. */
    private val webUp get() = covers(page)
    private fun covers(p: J) = p["cover"] == true || OVER.any { p[it] != null }
    /** The page is brought to the tab shown here before it is asked for something, so what it opens closes onto it. */
    private fun toPage() { if (page["tab"] != tab) ph.web("goto", mapOf("hash" to tab)) }
    private fun forward(act: String?, d: Map<String, String>, href: String?) { close(); toPage(); ph.web("act", linkedMapOf("act" to act, "href" to href, "d" to d)) }
    /** Something the page does without showing a screen: a file it makes. */
    internal fun ask(act: String, vararg d: Pair<String, String>) = ph.web("act", linkedMapOf("act" to act, "href" to null, "d" to mapOf(*d)))
    /** What the updater found or is doing (Updater.kt). */
    fun updater(r: J) = step { settings.updater(r) }
    fun updProgress(p: Double) = step { settings.progress(p) }
    /** What the page shows now (native.js shellPush). */
    fun pageSays(p: J) {
        val was = page; page = p
        (p["phone"] as? J)?.let { dev = dev.from(it) }
        // A link on one of its own screens led to another tab: that is where you are now.
        val t = p["tab"] as? String
        if (!webUp && t != null && t in TABS && t != tab && was["tab"] != t && covers(was)) trail.add(t)
        push()
    }
    /** The page raised a toast of its own, so its button is the page's. */
    fun pageToast() { toastFn = null }

    // ---------- the parts ----------
    /** What has been typed on the page or sheet that is open, by field. */
    internal val form = HashMap<String, String>()
    internal val food = FoodScreens(this)
    internal val settings = SettingsPages(this)
    internal val sheets = Sheets(this)
    private val watch = WatchPage(this)
    private val dayPage = DayPage(this)
    private val insightParts = InsightParts(this)
    private val train = TrainSheets(this)
    private val dayDetail = DayDetail(this)
    internal val zone get() = ph.now().zone
    internal fun clock(ms: Double) = java.time.Instant.ofEpochMilli(ms.toLong()).atZone(zone).let { Insights.hm(it.hour * 60.0 + it.minute) }
    private class Gen(val sig: String, val key: String, val acts: List<(String) -> Unit>)
    private val gens = ArrayList<Gen>()
    /** A page or a sheet as the screens take it, its controls remembered so a tap finds the one that was seen. */
    internal fun drawn(key: String, title: String, eyebrow: String, gen: Boolean = false, body: Blocks.() -> Unit): Map<String, Any?> {
        val b = Blocks { h -> buzz("tick"); nav(h) }.apply(body); val sig = b.sig(key)
        gens.removeAll { it.sig == sig }; gens.add(0, Gen(sig, key, b.acts)); while (gens.size > 6) gens.removeAt(6)
        return linkedMapOf<String, Any?>().apply { if (gen) put("kind", "gen"); put("key", key); put("title", title); put("eyebrow", eyebrow); put("sig", sig); put("blocks", b.out) }
    }

    // ---------- taps ----------
    private fun step(f: () -> Unit) { roll(); f(); push(); flush() }
    private fun roll() { val t = today; if (t != lastToday) { if (day == lastToday) day = t; lastToday = t } }
    fun start() = step { if (M.backfillMacros() > 0) save() }
    fun go(h: String) = step { if (webUp) ph.web("goto", mapOf("hash" to h)) else nav(h) }
    fun toastAct() = step { val f = toastFn; toastFn = null; if (f != null) f() else ph.web("toastAct", emptyMap()) }
    fun act(act: String?, d: Map<String, String> = emptyMap(), href: String? = null) = step {
        if (webUp) { ph.web("act", linkedMapOf("act" to act, "href" to href, "d" to d)); return@step }
        when (act) {
            "pgtap" -> { val g = gens.find { it.sig == d["s"] }; val i = d["i"]?.toIntOrNull(); if (g != null && i != null) g.acts.getOrNull(i)?.invoke("") else ph.web("act", linkedMapOf("act" to act, "d" to d)) }
            "pgset" -> { val g = gens.find { it.sig == d["s"] }; val i = d["i"]?.toIntOrNull(); if (g != null && i != null) g.acts.getOrNull(i)?.invoke((d["v"] ?: "").take(60)) else ph.web("act", linkedMapOf("act" to act, "d" to d)) }
            "pgscrub" -> food.scrub(d["k"] ?: "", d["v"]?.toDoubleOrNull() ?: return@step)
            "close", "popclose", "meback" -> if (pop != null) close() else if (trail.size > 1) back() else if (act == "meback") nav("today")
            "undolast" -> undoLast()
            "popnav" -> if (href != null) { close(); nav(href) }
            "sub" -> { val t = d["t"] ?: return@step; val v = d["v"] ?: return@step; if (t in subs && subs[t] != v) { subs[t] = v; buzz("tick"); if (t == tab) toWeb() } }
            // The day before or after takes the place of the one shown, so Back still leaves the timeline.
            "tlday" -> d["v"]?.let { if (kind(at) == "day") { buzz("tick"); replace("day-${it.replace("-", "")}") } }
            "htr" -> d["v"]?.let { if (it != trend) { trend = it; buzz("tick") } }
            null -> if (href != null) { buzz("tick"); nav(href) }
            else -> if (!food.act(act, d) && !sheets.act(act, d) && !watch.act(act, d) && !train.act(act, d) && !dayDetail.act(act, d)) forward(act, d, href) else if (href != null) nav(href)
        }
    }
    fun query(q: String) = step { if (webUp) ph.web("query", mapOf("q" to q)) else food.query(q.take(60)) }
    fun swipe(s: String, i: Int, id: String) = step { food.swipe(s, i, id) }
    fun portion(i: Int, id: String, q: Double) = step { food.pinch(i, id, q) }
    fun shortcut(to: String) = step {
        when (to) { "food" -> { day = today; nav("add-${M.nextMeal()}") }
            "weigh" -> { nav("today"); sheets.act("weigh", mapOf("s" to "weights")) }
            "check" -> { nav("today"); forward("amstart", emptyMap(), null) } }
    }
    fun later(f: () -> Unit) = step(f)

    // ---------- what is shown ----------
    fun push() {
        if (M.settleTargets() or M.settleProtein()) { model = null; facts = null }
        ph.show(if (webUp) LinkedHashMap(page).apply { remove("phone") } else frame())
    }
    internal fun frame(): Map<String, Any?> {
        val m = linkedMapOf<String, Any?>("tab" to tab, "cover" to false, "wide" to false)
        val b = base; val over = pop
        if (b == null) when (tab) {
            "today" -> m["today"] = Front(F, dev.known && !dev.backup).today()
            "food" -> m["food"] = food.diary()
            "me" -> m["you"] = InsightsView(F).you(dev.view())
            "recovery" -> m["heart"] = heart()
            "review" -> m["insights"] = insights()
        } else {
            m["cover"] = true
            when (kind(b)) { "add" -> m["add"] = food.addPage(key(b)); "scan" -> m["page"] = food.scanPage(key(b)); "set" -> m["page"] = settings.page(key(b))
                "day" -> m["day"] = dayPage.draw(key(b)); "watch" -> m["watch"] = watch.draw(key(b)) }
        }
        if (over != null) over.draw().let { if (it != null) m["sheet"] = it else pop = null }
        else if (kind(at) == "why") m["sheet"] = why(key(at))
        // Said with every tab while it is on, for the live bar.
        if (dev.heart.strap["on"] == true) m["strap"] = dev.heart.strap
        if (saveErr != null) m["saveErr"] = SAVE_ERR
        m["youDue"] = dev.youDue; m["haptics"] = str("haptics").ifEmpty { "full" }
        m["motion"] = str("motion") == "full" || (str("motion") != "reduced" && ph.call("still") != true)
        return m
    }
    /** A tab beside the one you are on, as it would show if you swiped to it now. Null where the page or a form has a part in it: it stays as it last was. */
    fun beside(t: String): Map<String, Any?>? = if (webUp || t == tab) null else when (t) {
        "today" -> Front(F, dev.known && !dev.backup).today()
        "food" -> food.glance()
        "recovery" -> if (subs[t] == "cardio" || (page["heart"] as? J)?.get("am") != null) null else HeartView(F).heart(dev.heart.copy(sub = subs[t]!!, trend = trend))
        "review" -> subs[t]!!.takeIf { it == "brief" || it == "body" }?.let { InsightsView(F).insights(dev.view().copy(sub = it)) }
        else -> null
    }
    // The part the page still draws is shown once it is there; until then the part before it stays.
    private var heartSub = "rec"
    private fun heart(): Any? { val s = subs["recovery"]!!; val P = (page["heart"] as? J)?.takeIf { page["tab"] == "recovery" }
        if (s != "cardio") heartSub = s
        // The strap connecting, recording or with something just ended is the page's to draw; everything else is drawn here.
        if (P != null && (P["am"] != null || s == "cardio" && P["sub"] == s && !dev.idle)) return P
        val V = HeartView(F).heart(dev.heart.copy(sub = heartSub, trend = trend))
        return if (s == "cardio" && dev.idle && V != null) LinkedHashMap(V).apply { put("sub", s); put("cardio", train.cardio()) } else V
    }
    private fun insights(): Any? { val s = subs["review"]!!; return if (s == "brief" || s == "body") InsightsView(F).insights(dev.view().copy(sub = s)) else insightParts.draw(s) }
    /** An evidence sheet: how strong it is, what it says with your own figures, and the studies. */
    private fun why(k: String): Map<String, Any?> { val e = Text.evid[k]!!
        return linkedMapOf("kind" to "why", "key" to k, "lv" to e.lv, "level" to (Text.level.getOrNull(e.lv) ?: ""), "g" to Front.plainText(e.g), "title" to Front.plainText(e.t),
            "body" to Runs.paragraphs(Evidence(F).body(k) ?: ""), "refs" to e.refs.map { Front.plainText(it) }) }

    /** What the phone, not the data, says: which the page works out until its last parts are here too. */
    internal data class Dev(val known: Boolean = false, val ck: InsightsView.Checks = InsightsView.Checks(), val backup: Boolean = false, val synced: Boolean = false, val version: String = "", val build: String = "",
        val update: Boolean = false, val og: Boolean = false, val youDue: Boolean = false, val strapOn: Boolean = false, val bpm: Double? = null, val recs: Int = 0, val idle: Boolean = true, val heart: HeartView.Dev = HeartView.Dev(native = true)) {
        fun view() = InsightsView.Dev(native = true, ck = ck, backupFolder = backup, synced = synced, version = version, build = build, updateDue = update, ogStale = og)
        fun from(o: J): Dev { val c = o["ck"] as? J ?: emptyMap(); fun n(k: String) = (c[k] as? Double)?.toInt() ?: 0
            fun t(k: String) = o[k] == true
            return copy(known = true, ck = InsightsView.Checks(n("bad"), n("look"), n("ok"), n("na")), backup = t("backup"), synced = t("synced"), version = o["version"] as? String ?: "", build = o["build"] as? String ?: "",
                update = t("update"), og = t("og"), youDue = t("due"), strapOn = t("strap"), bpm = o["bpm"] as? Double, recs = (o["recs"] as? Double)?.toInt() ?: recs, idle = o["idle"] != false,
                heart = HeartView.Dev(native = true, zepp = t("zepp"), gb = t("gb"), scr = o["scr"] as? String, granted = t("synced"), pulling = t("pulling"), said = o["said"] as? String ?: "",
                    strap = o["live"] as? J ?: heart.strap, sync = o["sync"] as? J)) }
    }

    companion object {
        const val SAVE_ERR = "Not saved to the phone yet. It tries again every 30 seconds; free some space if the phone is full."
        val TABS = listOf("today", "food", "recovery", "review", "me")
        private val ALIAS = mapOf("heart" to "recovery", "trend" to "review", "insights" to "review", "train" to "today", "training" to "today", "diary" to "food")
        private val OVER = listOf("sheet", "add", "day", "watch", "page")
        private val RANK = mapOf("press" to 0, "hold" to 0, "detent" to 1, "tick" to 1, "notch" to 2, "swipe" to 2, "inhale" to 2, "exhale" to 2, "ok" to 3, "warn" to 4, "heavy" to 4, "done" to 5)
        private val LOUD = setOf("ok", "done", "warn", "heavy", "connect", "lost", "start", "inhale", "exhale")
        private val OUTCOME = setOf("ok", "done", "warn", "heavy", "inhale", "exhale")
    }
}
