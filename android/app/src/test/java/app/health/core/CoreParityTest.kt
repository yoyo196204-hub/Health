package app.health.core

import app.health.engine.*
import org.junit.Assert.assertEquals
import org.junit.Assert.fail
import org.junit.Test
import java.time.Duration
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.zip.GZIPInputStream

/**
 * The core answers every tap as the web app does. test/record.js walks the web app through taps and typed values and
 * writes down what it showed, said and changed at each step; here the same steps go to the core, with no page and no
 * phone, and every screen, toast and change to the data must be the same. After changing one of these screens in the web
 * app, record again: node test/record.js.
 */
@Suppress("UNCHECKED_CAST")
class CoreParityTest {
    private class Fake(var t: ZonedDateTime) : Phone {
        var msg: J = emptyMap(); var toast: J? = null; val asked = ArrayList<String>()
        private class Due(val at: ZonedDateTime, val key: String, val fn: () -> Unit)
        private val due = ArrayList<Due>()
        override fun now() = t
        override fun call(name: String, vararg a: Any?): Any? { asked.add(name); return when (name) { "still" -> true; "sound" -> "8 of 15"; "updAutoOn", "batteryFree", "remindAllowed" -> true; else -> null } }
        override fun show(msg: Map<String, Any?>) { this.msg = msg }
        override fun toast(msg: String, ms: Long, label: String) { toast = linkedMapOf("msg" to msg, "ms" to ms.toDouble(), "label" to label) }
        override fun after(ms: Long, key: String, fn: () -> Unit) { due.removeAll { it.key == key }; due.add(Due(t.plus(Duration.ofMillis(ms)), key, fn)) }
        override fun write(text: String, seq: Long) { wrote = text }
        var wrote: String? = null
        override fun web(event: String, data: Map<String, Any?>) { asked.add("web:$event:${data["act"] ?: data["hash"] ?: ""}") }
        fun run(ms: Long, core: Core) { val end = t.plus(Duration.ofMillis(ms))
            while (true) { val d = due.filter { it.at <= end }.minByOrNull { it.at } ?: break; due.remove(d); if (d.at > t) t = d.at; core.later(d.fn) }
            t = end }
    }

    /** A control by its label, the way a finger finds it (record.js __find). */
    private fun find(m: J, label: String, n: Int): Pair<String, Int>? {
        val hits = ArrayList<Pair<String, Int>>(); val sheet = (m["sheet"] as? J)?.takeIf { it["blocks"] != null }
        for (p in listOfNotNull(sheet, m["page"] as? J, (m["add"] as? J)?.get("form") as? J, (m["insights"] as? J)?.get("page") as? J, (m["heart"] as? J)?.get("cardio") as? J)) for (b in p["blocks"] as List<J>) {
            fun hit(l: Any?, i: Any?) { if (l == label && i != null) hits.add((p["sig"] as String) to (i as Number).toInt()) }
            when (b["t"]) {
                "btns" -> (b["b"] as List<J>).forEach { hit(it["l"], it["i"]) }; "seg" -> (b["o"] as List<J>).forEach { hit(it["l"], it["i"]) }
                "row", "tog", "det", "in", "sel" -> hit(b["l"], b["i"]); "amt" -> { hit("−", b["dn"]); hit("+", b["up"]) }
                "h" -> (b["why"] as? J)?.let { hit(it["l"], it["i"]) }
            }
            (b["a"] as? List<J>)?.forEach { hit(it["l"], it["i"]) }
        }
        return hits.getOrNull(n)
    }

    // An id made from the moment it was made differs by the milliseconds between two runs.
    private val stamped = Regex("^([qxe])(\\d{13}|[a-z0-9]{8})$")
    private val off = setOf("i", "x", "dn", "up", "sig", "phone", "youDue")
    private fun diff(at: String, want: Any?, got: Any?, out: MutableList<String>) {
        when {
            // After an undo the page still offered Undo on the done card, with nothing left to undo.
            at.endsWith(".due.undo") -> {}
            // A ruler keeps its own place while a finger is on it: the page sends the value again only once it is drawn anew.
            want is Map<*, *> && got is Map<*, *> && want["t"] == "rul" -> diff("$at.k", want["k"], got["k"], out)
            // The page lost a pack's protein, carbs and fat on the way to the phone's screen and set the rest as single lines; here they
            // are one row of figures. Every other word must be the same.
            want is Map<*, *> && got is Map<*, *> && (want["key"] as? String)?.startsWith("scan-") == true -> { val a = words(want); val b = words(got); for (n in 0 until maxOf(a.size, b.size)) if (a.getOrNull(n) != b.getOrNull(n)) { out.add("$at: ${a.getOrNull(n)}  <>  ${b.getOrNull(n)}"); break } }
            want is Map<*, *> && got is Map<*, *> -> for (k in want.keys + got.keys) if (k !in off && !(k == "t" && want[k] is Double && (want[k] as Double) > 1e12)) diff("$at.$k", want[k], got[k], out)
            // The same with the barcode note on the form: only its first words came through.
            want is List<*> && (want.firstOrNull() as? List<*>)?.firstOrNull() == "Barcode 4006381333931" -> if ((((got as? List<*>)?.firstOrNull() as? List<*>)?.firstOrNull()) != "Barcode 4006381333931") out.add("$at: ${JsonText.write(got)}")
            want is List<*> && got is List<*> -> { if (want.size != got.size) out.add("$at: ${want.size} against ${got.size}: ${JsonText.write(want).take(260)}  <>  ${JsonText.write(got).take(260)}"); for (i in 0 until minOf(want.size, got.size)) diff("$at[$i]", want[i], got[i], out) }
            // A moment the clock was read at (ms since 1970) differs by how fast the two runs went: the same within 5 seconds.
            want is Double && got is Double && want > 1e12 && got > 1e12 && kotlin.math.abs(want - got) <= 5000 -> {}
            // The order a sum is taken in moves the last digits (ParityTest allows the same).
            want is Double && got is Double && kotlin.math.abs(want - got) <= 1e-9 * maxOf(1.0, kotlin.math.abs(want)) -> {}
            want is String && got is String && stamped.matches(want) && stamped.matches(got) -> if (want[0] != got[0]) out.add("$at: $want against $got")
            else -> if (want != got && !((want == null || want == false) && (got == null || got == false))) out.add("$at: ${JsonText.write(want).take(200)}  <>  ${JsonText.write(got).take(200)}")
        }
    }
    private fun words(p: Map<*, *>): List<Any?> = listOf(p["title"], p["eyebrow"]) + (p["blocks"] as List<J>).flatMap { b -> when (b["t"]) {
        "p" -> (b["r"] as List<List<Any?>>).map { (it[0] as String).trim() }.filter { it !in setOf("504", "kcal", "g", "protein", "carbs", "fat") }; "st" -> emptyList(); "btns" -> (b["b"] as List<J>).map { it["l"] }; "row" -> listOf(b["l"], b["s"]); else -> listOf(b["l"], b["v"]) } }
    private val dropped = setOf("›", "‹", "×", "+", "−")
    private fun tok(s: String) = s.lowercase().replace("%", " %").split(Regex("[\\s›(),;:/]+")).map { it.trim('.', '–', '·', '’', '/') }.filter { it.isNotEmpty() }
    /** Every word in a drawn page, whatever block it is in; how a block is drawn and what a tap does stay out. */
    private fun tokens(v: Any?, k: String = ""): List<String> = when (v) {
        is String -> if (k in setOf("t", "k", "c", "cls", "sig", "key", "ty", "kind", "icon")) emptyList() else tok(v)
        is Map<*, *> -> v.entries.filter { it.key !in setOf("ch", "sure") }.flatMap { (n, x) -> tokens(x, n as String) }
        is List<*> -> v.flatMap { tokens(it) }; else -> emptyList() }
    private fun norm(v: Any?): Any? = Json.parse(JsonText.write(v))
    private fun keys(v: Any?): Any? = when (v) { is Map<*, *> -> v.entries.associate { (k, x) -> (if (stamped.matches(k as String)) k.take(1) + "*" else k) to keys(x) }; is List<*> -> v.map(::keys); else -> v }

    private fun replay(name: String) {
        val R = Json.parse(GZIPInputStream(javaClass.getResourceAsStream("/core/$name.json.gz")!!).bufferedReader().use { it.readText() }) as J; val steps = R["steps"] as List<J>
        val ph = Fake(OffsetDateTime.parse(R["now"] as String).atZoneSameInstant(ZoneId.of("Asia/Kolkata")).plusSeconds(1)); val core = Core(ph, JsonText.write(R["state"]))
        core.foods = Lists.foods
        val errs = ArrayList<String>(); var data: Map<String, Any?> = emptyMap()
        for ((n, step) in steps.withIndex()) {
            val st = step["st"] as List<Any?>; ph.toast = null; (step["msg"] as J).let { m -> (m["phone"] as? J)?.let { core.dev = core.dev.from(it) } }; fun s(i: Int) = st.getOrNull(i) as? String
            when (s(0)) {
                "start" -> core.start(); "go" -> core.go(s(1)!!); "undo" -> core.toastAct(); "back" -> core.back(); "query" -> core.query(s(1)!!)
                // The arrows beside a week have no words on them: here they are the pager's own two buttons.
                "act" -> if (s(1) == "wkprev" || s(1) == "wknext") (ph.msg["insights"] as J)["page"].let { g -> val P = g as J; val b = (P["blocks"] as List<J>).first { it["t"] == "pg" }
                    core.act("pgtap", mapOf("s" to P["sig"] as String, "i" to "${b[if (s(1) == "wkprev") "dn" else "up"]}")) } else core.act(s(1), (st[2] as J).mapValues { it.value as String }, s(3))
                "tap" -> find(ph.msg, s(1)!!, (st.getOrNull(2) as? Double)?.toInt() ?: 0).let { h -> if (h == null) errs.add("$n $st: no such control") else core.act("pgtap", mapOf("i" to "${h.second}", "s" to h.first)) }
                "set" -> find(ph.msg, s(1)!!, (st.getOrNull(3) as? Double)?.toInt() ?: 0).let { h -> if (h == null) errs.add("$n $st: no such field") else core.act("pgset", mapOf("i" to "${h.second}", "s" to h.first, "v" to s(2)!!)) }
                "scrub" -> core.act("pgscrub", mapOf("k" to s(1)!!, "v" to Model.jsStr(st[2]))) 
                "ev" -> { val d = st[2] as J; if (s(1) == "swipe") core.swipe(d["s"] as String, (d["i"] as Double).toInt(), d["id"] as String) else core.portion((d["i"] as Double).toInt(), d["id"] as String, d["q"] as Double) }
            }
            ph.run(if (s(0) == "wait") (st[1] as Double).toLong() + 30 else 450, core)
            val e = ArrayList<String>(); val want = step["msg"] as J; core.push(); val got = norm(ph.msg) as J
            // A part or a sheet the app draws itself: the page's reader lost figures on the way to the phone, so these are held
            // to the page itself (which keeps a spread, ±, for a long press). Every word on it must be here, and every figure here must be on it.
            val said = step["words"] as? List<String>; val W = MJ(want); val G = MJ(got)
            // A sheet whose every block is the same needs no reading of its words; an evidence sheet is never read that way.
            val same = said != null && (want["sheet"] as? J)?.let { w -> w["kind"] == "why" || ArrayList<String>().also { diff("", w, got["sheet"], it) }.isEmpty() } == true
            if (said != null && !same) {
                // The page kept the muscle map to itself (a covering screen); here it is a sheet like the rest.
                if (want["cover"] == true && want["sheet"] == null) { W["cover"] = false; W["sheet"] = got["sheet"] }
                val at = if ((W["sheet"] as? J)?.get("kind") == "gen") "sheet" else if (want["insights"] != null) "insights" else "heart"
                val mine = tokens(if (at == "sheet") got[at] else (got[at] as? J)?.let { it["page"] ?: it["cardio"] }); val theirs = said.flatMap(::tok)
                (theirs.toSet() - mine.toSet()).filter { it !in dropped }.let { if (it.isNotEmpty()) e.add("$at: words missing: ${it.joinToString(" ")}") }
                (mine.toSet() - theirs.toSet()).filter { t -> t.any(Char::isDigit) && t[0] != '±' }.let { if (it.isNotEmpty()) e.add("$at: figures the page does not show: ${it.joinToString(" ")}") }
                if (at == "sheet") { W.remove(at); G.remove(at) }; for (m in listOf(W, G)) for (at in listOf("insights", "heart")) if (m[at] != null) m[at] = (m[at] as? J)?.minus(listOf("page", "cardio", "brief", "body"))
            }
            diff("", W, G, e)
            (step["toast"] as? J).let { t -> if (t != null || ph.toast != null) diff("toast", t, ph.toast?.let { norm(it) }, e) }
            (step["ch"] as? J)?.let { ch -> val now = norm(core.S) as J
                for ((k, v) in ch) if (k != "meta") diff("S.$k", keys(v), keys(now[k]), e) else for (x in listOf("tgt", "tnote", "pr", "welcomed")) diff("S.meta.$x", (v as J)[x], (now["meta"] as J)[x], e)
                for (k in now.keys) if (k != "meta" && k !in ch && now[k] != data[k]) e.add("S.$k changed, and not in the web app") }
            data = norm(core.S) as J
            for (x in e.take(6)) errs.add("$n ${JsonText.write(st)} $x")
        }
        if (errs.isNotEmpty()) fail("$name: ${errs.size} differences\n" + errs.take(System.getenv("CORE_MAX")?.toInt() ?: 14).joinToString("\n"))
    }

    private object Lists { val foods by lazy { fun f(n: String, v: String) = Foods.listText(java.io.File("../../$n").readText(), v)
        Foods(f("products.js", "OFFDB"), f("whole.js", "ONDB"), f("indb.js", "INDBD")) } }

    @Test fun settings() = replay("settings")
    @Test fun why() = replay("why")
    @Test fun food() = replay("food")
    @Test fun add() = replay("add")
    @Test fun scan() = replay("scan")
    @Test fun tabs() = replay("tabs")
    @Test fun watch() = replay("watch")
    @Test fun day() = replay("day")
    @Test fun parts() = replay("parts")
    @Test fun train() = replay("train")
    @Test fun cardio() = replay("cardio")
    @Test fun dayx() = replay("dayx")
    @Test fun ran() = replay("ran")
    @Test fun packFigures() {
        val ph = Fake(ZonedDateTime.parse("2026-11-20T13:10:00+05:30[Asia/Kolkata]")); val core = Core(ph, null); core.foods = Lists.foods
        core.go("scan-snack"); val h = find(ph.msg, "Barcode number", 0)!!; core.act("pgset", mapOf("s" to h.first, "i" to "${h.second}", "v" to "8901063093287"))
        val st = ((ph.msg["page"] as J)["blocks"] as List<J>).first { it["t"] == "st" }["s"]
        assertEquals("[[\"504\",\"kcal\"],[\"7\",\"protein g\"],[\"65\",\"carbs g\"],[\"24\",\"fat g\"]]", JsonText.write(st))
    }
    @Test fun log() = replay("log")
}
