package app.health.core

import app.health.engine.*
import app.health.engine.Model.Companion.fmt
import app.health.engine.Model.Companion.jsStr
import app.health.engine.Model.Companion.plural
import app.health.engine.Model.Companion.qtxt
import app.health.engine.Model.Companion.r1
import kotlin.math.abs
import kotlin.math.max

/**
 * Food, as you use it: the diary, adding, any amount of a food, changing what you logged, your own foods and plates, and
 * a pack by its barcode (view-food.js, scan.js, foods.js). Every add can be taken back; an amount that looks like a slip
 * is asked about; a second tap in the same moment counts once.
 */
@Suppress("UNCHECKED_CAST")
class FoodScreens(private val c: Core) {
    private val S get() = c.S
    private val M get() = c.M
    private var day: String get() = c.day; set(v) { c.day = v }
    private fun J.d(k: String): Double? = this[k] as? Double
    private fun J.n(k: String): Double = this[k] as? Double ?: 0.0
    private fun J.s(k: String): String = this[k] as? String ?: ""
    private fun r2(x: Double) = Math.round(x * 100) / 100.0
    private val meals get() = Ref.get.meals
    internal fun name(m: String) = Ref.get.mealNames[m] ?: m
    private fun low(m: String) = name(m).lowercase()
    private fun mealSeg() = meals.map { it to name(it) }

    // ---------- the diary's own data ----------
    internal fun entries(k: String): List<J> = c.sec("food")[k] as? List<J> ?: emptyList()
    private fun put(k: String, l: List<J>) { if (l.isEmpty()) c.sec("food").remove(k) else c.sec("food")[k] = l }
    private fun edit(k: String, i: Int, f: (MJ) -> Unit) { val l = entries(k); if (i in l.indices) put(k, l.toMutableList().also { it[i] = MJ(l[i]).also(f) }) }
    private val custom get() = c.S["custom"] as? List<J> ?: emptyList()
    private val plates get() = c.S["plates"] as? List<J> ?: emptyList()
    private fun pick(id: String?): J? = M.food(id) ?: entries(day).firstOrNull { it["id"] == id } ?: M.recentFoods().firstOrNull { it["id"] == id }

    // ---------- failsafes ----------
    private class Snap(val k: String, val l: List<J>?)
    private fun snap(k: String = day) = Snap(k, c.sec("food")[k] as? List<J>)
    private fun putBack(s: Snap) { put(s.k, s.l ?: emptyList()); c.save(); c.buzz("tick") }
    /** The meal, and the day when it is not today: a slip onto the wrong day is the common one. */
    private fun whereTo(m: String, k: String = day) = low(m) + if (k == c.today) "" else ", ${Text.weekday(k)}"
    private var held = 0.0
    private fun added(msg: String, s: Snap, kcal: Double, q: Double = 1.0) {
        val ask = kcal > ASK_K || q > ASK_Q; val big = ask || kcal >= BIG
        held = c.nowMs
        if (big) c.buzz("warn")
        c.toast(if (ask) "Is this right? ${fmt(kcal)} kcal${if (q > ASK_Q) " (${qtxt(q)} portions)" else ""} in one entry" else if (big) "$msg · ${fmt(kcal)} kcal in one entry: check the amount" else msg,
            if (big) 7000 else 4500, "Undo") { putBack(s) }
    }
    private var lastTap = "" to 0.0
    private fun twice(key: String): Boolean { val n = c.nowMs; val dup = lastTap.first == key && n - lastTap.second < 700; lastTap = key to n; return dup }

    // ---------- adding ----------
    private var before: Pair<String, Model.Tot>? = null
    internal fun bump(meal: String, f: J?, d: Double) {
        if (f == null) return
        if (before == null) { before = day to M.totals(day); c.ph.after(0, "miles") { milestones() } }
        val l = entries(day).toMutableList(); var i = l.indexOfFirst { it["m"] == meal && it["id"] == f["id"] }
        if (i < 0) {
            if (d <= 0) return
            val e = MJ(); for (k in listOf("id", "n", "u", "k", "p")) e[k] = f[k]
            e["fb"] = f.n("fb"); e["cat"] = f["cat"]; e["m"] = meal; e["q"] = 0.0
            if (f["c"] != null && f["ft"] != null) { e["c"] = f["c"]; e["ft"] = f["ft"] }
            if (f.n("g") != 0.0) e["g"] = f["g"]
            if (f.s("src") != "") e["src"] = f["src"]
            // When it was eaten, for logs made on the day: what meal timing does to sleep is read from these.
            if (day == c.today) e["t"] = c.nowMs
            l.add(e); i = l.size - 1
        }
        val e = MJ(l[i]); e["q"] = r2(e.n("q") + d); l[i] = e
        if (e.n("q") <= 0) l.removeAt(i)
        put(day, l)
        if (d >= 1 && f["cat"] != "quick") { val fr = c.sub("freq", meal); val id = f.s("id"); fr[id] = fr.n(id) + 1 }
        c.buzz("tick"); c.save()
    }
    /** Protein reaching its target, and the day's calories passing theirs: said once, plainly. */
    private fun milestones() {
        val w = before ?: return; before = null
        // The add's own toast carries Undo: what the same add sets off waits its turn.
        if (held != 0.0 && c.nowMs - held < 300) { held = 0.0; before = w; c.ph.after(4600, "miles") { milestones() }; return }
        val T = M.targets(); val b = w.second; val a = M.totals(w.first)
        if (b.p < T.protein && a.p >= T.protein) { c.buzz("done"); c.toast("Protein target reached: ${Math.round(a.p)} of ${jsStr(T.protein)} g", 3200) }
        else if (b.k <= T.kcal && a.k > T.kcal) { c.buzz("warn"); c.toast("${fmt(a.k - T.kcal)} kcal past the target. The weekly average is what counts.", 4200) }
        else if (b.k <= T.kcal * 2.5 && a.k > T.kcal * 2.5) { c.buzz("warn"); c.toast("${fmt(a.k)} kcal on ${if (w.first == c.today) "today" else Text.weekday(w.first)}: more than twice the target. Worth a look for an entry logged twice.", 6000) }
    }

    // ---------- Food, the tab ----------
    internal fun leftTab() { if (c.tab != "food") last = null }
    private var folded = c.ph.call("get", "health.fsum") == "shut"
    private var last: Map<String, Any?>? = null
    private var doneUntil = 0.0; private var doneAs: Map<String, Any?>? = null
    /** Food as the shell draws it, with what is due settling into "done" for a moment once you have done it (flow.js). */
    internal fun diary(): Map<String, Any?> {
        val fr = Front(c.F); val d = LinkedHashMap(fr.food(day, !folded)); val N = fr.dueFood(day)?.plus("day" to day); val was = last; val now = c.nowMs
        if (was != null && !(N != null && N["id"] == was["id"] && N["m"] == was["m"]) && was["day"] == day && now - c.savedAt < 4000 && met(was)) {
            doneAs = was; doneUntil = now + 2600; c.ph.after(2700, "due") {}
        }
        last = N
        if (doneUntil > now) doneAs?.let { x -> d["due"] = linkedMapOf("done" to true, "c" to x["c"], "t" to if (x["id"] == "meal") "${name(x["m"] as String)} logged" else "Protein on track", "undo" to c.canUndo) }
        return d
    }
    /** Food as it stands, for a look from the tab beside it: nothing is taken as seen. */
    internal fun glance(): Map<String, Any?> = Front(c.F).food(day, !folded)
    private fun met(n: Map<String, Any?>) = if (n["id"] == "meal") M.totals(c.today, n["m"] as String).n != 0 else !M.proteinClose().behind
    internal fun swipe(s: String, i: Int, id: String) {
        val k = day; val l = entries(k); val e = l.getOrNull(i) ?: return
        if (id.isNotEmpty() && e["id"] != id) return
        if (s == "fdelrow") {
            put(k, l.filterIndexed { j, _ -> j != i }); c.save()
            c.undoable("${e["n"]} removed") { insert(k, i, e) }
        } else if (s == "fagain") {
            // On a day gone, the same is logged for today: how a breakfast eaten every day is logged.
            val to = if (day < c.today) c.today else day; val m = e.s("m")
            day = to; val sn = snap(to); bump(m, e, e.n("q")); day = k
            c.buzz("ok"); added("${e["n"]} again · ${if (to == k) whereTo(m, to) else "${low(m)}, today"}", sn, e.n("k") * e.n("q"), e.n("q"))
        }
    }
    private fun insert(k: String, i: Int, e: J) { val l = entries(k).toMutableList(); l.add(minOf(i, l.size), e); put(k, l) }
    /** A row pinched to a new portion. */
    internal fun pinch(i: Int, id: String, q: Double) {
        val e = entries(day).getOrNull(i) ?: return; val was = e.n("q")
        if ((id.isNotEmpty() && e["id"] != id) || q !in listOf(0.5, 1.0, 1.5, 2.0) || q == was || q > 20 || e.n("k") * q > 6000) return
        edit(day, i) { it["q"] = q }; c.save(); c.buzz("notch")
        c.toast("${e["n"]} ×${qtxt(q)} · ${fmt(e.n("k") * q)} kcal", 5000, "Undo") { if (entries(day).getOrNull(i)?.get("id") == e["id"]) { edit(day, i) { it["q"] = was }; c.save(); c.buzz("tick") } }
    }

    // ---------- the page to add from ----------
    private var cat = "usual"; private var words = ""; private var next: String? = null; private var find = 0
    private var order: Triple<String, String, List<String>>? = null
    internal fun opened(@Suppress("UNUSED_PARAMETER") m: String) { words = ""; cat = next?.takeIf { it != "find" } ?: "usual"; order = null; if (next == "find") find++; next = null; c.ph.call("foodLists") }
    internal fun query(q: String) { words = q }
    private val adding: String? get() = c.at.takeIf { it.startsWith("add-") }?.let(c::key)

    private fun unitText(f: J): String { val u = f.s("u"); return if (f.n("g") != 0.0 && !GRAMS.containsMatchIn(u)) "$u · about ${Math.round(f.n("g"))} ${if (Regex("glass|cup|ml").containsMatchIn(u)) "ml" else "g"}" else u }
    private fun row(m: String, f: J, mine: Boolean = false): J {
        val e = entries(day).firstOrNull { it["m"] == m && it["id"] == f["id"] }; val id = f.s("id")
        val src = Text.src[f.s("src")]?.let { " · $it" } ?: ""
        return linkedMapOf("kind" to "food", "l" to f["n"], "s" to "${unitText(f)} · ${jsStr(r1(f.n("p")))} g protein$src${if (f["odd"] != null) " · label does not add up: check the pack" else ""}",
            "k" to fmt(f.n("k")), "qty" to (e?.let { qtxt(it.n("q")) } ?: ""), "act" to "q", "d" to linkedMapOf("m" to m, "id" to id, "d" to "1"), "id" to id, "yours" to false, "edit" to if (mine && e == null) 1 else 0, "del" to null)
    }
    private fun head(l: String): J = linkedMapOf("kind" to "head", "l" to l)
    private fun empty(l: String, s: String = "", vararg b: Pair<String, String>): J = linkedMapOf("kind" to "empty", "l" to l, "s" to s, "btns" to b.map { linkedMapOf("l" to it.first, "act" to "cat", "d" to linkedMapOf("c" to it.second)) })
    private fun plate(m: String, i: Int, n: String, items: List<Pair<J, Double>>, own: Boolean): J = linkedMapOf(
        "kind" to "plate", "l" to if (own) "$n yours" else n, "s" to items.joinToString(", ") { (f, q) -> "${qtxt(q)} ${f.s("n").lowercase()}" } +
            " · ${fmt(items.sumOf { (f, q) -> f.n("k") * q })} kcal · ${Math.round(items.sumOf { (f, q) -> f.n("p") * q })} g protein",
        "k" to "", "qty" to "", "act" to if (own) "plate" else "thali", "d" to linkedMapOf("m" to m, "i" to "$i"), "id" to "", "yours" to own, "edit" to 0, "del" to if (own) linkedMapOf("i" to "$i") else null)

    private fun rows(m: String): List<J> {
        val q = words.trim(); val isMine = { f: J -> custom.any { it["id"] == f["id"] } }
        if (q.isNotEmpty()) {
            val own = search(q); val L = c.foods; val packs = L.offSearch(q).filter { p -> custom.none { it["bc"] == p["bc"] } }; val whole = L.wholeSearch(q); val ind = L.indbSearch(q)
            if (own.isEmpty() && packs.isEmpty() && whole.isEmpty() && ind.isEmpty()) return listOf(empty("Nothing called “$q”", "Add it with its numbers, once, and it is yours from then on.", "Quick add" to "quick", "Make it a food" to "mine"))
            return own.map { row(m, it, isMine(it)) } + (if (ind.isEmpty()) ind else listOf(head("Indian recipes · INDB")) + ind.map { row(m, it) }) +
                (if (whole.isEmpty()) whole else listOf(head("More foods · OpenNutrition")) + whole.map { row(m, it) }) + (if (packs.isEmpty()) packs else listOf(head("Packs · Open Food Facts")) + packs.map { row(m, it) })
        }
        return when (cat) {
            "recent" -> M.recentFoods().map { row(m, it) }.ifEmpty { listOf(empty("Foods you log show up here, with the amounts you chose.")) }
            "thali" -> plates.mapIndexed { i, p -> plate(m, i, p.s("n"), (p["items"] as List<J>).map { it to it.n("q") }, true) }
                .ifEmpty { listOf(empty("Save any meal on Today as a plate (the link under it) and it lands here, ready for one tap.")) } +
                Text.thali.mapIndexed { i, (n, parts) -> plate(m, i, n, parts.map { (id, x) -> M.food(id)!! to x }, false) }
            "quick" -> entries(day).filter { it["m"] == m && it["cat"] == "quick" }.map { row(m, it) }
            "mine" -> custom.map { row(m, it, true) }
            "usual" -> {
                // Fixed for as long as you stay on one meal and day, so a row does not move from under your finger.
                val o = order?.takeIf { it.first == m && it.second == day } ?: run { val fr = c.sec("freq")[m] as? J ?: emptyMap()
                    Triple(m, day, (fr.keys.sortedByDescending { fr.n(it) } + (Ref.get.usual[m] ?: emptyList())).distinct().take(16)).also { order = it } }
                o.third.mapNotNull { M.food(it) }.map { row(m, it, isMine(it)) }
            }
            "kirana" -> if (!c.foods.hasPacks) listOf(empty("Opening the pack list…")) else Text.kirana.flatMap { (h, items) ->
                val fs = items.mapNotNull { c.foods.offPortion(it[0] as String, it[1] as String, it[2] as Double) }
                if (fs.isEmpty()) emptyList() else listOf(head(h)) + fs.map { row(m, it) } } + head("Each pack’s own printed panel · Open Food Facts. Any other pack: search its name, or type its barcode.")
            else -> all().filter { it["cat"] == cat }.map { row(m, it, it["cat"] == "mine") }
        }
    }
    private fun all(): List<J> = Foods.library.values + custom

    internal fun addPage(m: String): Map<String, Any?> {
        val t = M.totals(day, m); val T = M.targets(); val a = M.totals(day); val left = T.kcal - a.k; val q = words
        val n = mapOf("recent" to M.recentFoods().size, "thali" to plates.size + Text.thali.size, "mine" to custom.size)
        return linkedMapOf("m" to m, "title" to "Add to ${low(m)}", "sub" to "Food · ${if (day == c.today) "today" else Text.wdShort(day)}", "k" to day, "meals" to mealSeg().map { listOf(it.first, it.second) }, "q" to q, "find" to find,
            "cats" to Text.cats.map { (id, l) -> linkedMapOf("c" to id, "l" to l, "n" to (n[id]?.takeIf { it != 0 }?.toString() ?: ""), "on" to (id == cat && q.isEmpty())) },
            "rows" to rows(m), "form" to if (q.isNotBlank()) null else if (cat == "quick") quickForm(m) else if (cat == "mine") mineForm(m) else null,
            "foot" to linkedMapOf("t" to if (t.n != 0) "${name(m)} · ${fmt(t.k)} kcal · ${Math.round(t.p)} g protein" else "Nothing in ${low(m)} yet",
                "s" to "${fmt(abs(left))} kcal ${if (left < 0) "over" else "left"} today · protein ${Math.round(a.p)}/${jsStr(T.protein)} g", "over" to (left < 0)))
    }
    private fun v(k: String) = c.form[k] ?: ""
    private fun Blocks.field(l: String, k: String, ty: String = "number", init: String = "") = input(l, c.form[k] ?: init, ty) { c.form[k] = it }
    private fun num(s: String, lo: Double, hi: Double) = Store.num(s, lo, hi)

    // The numbers alone: a meal out, anything not in the list.
    private fun quickForm(m: String) = c.drawn("form-quick", "", "") {
        text("Quick add"); text("A meal out, a label you can read, anything not in the list: the numbers alone. Carbs and fat are optional; give both and they count in the day's split.")
        field("What, optional", "k_n", "text"); field("kcal", "k_k"); field("Protein g", "k_p"); field("Carbs g", "k_c"); field("Fat g", "k_ft")
        buttons(Blocks.Btn("Add", "solid") { quick(m) })
    }
    private fun quick(m: String) {
        val k = num(v("k_k"), 1.0, 5000.0); val p = num(v("k_p"), 0.0, 500.0) ?: 0.0; val cb = num(v("k_c"), 0.0, 1000.0); val ft = num(v("k_ft"), 0.0, 500.0)
        if (k == null) { c.buzz("warn"); return c.toast("Enter the calories") }
        val f = MJ().apply { put("id", "q" + jsStr(c.nowMs)); put("n", v("k_n").trim().take(60).ifEmpty { "Quick add" }); put("u", "entry"); put("k", k); put("p", p); put("fb", 0.0); put("cat", "quick"); if (cb != null && ft != null) { put("c", cb); put("ft", ft) } }
        val s = snap(); bump(m, f, 1.0); c.buzz("ok"); added("${fmt(k)} kcal · ${whereTo(m)}", s, k); c.form.clear()
    }
    // Your own food, from its label.
    private var per100 = true; private var bc: String? = null
    private class Own(val g: Double?, val k: Double?, val p: Double, val c: Double?, val ft: Double?, val fb: Double)
    private fun own(): Own {
        val g = num(v("c_g"), 1.0, 5000.0); val x = if (per100) g?.div(100) else 1.0
        fun s(k: String): Double? { val n = num(v(k), 0.0, 5000.0); return if (n == null || x == null) null else Math.round(n * x * 10) / 10.0 }
        return Own(g, s("c_k"), s("c_p") ?: 0.0, s("c_c"), s("c_ft"), s("c_fb") ?: 0.0)
    }
    private fun mineForm(m: String) = c.drawn("form-mine", "", "") {
        text("Add your own")
        bc?.let { p("<b>Barcode $it</b>: the scanner will know this pack once it is saved.") }
        text("Copy the pack's panel exactly as printed. Most Indian labels give values per 100 g: choose that and enter the serving size in grams, and the serving is worked out for you.")
        seg(listOf(false to "Per serving", true to "Per 100 g / ml"), per100) { per100 = it; c.buzz("tick") }
        field("Name", "c_n", "text"); field("Serving, e.g. 1 bar", "c_u", "text"); field("Serving g / ml", "c_g"); field("kcal", "c_k"); field("Protein g", "c_p"); field("Carbs g", "c_c"); field("Fat g", "c_ft"); field("Fibre g", "c_fb")
        val o = own()
        if (o.k != null) {
            val off = M.atwaterOff(food(o)); val bad = off != null && abs(off) > 0.2
            val one = "One serving: ${fmt(o.k)} kcal · ${jsStr(o.p)} g protein${o.c?.let { " · ${jsStr(it)} g carbs" } ?: ""}${o.ft?.let { " · ${jsStr(it)} g fat" } ?: ""}."
            text(if (bad) "$one Its energy and macros disagree by ${Math.round(abs(off!!) * 100)}%: check the numbers against the pack." else one, if (bad) "flag" else "small")
        }
        buttons(Blocks.Btn("Save and add", "solid") { saveOwn(m) })
    }
    private fun food(o: Own): J = linkedMapOf("k" to o.k, "p" to o.p, "c" to o.c, "ft" to o.ft, "fb" to o.fb)
    private fun saveOwn(m: String) {
        val o = own()
        if (per100 && o.g == null) { c.buzz("warn"); return c.toast("Enter the serving size in grams, so the panel per 100 g can be turned into a serving") }
        val f = Store.cleanFood(food(o) + mapOf("id" to "x" + jsStr(c.nowMs), "n" to v("c_n"), "u" to v("c_u").trim().ifEmpty { o.g?.let { "${jsStr(it)} g" } ?: "" }, "g" to o.g, "src" to "mine", "cat" to "mine", "bc" to bc), false)
        if (f == null) { c.buzz("warn"); return c.toast("Name and kcal are needed") }
        if (custom.size >= 300) { c.buzz("warn"); return c.toast("Limit of 300 own foods reached") }
        val s = snap(); S["custom"] = custom + f; bc = null; c.save(); bump(m, f, 1.0); c.buzz("ok"); c.form.clear()
        added("${f["n"]} · ${whereTo(m)}", s, f.n("k"))
    }

    // ---------- finding ----------
    private fun lev(a: String, b: String): Int {
        if (abs(a.length - b.length) > 2) return 9
        var prev = IntArray(b.length + 1) { it }
        for (i in 1..a.length) { val cur = IntArray(b.length + 1); cur[0] = i
            for (j in 1..b.length) cur[j] = minOf(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + if (a[i - 1] == b[j - 1]) 0 else 1); prev = cur }
        return prev[b.length]
    }
    /** Every word must be found, in the name or under another of its names; near-spellings only when little else is. */
    internal fun search(q: String): List<J> {
        val ws = Foods.fnorm(q).split(' ').filter { it.isNotEmpty() }; if (ws.isEmpty()) return emptyList()
        val cats = Text.cats.toMap(); val seen = HashSet<Any?>(); val out = ArrayList<Triple<Double, J, Boolean>>(); val freq = c.sec("freq")
        for (f in all() + M.recentFoods()) {
            if (!seen.add(f["id"])) continue
            val nm = Foods.fnorm(f.s("n")); val toks = nm.split(' '); val hay = "$nm ${Foods.fnorm(cats[f.s("cat")] ?: "")} ${Foods.fnorm(f.s("u"))}"
            var score = 0.0; var fuzzy = false
            for (w in ws) {
                var best = 0.0; var fz = false
                (listOf(w) + (Text.alias[w] ?: emptyList())).forEachIndexed { i, x ->
                    val s = if (nm.startsWith(x)) 4.0 else if (toks.any { it.startsWith(x) }) 3.0 else if (x.length >= 4 && hay.contains(x)) 1.6 else 0.0
                    val near = s == 0.0 && i == 0 && x.length >= 5 && toks.any { t -> t.isNotEmpty() && t[0] == x[0] && (-1..1).minOf { d -> lev(t.take(x.length + d), x) } <= if (x.length >= 8) 2 else 1 }
                    val y = (if (s != 0.0) s else if (near) 1.0 else 0.0) * if (i > 0) 0.7 else 1.0
                    if (y > best) { best = y; fz = s == 0.0 }
                }
                if (best == 0.0) { score = 0.0; break }
                score += best; fuzzy = fuzzy || fz
            }
            if (score != 0.0) out.add(Triple(score + minOf(1.5, Math.log1p(meals.sumOf { m -> (freq[m] as? J)?.d(f.s("id")) ?: 0.0 }) / 3) - nm.length / 300.0, f, fuzzy))
        }
        val exact = out.filter { !it.third }
        return (if (exact.size >= 5) exact else out).sortedByDescending { it.first }.take(60).map { it.second }
    }

    // ---------- any amount ----------
    private fun step(q: Double, d: Int) = if (d > 0) r2(if (q < 1) q + 0.25 else q + 0.5) else r2(if (q <= 1) max(0.25, q - 0.25) else q - 0.5)
    private fun mlOf(f: J) = if (Regex(" ml\\b|glass|cup").containsMatchIn(f.s("u"))) "ml" else "g"
    private val sizes = listOf(0.25, 0.5, 1.0, 1.5, 2.0, 3.0).map { it to qtxt(it) }
    private fun Blocks.amountOf(k: String, f: J, q: Double, set: (Double) -> Unit, weigh: String) {
        amount("${jsStr(q)} × ${f.s("u")}", { set(step(q, -1)); c.buzz("tick") }, { set(step(q, 1)); c.buzz("tick") })
        ruler(k, q, 0.25, 12.0, 0.25, (1..12).map { it.toDouble() to "$it" })
        seg(sizes, q) { set(it); c.buzz("tick") }
        val g = f.n("g"); val u = f.s("u")
        if (g != 0.0) {
            input("$weigh (${mlOf(f)})", jsStr(Model.round(q * g))) { t -> num(t, 1.0, 5000.0)?.let { set((r2(it / g)).coerceIn(0.01, 50.0)) } }
            text("${if (u.firstOrNull()?.isDigit() == true) "" else "one "}$u is ${if (Regex("\\(\\d").containsMatchIn(u)) "" else "about "}${Math.round(g)} ${mlOf(f)}", "small")
        }
    }
    /** What a portion holds, and the food per 100 g when its weight is known. */
    private fun Blocks.sum(e: J, q: Double) {
        val has = e["c"] != null; val k = e.n("k"); val g = e.n("g")
        fun x(f: String) = jsStr(r1(e.n(f) * q))
        fun h(f: String) = jsStr(r1(e.n(f) / g * 100))
        stats(listOf(fmt(k * q) to "kcal", x("p") to "protein", (if (has) x("c") else "–") to "carbs", (if (has) x("ft") else "–") to "fat", x("fb") to "fibre"))
        if (g != 0.0) text("Per 100 ${mlOf(e)}: ${Math.round(k / g * 100)} kcal · ${h("p")} g protein${if (has) " · ${h("c")} g carbs · ${h("ft")} g fat" else ""} · ${h("fb")} g fibre", "small")
        if (k * q >= BIG) text("${fmt(k * q)} kcal in one entry. If that is not a whole meal's worth, check the amount.", "flag")
        val off = M.atwaterOff(e)
        if (off != null && k >= 20 && abs(off) > 0.2) text("The energy and the macros of this food disagree by ${Math.round(abs(off) * 100)}%: one of the numbers is probably mistyped.", "flag")
    }
    private var pq = 1.0; private var pm = "lunch"
    private fun openPortion(id: String, m: String) { pq = 1.0; pm = m; c.open("portion") { portion(id) } }
    private fun portion(id: String): Map<String, Any?>? { val f = pick(id) ?: return null
        return c.drawn("portion-$id", f.s("n"), "${unitText(f)} · ${fmt(f.n("k"))} kcal each", true) {
            amountOf("pq", f, pq, { pq = it }, "Or by weight"); sum(f, pq)
            small("Meal"); seg(mealSeg(), pm) { pm = it; c.buzz("tick") }
            buttons(Blocks.Btn("Add to ${low(pm)}", "solid", wide = true) { val s = snap(); bump(pm, f, pq); c.buzz("ok"); added("${qtxt(pq)} × ${f["n"]} · ${whereTo(pm)}", s, f.n("k") * pq, pq); c.close() })
        } }
    internal fun scrub(k: String, v: Double) {
        if (k == "pq" && c.pop?.kind == "portion") pq = v
        else if (k == "fq" && c.pop?.kind == "fedit") { edit(day, at) { it["q"] = v }; c.save() }
    }

    // ---------- changing what you logged ----------
    private var at = 0; private var numsOpen = false; private var dayOpen = false
    private fun Blocks.numbers(px: String, e: J, first: String, unit: String) {
        fun n(k: String) = (e[k] as? Double)?.let { jsStr(it) } ?: ""
        field("Name", "${px}n", "text", e.s("n")); field(first, "${px}u", "text", e.s("u")); field(unit, "${px}g", init = n("g"))
        field("kcal", "${px}k", init = n("k")); field("Protein g", "${px}p", init = n("p")); field("Carbs g", "${px}c", init = n("c")); field("Fat g", "${px}ft", init = n("ft")); field("Fibre g", "${px}fb", init = n("fb"))
    }
    /** The food as its form has it: its name, portion, weight and numbers, carbs and fat only as a pair. */
    private fun fromForm(px: String, e: J): MJ? {
        fun t(k: String) = c.form["$px$k"] ?: (e[k] as? Double)?.let { jsStr(it) } ?: e[k] as? String ?: ""
        val k = num(t("k"), 0.0, 5000.0) ?: return null; val cb = num(t("c"), 0.0, 1000.0); val ft = num(t("ft"), 0.0, 500.0)
        return MJ(e).apply { put("n", t("n").trim().take(80).ifEmpty { e.s("n") }); put("u", t("u").trim().take(40).ifEmpty { e.s("u") }); put("k", k); put("p", num(t("p"), 0.0, 500.0) ?: 0.0); put("fb", num(t("fb"), 0.0, 200.0) ?: 0.0)
            remove("c"); remove("ft"); remove("g"); if (cb != null && ft != null) { put("c", cb); put("ft", ft) }; num(t("g"), 1.0, 5000.0)?.let { put("g", it) } }
    }
    private fun openEdit(i: Int) { at = i; numsOpen = false; dayOpen = false; c.open("fedit") { editSheet() } }
    private fun editSheet(): Map<String, Any?>? {
        val e = entries(day).getOrNull(at) ?: return null; val u = e.s("u"); val q = e.n("q"); val set = { x: Double -> edit(day, at) { it["q"] = x }; c.save() }
        val src = SRC[e.s("src")]; val ref = Foods.library[e.s("id")]?.get("ref") as? String
        return c.drawn("fedit-$at", e.s("n"), "$u · ${fmt(e.n("k"))} kcal each · ${low(e.s("m"))}", true) {
            amountOf("fq", e, q, set, "Weighed it?"); sum(e, q)
            if (src != null) text("$src${ref?.let { " · $it" } ?: ""}.", "small")
            small("Meal"); seg(mealSeg(), e.s("m")) { m -> edit(day, at) { it["m"] = m }; c.save(); c.buzz("tick") }
            fold("Its numbers, for one $u", numsOpen) { numsOpen = !numsOpen }
            if (numsOpen) { numbers("e_", e, "Portion", "Weighs (${mlOf(e)})"); buttons(Blocks.Btn("Use these numbers", "solid") { useNumbers(e) }) }
            fold("Another day", dayOpen) { dayOpen = !dayOpen }
            if (dayOpen) {
                input("Day", c.form["fday"] ?: day, "date") { c.form["fday"] = it }
                buttons(Blocks.Btn("Move") { toDay(e, c.form["fday"] ?: day, true) }, Blocks.Btn("Copy") { toDay(e, c.form["fday"] ?: day, false) })
                buttons(Blocks.Btn("Copy to the day before", "link") { toDay(e, Days.shift(day, -1), false) }, if (day < c.today) Blocks.Btn("Copy to the day after", "link") { toDay(e, Days.shift(day, 1), false) } else null)
            }
            buttons(Blocks.Btn("Remove", "danger") { val k = day; val i = at; put(k, entries(k).filterIndexed { j, _ -> j != i }); c.save(); c.close(); c.undoable("${e["n"]} removed") { insert(k, i, e) } },
                if (custom.any { it["id"] == e["id"] } || e["cat"] == "mine") null else Blocks.Btn("Save as my food") { keep(e) }, Blocks.Btn("Done", "solid") { c.close() })
        }
    }
    private fun useNumbers(e: J) {
        val nf = fromForm("e_", e); if (nf == null) { c.buzz("warn"); return c.toast("Enter the kcal for one portion") }
        nf["src"] = "mine"; val k = day; val i = at
        // Its own entry from now on: the library food keeps its numbers, and adding that food again starts a new line.
        if (Foods.library.containsKey(e.s("id")) && (nf["k"] != e["k"] || nf["p"] != e["p"] || nf["n"] != e["n"])) nf["id"] = "e" + base36()
        put(k, entries(k).toMutableList().also { it[i] = nf }); c.save(); c.buzz("ok"); c.form.clear()
        c.toast("Numbers changed", 6000, "Undo") { val l = entries(k); if (l.getOrNull(i)?.get("id") == nf["id"]) { put(k, l.toMutableList().also { it[i] = e }); c.save() } }
    }
    private fun base36() = java.lang.Long.toString(c.nowMs.toLong(), 36)
    private fun keep(e: J) {
        if (custom.size >= 300) { c.buzz("warn"); return c.toast("Limit of 300 own foods reached") }
        val f = Store.cleanFood(e + mapOf("id" to "x" + base36(), "cat" to "mine", "src" to "mine"), false) ?: return
        S["custom"] = custom + f; c.save(); c.buzz("ok"); c.toast("${f["n"]} is now under Mine")
    }
    private fun toDay(e: J, to: String, move: Boolean) {
        if (!Regex("\\d{4}-\\d{2}-\\d{2}").matches(to) || to > c.today) { c.buzz("warn"); return c.toast("Choose a day up to today") }
        val k = day; val i = at; if (to == k && move) return
        put(to, entries(to) + MJ(e)); if (move) put(k, entries(k).filterIndexed { j, _ -> j != i })
        c.save(); c.buzz("ok"); c.close()
        c.toast("${if (move) "Moved" else "Copied"} to ${Text.wdShort(to)}", 6000, "Undo") { val l = entries(to); val j = l.lastIndexOf(e); if (j >= 0) put(to, l.filterIndexed { x, _ -> x != j }); if (move) insert(k, i, e); c.save() }
    }
    private fun ownSheet(id: String): Map<String, Any?>? { val f = custom.firstOrNull { it["id"] == id } ?: return null
        return c.drawn("cedit-$id", f.s("n"), "Your food · one serving", true) {
            numbers("m_", f, "Serving", "Weighs (g / ml)"); text("What you have already logged keeps the numbers it was logged with.", "small")
            buttons(Blocks.Btn("Delete", "danger") { drop(id) }, Blocks.Btn("Save", "solid") {
                val nf = fromForm("m_", f)?.let { Store.cleanFood(it, false) }
                if (nf == null) { c.buzz("warn"); c.toast("A food needs its kcal") } else { S["custom"] = custom.map { if (it["id"] == id) nf else it }; c.save(); c.buzz("ok"); c.toast("${nf["n"]} saved"); c.close() } })
        } }
    private fun drop(id: String) {
        val L = custom; val i = L.indexOfFirst { it["id"] == id }; if (i < 0) return; val f = L[i]; val fr = meals.associateWith { (c.sec("freq")[it] as? J)?.get(id) }
        S["custom"] = L.filterIndexed { j, _ -> j != i }; for (m in meals) if (fr[m] != null) c.sub("freq", m).remove(id)
        c.save(); if (c.pop?.kind == "cedit") c.close()
        c.undoable("${f["n"]} removed from your foods") { S["custom"] = custom.toMutableList().also { it.add(minOf(i, it.size), f) }; for ((m, x) in fr) if (x != null) c.sub("freq", m)[id] = x }
    }
    private fun plateSheet(m: String): Map<String, Any?> { val items = entries(day).filter { it["m"] == m }; val t = M.totals(day, m)
        val named = "${name(m)}, ${items.take(2).joinToString(" and ") { it.s("n").split(' ', ',', '/', '(')[0].lowercase() }}"
        return c.drawn("plate-$m", "Save as a plate", "${plural(items.size, "food")} · ${fmt(t.k)} kcal · ${Math.round(t.p)} g protein", true) {
            text(items.joinToString(" · ") { "${qtxt(it.n("q"))} × ${it["n"]}" }); field("Name it", "pl_n", "text", named)
            text("It appears first under Plates when you add food, for any meal, and goes in with one tap.", "small")
            buttons(Blocks.Btn("Cancel") { c.close() }, Blocks.Btn("Save plate", "solid") {
                val n = (c.form["pl_n"] ?: named).trim().take(40)
                if (n.isEmpty()) { c.buzz("warn"); c.toast("Give the plate a name") } else if (plates.size >= 40) { c.buzz("warn"); c.toast("Limit of 40 plates reached: delete one first") }
                else { S["plates"] = listOf(linkedMapOf("n" to n, "items" to items)) + plates; c.save(); c.buzz("ok"); c.toast("$n saved under Plates"); c.close() } })
        } }

    // ---------- a pack by its number ----------
    private var hit: J? = null; private var miss: String? = null; private var code = ""
    internal fun scanPage(k: String): Map<String, Any?> { val m = if (k in meals) k else M.nextMeal(); val f = hit
        return c.drawn("scan-$k", "Pack by barcode", "Food · ${low(m)}") {
            input("Barcode number", c.form["code"] ?: if (f != null || miss != null) code else "", "number", "The number under the bars") { t ->
                val x = t.filter { it.isDigit() }.take(14); c.form["code"] = x; if (x.length in listOf(8, 12, 13) && Foods.eanOK(x) && x != code) look(x) }
            buttons(Blocks.Btn("Look up") { val x = c.form["code"] ?: code; if (Foods.eanOK(x)) look(x) else { c.buzz("warn"); c.toast("That is not a whole barcode: check the digits") } })
            if (f != null) {
                val P = f["per100"] as? J; val unit = f.s("unit").ifEmpty { "g" }
                text("${if (f["cat"] == "pack") "Open Food Facts" else "Your own food"} · ${f["bc"] ?: code}"); small(f.s("n"))
                text("${f.s("pack").let { if (it.isEmpty()) "" else "$it pack · " }}${unitText(f)}")
                if (P != null) { fun x(q: String) = P.d(q)?.let { jsStr(r1(it)) } ?: "–"
                    stats(listOf(x("k") to "kcal", x("p") to "protein g", x("c") to "carbs g", x("ft") to "fat g")); text("per 100 $unit", "small") }
                for ((a, b) in verdict(f)) step(a, b)
                text(fits(f))
                buttons(Blocks.Btn("Another") { again() }, Blocks.Btn("Choose amount", "solid") { openPortion(f.s("id"), m) })
            } else if (miss != null) {
                text(miss!!); small("Not in the list on this phone"); text("Copy its nutrition panel once, and this number finds the pack from then on.")
                buttons(Blocks.Btn("Another") { again() }, Blocks.Btn("Enter its label", "solid") { bc = miss; per100 = true; next = "mine"; miss = null; c.nav("add-$m") })
            } else text("13 digits on most packs, 8 on small ones. It looks up as soon as the number is whole. Searching by name on Add food finds packs too.")
        } }
    private fun look(x: String) {
        code = x
        // A code may come as UPC-A (12 digits) or as the same product's EAN-13 (a leading 0).
        val all = listOfNotNull(x, if (x.length == 12) "0$x" else if (x.length == 13 && x[0] == '0') x.substring(1) else null)
        hit = all.firstNotNullOfOrNull { a -> custom.firstOrNull { it["bc"] == a } } ?: all.firstNotNullOfOrNull { c.foods.offFood("b$it") }
        miss = if (hit == null) x else null; c.buzz(if (hit != null) "ok" else "warn")
    }
    private fun again() { hit = null; miss = null; code = ""; c.form.remove("code"); c.buzz("tick") }
    /** For someone losing fat: how much protein comes with the energy, how dense it is, and how much of it is sugar. */
    private fun verdict(f: J): List<Pair<String, String>> { val P = f["per100"] as? J ?: emptyMap(); val k = P.d("k") ?: 0.0; val out = ArrayList<Pair<String, String>>()
        if (k > 0) {
            val pp = P.n("p") / k * 100
            out.add("${jsStr(r1(pp))} g protein per 100 kcal" to if (pp >= 8) "a high-protein food" else if (pp >= 4) "some protein with the energy" else "little protein for its energy")
            out.add("${fmt(k)} kcal per 100 ${f.s("unit").ifEmpty { "g" }}" to if (k <= 150) "light: a lot of food for the energy" else if (k <= 400) "medium energy density" else "dense: a small amount is a lot of energy")
            P.d("sug")?.let { val sp = it * 4 / k * 100; out.add("${Math.round(sp)}% of its energy from sugars" to if (sp <= 10) "low in sugars" else if (sp <= 25) "moderate sugars" else "mostly sugar") }
        }
        if (f.d("nova") == 4.0) out.add("Ultra-processed (NOVA 4)" to "made mostly from refined ingredients and additives")
        return out }
    private fun fits(f: J): String { val T = M.targets(); val t = M.totals(day); val left = T.kcal - t.k; val pl = T.protein - t.p; val k = f.n("k"); if (k <= 0) return ""
        return "One ${f.s("u").removePrefix("1 ")}: ${fmt(k)} kcal${if (left > 0) ", ${Math.round(k / left * 100)}% of the ${fmt(left)} left today" else ", and the day is already over target"}${if (pl > 0 && f.n("p") != 0.0) " · ${Math.round(f.n("p") / pl * 100)}% of the protein to go" else ""}." }

    // ---------- taps ----------
    /** Does what a tap on Food or on adding asks; false when it is not one of these. */
    internal fun act(a: String, d: Map<String, String>): Boolean {
        val m = d["m"] ?: ""; val i = d["i"]?.toIntOrNull() ?: -1
        when (a) {
            "q" -> { val f = pick(d["id"]); val n = d["d"]?.toDoubleOrNull() ?: return true; val was = entries(day).any { it["m"] == m && it["id"] == d["id"] }; val inAdd = adding != null
                // From the diary, a chip pressed twice in a moment is one press; in the add list + and − repeat on purpose.
                if (f == null || (!inAdd && n > 0 && twice("$day|$m|${d["id"]}"))) return true
                val s = snap(); bump(m, f, n); if (!inAdd && n > 0 && !was) added("${f["n"]} · ${whereTo(m)}", s, f.n("k") * n, n) }
            "portionof" -> if (d["id"] != null && m.isNotEmpty()) openPortion(d["id"]!!, m)
            "thali" -> { val (n, parts) = Text.thali.getOrNull(i) ?: return true; addAll(m, n, parts.map { M.food(it.first)!! to it.second }) }
            "plate" -> { val p = plates.getOrNull(i) ?: return true; addAll(m, p.s("n"), (p["items"] as List<J>).map { it to it.n("q") }) }
            "delplate" -> { val p = plates.getOrNull(i) ?: return true; S["plates"] = plates.filterIndexed { j, _ -> j != i }; c.save(); c.undoable("${p["n"]} deleted") { S["plates"] = plates.toMutableList().also { it.add(minOf(i, it.size), p) } } }
            "cat" -> { val was = words.trim(); cat = d["c"] ?: "usual"; words = ""; c.form.clear(); if (cat == "quick" && was.isNotEmpty()) c.form["k_n"] = was; if (cat == "mine" && was.isNotEmpty()) c.form["c_n"] = was; c.buzz("tick") }
            "qclear" -> { words = ""; c.buzz("tick") }
            "addmeal" -> { val v = d["v"] ?: ""; if (v in meals && adding != null && v != adding) { c.buzz("tick"); c.replace("add-$v") } }
            "addto" -> { day = d["k"] ?: c.today; next = d["c"]; if (m in meals) c.nav("add-$m") }
            "scango" -> { day = d["k"] ?: c.today; hit = null; miss = null; code = ""; c.nav("scan-${m.ifEmpty { M.nextMeal() }}"); c.ph.call("foodLists") }
            "copy" -> copyFoods(entries(Days.shift(day, -1)).filter { it["m"] == m }, "copied from yesterday")
            "copyusual" -> copyFoods(M.usualMeal(m, day)?.items.orEmpty(), "logged for ${low(m)}")
            "copyday" -> { val y = Days.shift(day, -1); val k = day; val add = entries(y); if (entries(k).isNotEmpty() || add.isEmpty()) return true
                put(k, add.map { MJ(it) }); c.save(); c.done("${plural(add.size, "food")} copied from yesterday") { if (entries(k) == add) put(k, emptyList()) } }
            "gday" -> { val k = d["k"] ?: return true; if (k > c.today) return true; if (k != day) c.buzz("tick"); day = k; if (c.at != "food") c.nav("food") }
            "day" -> { val k = Days.shift(day, d["d"]?.toDoubleOrNull()?.toInt() ?: 0); day = minOf(k, c.today); c.buzz("tick") }
            "today" -> { day = c.today; c.buzz("tick") }
            "full" -> { val k = day; val was = c.sec("full")[k]; val on = !M.isComplete(k); val T = M.targets(); val kc = M.totals(k).k; c.sec("full")[k] = on; c.save(); c.buzz("tick")
                // A day marked complete teaches the burn model what you eat: one with too little in it teaches it wrong.
                if (on && kc < T.kcal * 0.5) { c.buzz("warn"); c.toast("Only ${fmt(kc)} kcal logged. Marked complete, it would teach your burn that you eat this little.", 7000, "Undo") { if (was == null) c.sec("full").remove(k) else c.sec("full")[k] = was; c.save() } } }
            "skip" -> { if (m !in Model.MAIN_MEALS) return true; val L = c.sec("skip")[day] as? List<String> ?: emptyList(); val n = if (m in L) L - m else L + m; if (n.isEmpty()) c.sec("skip").remove(day) else c.sec("skip")[day] = n; c.save(); c.buzz("tick") }
            "fsumtog" -> { folded = !folded; c.ph.call("put", "health.fsum", if (folded) "shut" else "open"); c.buzz("tick") }
            "fedit" -> if (i in entries(day).indices) openEdit(i)
            "cedit" -> d["id"]?.let { id -> c.open("cedit") { ownSheet(id) } }
            "delcustom" -> d["id"]?.let(::drop)
            "psaveopen" -> c.open("plate") { plateSheet(m) }
            else -> return false
        }
        return true
    }
    /** Foods logged once more on the day shown, with Undo. */
    private fun copyFoods(items: List<J>, words: String) {
        if (items.isEmpty()) return
        val k = day; val add = items.map { x -> MJ(x).also { it.remove("t"); if (k == c.today) it["t"] = c.nowMs } }
        put(k, entries(k) + add); c.save(); c.buzz("ok")
        c.toast("${plural(add.size, "food")} $words", 5000, "Undo") { val left = entries(k).toMutableList(); for (x in add) left.lastIndexOf(x).let { if (it >= 0) left.removeAt(it) }; put(k, left); c.save() }
    }
    private fun addAll(m: String, n: String, parts: List<Pair<J, Double>>) { val s = snap(); val b = M.totals(day).k; for ((f, q) in parts) bump(m, f, q); c.buzz("ok"); added("$n · ${whereTo(m)}", s, M.totals(day).k - b) }

    companion object {
        private const val BIG = 1500.0; private const val ASK_K = 2500.0; private const val ASK_Q = 6.0
        private val GRAMS = Regex("\\d\\s*(g|ml)\\b")
        private val SRC = mapOf("label" to "From the pack’s nutrition panel", "brand" to "Energy and protein as the maker states them; carbs and fat are not published",
            "derived" to "The maker’s energy, protein and fat; carbs are the energy left over", "ifct" to "Indian Food Composition Tables 2017 (ICMR-NIN)", "usda" to "USDA FoodData Central",
            "recipe" to "Estimate from typical home recipes: oil and portion move it by about a fifth", "mine" to "Your own numbers")
    }
}
