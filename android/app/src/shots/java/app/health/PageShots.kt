package app.health

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import app.health.core.Core
import app.health.core.Phone
import app.health.engine.Json
import app.health.core.JsonText
import com.github.takahirom.roborazzi.captureRoboImage
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.zip.GZIPInputStream

/** The core's own pages, drawn: the state of a recorded script, the core's answer to a tap, and the blocks on screen. */
@RunWith(RobolectricTestRunner::class) @GraphicsMode(GraphicsMode.Mode.NATIVE) @Config(qualifiers = "w412dp-h2400dp-xhdpi", sdk = [34])
class PageShots {
    @get:Rule val rule = createComposeRule()
    private val sent = mutableListOf<Go>()
    private class Still(val at: ZonedDateTime) : Phone {
        var msg: Map<String, Any?> = emptyMap()
        override fun now() = at
        override fun call(name: String, vararg a: Any?): Any? = null
        override fun show(msg: Map<String, Any?>) { this.msg = msg }
        override fun toast(msg: String, ms: Long, label: String) {}
        override fun after(ms: Long, key: String, fn: () -> Unit) {}
        override fun write(text: String, seq: Long) {}
        override fun web(event: String, data: Map<String, Any?>) {}
    }
    private fun ask(name: String, f: (Core) -> Unit): JSONObject {
        @Suppress("UNCHECKED_CAST") val R = Json.parse(GZIPInputStream(javaClass.getResourceAsStream("/core/$name.json.gz")!!).bufferedReader().use { it.readText() }) as Map<String, Any?>
        val ph = Still(OffsetDateTime.parse(R["now"] as String).atZoneSameInstant(ZoneId.of("Asia/Kolkata"))); val c = Core(ph, JsonText.write(R["state"])); c.start(); f(c)
        return JSONObject(JsonText.write(ph.msg))
    }
    private fun show(d: PageData, dark: Boolean = false) {
        rule.mainClock.autoAdvance = false
        rule.setContent { val P = if (dark) Palette.dark else Palette.light
            CompositionLocalProvider(LocalPalette provides P, LocalFeel provides Feelings.None, LocalMotion provides true) {
                Box(Modifier.fillMaxSize().background(P.bg)) { Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) { PgCards(d, { sent += it }) } } } }
        rule.mainClock.advanceTimeBy(2500)
    }
    private fun shot(n: String) = rule.onRoot().captureRoboImage("build/shots/page-$n.png")
    private fun cardio() = PageData.of(ask("cardio") { it.go("recovery-cardio") }.getJSONObject("heart").getJSONObject("cardio"))

    @Test fun cardioPart() { show(cardio()); shot("cardio") }
    @Test fun cardioPartDark() { show(cardio(), dark = true); shot("cardio-dark") }
    @Test fun recap() { show(PageData.of(ask("ran") { it.act("ritual", emptyMap(), null) }.getJSONObject("sheet"))); shot("recap") }
    @Test fun recapDark() { show(PageData.of(ask("ran") { it.act("ritual", emptyMap(), null) }.getJSONObject("sheet")), dark = true); shot("recap-dark") }

    /** A typed or strap session goes with a swipe; a short drag springs back; a watch workout is the watch's to delete. */
    @Test fun aSwipeDeletesASessionAndAShortDragDoesNot() {
        val d = cardio(); show(d); val rows = d.blocks.filterIsInstance<PartB.Lk>().filter { it.i >= 0 && it.u == "min" }
        fun drag(r: PartB.Lk, f: Float) { rule.onAllNodes(hasText(r.s)).onFirst().performTouchInput { down(Offset(width * 0.8f, height / 2f)); repeat(10) { moveBy(Offset(-900f * f / 10, 0f)); advanceEventTime(16) }; advanceEventTime(300); moveBy(Offset(-0.1f, 0f)); up() }; rule.mainClock.advanceTimeBy(1500) }
        val mine = rows.first { it.x != null }; sent.clear()
        drag(mine, 0.15f); assertEquals(emptyList<String>(), sent.map { it.act })
        drag(mine, 0.8f); assertEquals(listOf("pgtap"), sent.map { it.act }); assertEquals("${mine.x}", sent[0].d["i"])
    }
}
