package app.health.core

import app.health.engine.J
import app.health.engine.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.ZonedDateTime

/** While the page still does some things, it and the core both save. Neither may lose what the other wrote, in any order. */
@Suppress("UNCHECKED_CAST")
class CoreSyncTest {
    /** A page that keeps its own copy, reads the core's when told, and hands over its own changes, as store.js does. */
    private class Page : Phone {
        lateinit var core: Core; var vault: String = "{}"; var S: MutableMap<String, Any?> = LinkedHashMap(); var unsaved = false; var told = 0; var online = true
        override fun now(): ZonedDateTime = ZonedDateTime.parse("2026-11-20T13:10:00+05:30[Asia/Kolkata]")
        override fun call(name: String, vararg a: Any?): Any? = null
        override fun show(msg: Map<String, Any?>) {}
        override fun toast(msg: String, ms: Long, label: String) {}
        override fun after(ms: Long, key: String, fn: () -> Unit) {}
        override fun write(text: String, seq: Long) { vault = text }
        override fun web(event: String, data: Map<String, Any?>) { if (event == "core") told++ }
        private fun seq() = (S["meta"] as J)["seq"] as Double
        fun change(f: (MutableMap<String, Any?>) -> Unit) { S = Json.parse(JsonText.write(S)) as MutableMap<String, Any?>; f(S); S["meta"] = (S["meta"] as J) + ("seq" to seq() + 1); unsaved = true }
        fun hand() { unsaved = false; core.fromPage(JsonText.write(S)) }
        /** Everything the core has said, dealt with. */
        fun settle() { while (told > 0) { told--; if (unsaved) { hand(); continue }; S = Json.parse(vault) as MutableMap<String, Any?>; core.pageRead(seq().toLong()) } }
    }
    private fun start(): Pair<Page, Core> {
        val p = Page(); val raw = """{"meta":{"seq":5,"welcomed":true},"weights":{"2026-11-18":90.2},"settings":{"pace":"steady"}}"""
        p.vault = raw; val c = Core(p, raw); p.core = c; p.S = Json.parse(JsonText.write(c.S)) as MutableMap<String, Any?>; c.start(); return p to c
    }
    private fun food(c: Core) = c.act("q", mapOf("m" to "lunch", "id" to "chapati", "d" to "1"))
    private fun lunch(o: Map<String, Any?>) = ((o["food"] as J)["2026-11-20"] as? List<J>)?.map { it["id"] }
    private fun steps(p: Page) = p.change { it["steps"] = (it["steps"] as J) + ("2026-11-19" to 8123.0) }
    private fun both(p: Page, c: Core) { p.settle(); val v = Json.parse(p.vault) as J
        for (o in listOf(v, c.S, p.S)) { assertEquals(listOf("chapati"), lunch(o)); assertEquals(8123.0, (o["steps"] as J)["2026-11-19"]) } }

    @Test fun oneAfterTheOther() { val (p, c) = start(); food(c); p.settle(); steps(p); p.hand(); both(p, c) }
    @Test fun thePageSavesBeforeItHasReadTheCores() { val (p, c) = start(); food(c); steps(p); p.hand(); both(p, c) }
    @Test fun thePageHasAChangeWaitingWhenTold() { val (p, c) = start(); steps(p); food(c); both(p, c) }
    @Test fun theCoreSavesAgainWhileThePageReads() { val (p, c) = start(); food(c); p.settle(); steps(p); c.act("weigh", mapOf("s" to "weights")); c.act("wgnat", mapOf("do" to "wgsave", "k" to "2026-11-20", "v" to "90.4")); p.hand(); both(p, c); assertEquals(90.4, (c.S["weights"] as J)["2026-11-20"]) }
    @Test fun aRemovalHereIsNotBroughtBack() { val (p, c) = start(); food(c); p.settle(); steps(p); c.swipe("fdelrow", 0, "chapati"); p.hand(); p.settle(); assertNull(lunch(c.S)); assertNull(lunch(p.S)); assertEquals(8123.0, (c.S["steps"] as J)["2026-11-19"]) }
    @Test fun aRemovalThereIsNotBroughtBack() { val (p, c) = start(); steps(p); p.hand(); p.settle(); p.change { it["steps"] = emptyMap<String, Any?>() }; food(c); p.hand(); p.settle(); assertTrue((c.S["steps"] as J).isEmpty()); assertEquals(listOf("chapati"), lunch(c.S)) }
    @Test fun theSaveNumberOnlyGrows() { val (p, c) = start(); var last = 5.0; repeat(4) { food(c); steps(p); p.hand(); p.settle(); val n = (c.meta["seq"] as Double); assertTrue(n > last); last = n } }

    /** A swipe shows the next tab as a tap would, and getting it ready changes nothing: not what is saved, nor what is on screen. */
    @Test fun lookingAtTheTabsBesideChangesNothing() {
        val (p, c) = start(); food(c); p.settle()
        val vault = p.vault; val data = JsonText.write(c.S); val shown = JsonText.write(c.frame())
        val names = mapOf("food" to "food", "recovery" to "heart", "review" to "insights")
        assertNull(c.beside("today"))
        val seen = names.keys.associateWith { JsonText.write(c.beside(it)!!) }
        assertEquals(vault, p.vault); assertEquals(data, JsonText.write(c.S)); assertEquals(shown, JsonText.write(c.frame())); assertEquals(0, p.told)
        for ((t, n) in names) { c.act(null, href = "#$t"); assertEquals(t, seen[t], JsonText.write(c.frame()[n]!!)) }
    }
}
