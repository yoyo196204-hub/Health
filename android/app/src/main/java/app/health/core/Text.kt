package app.health.core

import app.health.engine.Handover
import app.health.engine.J

/** The state and the screens as JSON text: numbers as the web engine writes them (no ".0"), nothing that is not a number. */
object JsonText {
    fun write(v: Any?): String = StringBuilder(1 shl 12).also { put(it, v) }.toString()
    private fun put(b: StringBuilder, v: Any?) {
        when (v) {
            null -> b.append("null")
            is String -> str(b, v)
            is Boolean -> b.append(v)
            is Double -> num(b, v)
            is Float -> num(b, v.toDouble())
            is Number -> b.append(v)
            is Map<*, *> -> { b.append('{'); var first = true; for ((k, x) in v) { if (!first) b.append(','); first = false; str(b, k as String); b.append(':'); put(b, x) }; b.append('}') }
            is Pair<*, *> -> { b.append('['); put(b, v.first); b.append(','); put(b, v.second); b.append(']') }
            is Iterable<*> -> { b.append('['); var first = true; for (x in v) { if (!first) b.append(','); first = false; put(b, x) }; b.append(']') }
            else -> str(b, v.toString())
        }
    }
    private fun num(b: StringBuilder, d: Double) {
        if (d.isNaN() || d.isInfinite()) b.append("null")
        else if (d == Math.rint(d) && Math.abs(d) < 1e15) b.append(d.toLong())
        else b.append(d)
    }
    private fun str(b: StringBuilder, s: String) {
        if (s.none { it < ' ' || it == '"' || it == '\\' }) { b.append('"').append(s).append('"'); return }
        b.append(Handover.quote(s))
    }
}

/** Words set as runs of plain, bold and italic, from the small HTML the evidence and the settings are written in. */
object Runs {
    private val BIT = Regex("</?[bi]>|<br\\s*/?>|<a [^>]*>.*?</a>|<[^>]+>", RegexOption.IGNORE_CASE)
    private val GAP = Regex("<br\\s*/?>\\s*<br\\s*/?>", RegexOption.IGNORE_CASE)
    private val HREF = Regex("href=\"([^\"]*)\"[^>]*>(.*?)</a>")
    private fun plain(s: String) = s.replace("&nbsp;", " ").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")

    /** One paragraph's runs. Links are left out: they are drawn after it. */
    fun of(html: String): List<List<String>> {
        val out = ArrayList<Array<String>>(); var b = 0; var i = 0; var at = 0
        fun add(t: String) {
            val x = plain(t).replace(Regex("[ \\t]+"), " "); if (x.isEmpty()) return
            val k = if (b > 0) "b" else if (i > 0) "i" else ""
            if (out.isNotEmpty() && out.last()[1] == k) out.last()[0] += x else out.add(arrayOf(x, k))
        }
        for (m in BIT.findAll(html)) {
            add(html.substring(at, m.range.first)); at = m.range.last + 1
            val t = m.value.lowercase()
            when {
                t == "<b>" -> b++; t == "</b>" -> b = maxOf(0, b - 1); t == "<i>" -> i++; t == "</i>" -> i = maxOf(0, i - 1)
                t.startsWith("<br") -> add("\n")
            }
        }
        add(html.substring(at))
        if (out.isNotEmpty()) { out[0][0] = out[0][0].trimStart(); out.last()[0] = out.last()[0].trimEnd() }
        return out.filter { it[0].isNotEmpty() }.map { it.toList() }
    }
    /** An evidence sheet's explanation: its paragraphs, each as runs, links kept as their words (native.js shellWhyRuns). */
    fun paragraphs(html: String): List<List<List<String>>> = html.split(GAP).map { para ->
        val runs = ArrayList<Array<String>>(); var b = 0; var i = 0; var at = 0; val s = para.replace(Regex("<br\\s*/?>", RegexOption.IGNORE_CASE), "\n")
        fun add(t: String) { val x = plain(t.replace(Regex("<[^>]+>"), "")).replace(Regex("[ \\t]+"), " "); if (x.isNotEmpty()) runs.add(arrayOf(x, if (b > 0) "b" else if (i > 0) "i" else "")) }
        for (m in Regex("</?[bi]>", RegexOption.IGNORE_CASE).findAll(s)) {
            add(s.substring(at, m.range.first)); at = m.range.last + 1
            when (m.value.lowercase()) { "<b>" -> b++; "</b>" -> b = maxOf(0, b - 1); "<i>" -> i++; else -> i = maxOf(0, i - 1) }
        }
        add(s.substring(at))
        if (runs.isNotEmpty()) { runs[0][0] = runs[0][0].trimStart(); runs.last()[0] = runs.last()[0].trimEnd() }
        runs.filter { it[0].isNotEmpty() }.map { it.toList() }
    }.filter { it.isNotEmpty() }
    /** The links in a paragraph: their words and where they go. */
    fun links(html: String): List<Pair<String, String>> = HREF.findAll(html).map { it.groupValues[2] to it.groupValues[1] }.toList()
}

/** The words and controls of a page or a sheet, in the order they are drawn (Page.kt). What a control does stays here, by its place. */
class Blocks(private val go: (String) -> Unit) {
    val out = ArrayList<J>()
    val acts = ArrayList<(String) -> Unit>()
    private fun tap(f: (String) -> Unit): Int { acts.add(f); return acts.size - 1 }
    private fun add(vararg p: Pair<String, Any?>) { out.add(linkedMapOf(*p)) }
    private fun link(l: String, href: String) = linkedMapOf("l" to l, "i" to tap { go(href) })

    /** A section's heading, with its evidence link. */
    fun head(l: String, why: String? = null, whyL: String = "Why") { add("t" to "h", "l" to l, *(if (why != null) arrayOf("why" to link(whyL, "#why-$why")) else emptyArray())) }
    fun big(l: String) = add("t" to "h", "l" to l, "big" to true)
    fun small(l: String) = add("t" to "h", "l" to l, "sm" to true)
    /** A paragraph from its small HTML; kind "" , "small" or "flag". */
    fun p(html: String, k: String = "") {
        val r = Runs.of(html); val a = Runs.links(html).map { (l, h) -> link(l, h) }
        if (r.isNotEmpty() || a.isNotEmpty()) add("t" to "p", "k" to k, "r" to r, "a" to a)
    }
    /** A paragraph of plain words, whatever is in them. */
    fun text(s: String, k: String = "") { if (s.isNotBlank()) add("t" to "p", "k" to k, "r" to listOf(listOf(s.trim(), "")), "a" to emptyList<Any>()) }
    fun <T> seg(items: List<Pair<T, String>>, cur: T?, f: (T) -> Unit) = add("t" to "seg", "o" to items.map { (v, l) -> linkedMapOf("l" to l, "on" to (v == cur), "i" to tap { f(v) }) })
    fun table(vararg r: List<String>) = add("t" to "tb", "r" to r.toList())
    fun row(l: String, s: String, on: Boolean = false, radio: Boolean = false, tag: String? = null, f: () -> Unit) =
        out.add(linkedMapOf<String, Any?>("t" to "row", "l" to l, "s" to s).apply { if (on) put("on", true); if (radio) put("radio", true); if (tag != null) put("tg", listOf(listOf(tag, ""))); put("i", tap { f() }) })
    /** A row that only says something, with its own buttons if it has any. */
    fun step(l: String, s: String = "", vararg b: Btn) =
        out.add(linkedMapOf<String, Any?>("t" to "row", "l" to l, "s" to s).apply { if (b.isNotEmpty()) put("b", b.map(::btn)) })
    private fun btn(x: Btn) = linkedMapOf<String, Any?>("l" to x.l, "k" to x.k, "i" to tap { x.f() }).apply { if (x.off) put("off", true); if (x.wide) put("w", true) }
    fun toggle(l: String, s: String, on: Boolean, f: () -> Unit) = add("t" to "tog", "l" to l, "s" to s, "on" to on, "i" to tap { f() })
    class Btn(val l: String, val k: String = "ghost", val off: Boolean = false, val wide: Boolean = false, val f: () -> Unit)
    fun buttons(vararg b: Btn?) { val L = b.filterNotNull(); if (L.isNotEmpty()) add("t" to "btns", "b" to L.map(::btn)) }
    fun input(l: String, v: String, ty: String = "number", ph: String = "", f: (String) -> Unit) = add("t" to "in", "l" to l, "i" to tap(f), "v" to v, "ty" to ty, "ph" to ph)
    fun select(l: String, v: String, o: List<Pair<String, String>>, f: (String) -> Unit) = add("t" to "sel", "l" to l, "i" to tap(f), "v" to v, "o" to o.map { listOf(it.first, it.second) })
    fun amount(v: String, down: () -> Unit, up: () -> Unit) = add("t" to "amt", "v" to v, "dn" to tap { down() }, "up" to tap { up() }, "l" to "")
    fun ruler(k: String, v: Double, min: Double, max: Double, step: Double, labels: List<Pair<Double, String>>) =
        add("t" to "rul", "k" to k, "v" to v, "min" to min, "max" to max, "step" to step, "lab" to labels.map { listOf(it.first, it.second) })
    fun stats(s: List<Pair<String, String>>) = add("t" to "st", "s" to s.map { listOf(it.first, it.second) })
    /** One large figure with what it is, how sure it is, and what it rests on. */
    fun kpi(v: String, l: String, sure: Any? = null, note: String = "") = add("t" to "kpi", "v" to v, "l" to l, "sure" to sure, "s" to note)
    fun chart(m: Map<String, Any?>, h: Int = 130) = add("t" to "ch", "h" to h, "ch" to m)
    /** What a chart's marks are: "dot", "line", "band", "bar" or "goal", each with its words. */
    fun legend(c: String, vararg k: Pair<String, String>) = add("t" to "lg", "c" to c, "it" to k.map { listOf(it.first, it.second) })
    /** A bar for each weekday: its letter, its figure, how tall (0 to 1), and whether it is the weekend. */
    fun weekBars(c: String, rows: List<List<Any?>>) = add("t" to "wb", "c" to c, "r" to rows)
    /** The one before and the one after, either side of what is shown. */
    fun pager(l: String, back: () -> Unit, on: (() -> Unit)?) = add("t" to "pg", "l" to l, "dn" to tap { back() }, "up" to on?.let { f -> tap { f() } })
    fun tile(href: String, l: String, v: String, u: String, chg: String, cls: String, muted: Boolean): J = linkedMapOf("l" to l, "v" to v, "u" to u, "chg" to chg, "cls" to cls, "muted" to muted, "i" to tap { go(href) })
    fun tiles(t: List<J>) = add("t" to "ti", "s" to t)
    /** A day each: 1 done, 0 not, -1 not known, 2 still to come. */
    fun dots(d: List<Int>, l: String) = add("t" to "dot", "d" to d, "l" to l)
    /** Bean with a petal for each thing logged on most days, and what it says. */
    fun bean(l: String, s: String, n: Int) = add("t" to "bean", "l" to l, "s" to s, "n" to n)
    /** The one thing on a page to act on, lit. */
    fun lead(e: String, l: String) = add("t" to "lead", "e" to e, "l" to l)
    /** An effect with its 95% interval against zero. */
    fun forest(lo: Double, hi: Double, at: Double, tone: String) = add("t" to "fo", "lo" to lo, "hi" to hi, "at" to at, "c" to tone)
    /** One finding: what was looked at, the verdict, the effect in words and drawn, and how to test it. */
    fun finding(l: String, tag: String, tone: String, html: String, lo: Double, hi: Double, at: Double, test: String) =
        add("t" to "fi", "l" to l, "tag" to tag, "c" to tone, "r" to Runs.of(html), "lo" to lo, "hi" to hi, "at" to at, "s" to test)
    /** A row that opens something: its name, a line under it, a figure at its end, and a dot in its tone. With [gone], a swipe left deletes it. */
    fun link(href: String, l: String, s: String = "", v: String = "", u: String = "", tone: String = "", z: List<Double>? = null, gone: (() -> Unit)? = null, f: () -> Unit = { go(href) }) =
        add("t" to "lk", "l" to l, "s" to s, "v" to v, "u" to u, "c" to tone, "z" to z, "i" to tap { f() }, "x" to gone?.let { g -> tap { g() } })
    /** A muscle on the body's outline: its shapes, how much it was trained (−1: never coloured), and what a tap does. */
    class Muscle(val p: List<List<List<Double>>>, val lv: Int, val on: Boolean, val dim: Boolean, val f: (() -> Unit)?)
    fun body(sides: List<Pair<String, List<Muscle>>>) { val at = HashMap<Any, Int>()
        add("t" to "bm", "ch" to sides.map { (l, m) -> linkedMapOf("l" to l, "m" to m.map { x -> linkedMapOf("p" to x.p, "lv" to x.lv, "on" to x.on, "dim" to x.dim, "i" to x.f?.let { f -> at.getOrPut(x) { tap { f() } } }) }) }) }
    /** Drawings, side by side, with words down their left edge. */
    fun pics(vararg p: Pic, side: List<String> = emptyList()) = add("t" to "pc", "ch" to p.map { it.json() }, "side" to side)
    /** Shares of a whole as one bar, each in its colour. */
    fun share(s: List<Pair<Double, String>>) = add("t" to "sb", "ch" to s.filter { it.first > 0 }.map { listOf(it.first, it.second) })
    /** What the colours above mean. */
    fun marks(vararg m: Pair<String, String>) = add("t" to "mk", "m" to m.map { linkedMapOf("c" to it.first, "l" to it.second) })
    /** The words under a drawing's left edge, middle and right edge. */
    fun ends(w: List<String>) = add("t" to "en", "w" to w)
    /** How far along something is, 0 to 1. */
    fun bar(f: Double, c: String) = add("t" to "mt", "ch" to f.coerceIn(0.0, 1.0), "c" to c)
    fun meter(l: String, v: String, f: Double, c: String) = add("t" to "mt", "l" to l, "v" to v, "ch" to f.coerceIn(0.0, 1.0), "c" to c)
    /** Two figures side by side, each against its aim. */
    fun meters(l1: String, v1: List<String>, f1: Double, c1: String, l2: String, v2: List<String>, f2: Double, c2: String) =
        add("t" to "m2", "a" to linkedMapOf("l" to l1, "v" to v1[0], "u" to v1[1], "ch" to f1.coerceIn(0.0, 1.0), "c" to c1), "b" to linkedMapOf("l" to l2, "v" to v2[0], "u" to v2[1], "ch" to f2.coerceIn(0.0, 1.0), "c" to c2))
    /** The last 7 days: a letter each, what was done, whether it is today, and what a tap opens. */
    fun week(d: List<Pair<Triple<String, String, Boolean>, (() -> Unit)?>>) = add("t" to "wk", "r" to d.map { (x, f) -> linkedMapOf("l" to x.first, "v" to x.second, "now" to x.third, "i" to f?.let { tap { it() } }) })
    /** A lift, its line over time and how far it has moved. */
    fun spark(l: String, s: String, v: String, c: String, pts: List<Double>) = add("t" to "sk", "l" to l, "s" to s, "v" to v, "c" to c, "ch" to pts)
    /** A row that a swipe takes away. */
    fun gone(l: String, s: String, f: () -> Unit) = add("t" to "gn", "l" to l, "s" to s, "i" to tap { f() })
    fun fold(l: String, open: Boolean, s: String = "", f: () -> Unit) = add("t" to "det", "l" to l, *(if (s.isEmpty()) emptyArray() else arrayOf<Pair<String, Any?>>("s" to s)), "open" to open, "i" to tap { f() })

    /** A name for what is shown, unchanged by what is typed, so a tap finds the control that was seen. */
    fun sig(key: String): String {
        val bare = out.map { b -> if (b["t"] == "in" || b["t"] == "sel") b - "v" else b }
        return Integer.toUnsignedString((key + JsonText.write(bare)).hashCode(), 36)
    }
}

/** A small drawing in its own units, its colours by name (Look.kt named), for the phone to draw (PageParts.kt). */
class Pic(val w: Double, val h: Double, val label: String, private val fit: Boolean = false) {
    private val s = ArrayList<J>()
    private fun n(x: Double) = Math.round(x * 10) / 10.0
    fun path(p: List<Pair<Double, Double>?>, c: String, w: Double, o: Double = 1.0) {
        val b = StringBuilder(); var pen = false
        for (x in p) { if (x == null) { pen = false; continue }; b.append(if (pen) 'L' else 'M').append(n(x.first)).append(',').append(n(x.second)); pen = true }
        s.add(linkedMapOf("d" to b.toString(), "s" to c, "w" to w, "o" to o))
    }
    fun line(x1: Double, y1: Double, x2: Double, y2: Double, c: String, w: Double, dash: Boolean = false) { s.add(linkedMapOf("d" to "M${n(x1)},${n(y1)}L${n(x2)},${n(y2)}", "s" to c, "w" to w, "dash" to dash)) }
    fun rect(x: Double, y: Double, w: Double, h: Double, c: String, o: Double = 1.0) { s.add(linkedMapOf("d" to "M${n(x)},${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z", "f" to c, "o" to o)) }
    fun dot(x: Double, y: Double, r: Double, c: String, o: Double = 1.0) { s.add(linkedMapOf("d" to "M${n(x - r)},${n(y)}a$r,$r 0 1,0 ${2 * r},0a$r,$r 0 1,0 ${-2 * r},0Z", "f" to c, "o" to o)) }
    fun text(t: String, x: Double, y: Double, an: String) { s.add(linkedMapOf("tx" to t, "x" to n(x), "y" to n(y), "an" to an, "f" to "faint", "fs" to 9)) }
    fun json(): J = linkedMapOf("w" to w, "h" to h, "l" to label, "fit" to fit, "s" to s)
}
