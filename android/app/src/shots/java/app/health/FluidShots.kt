package app.health

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.click
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipe
import com.github.takahirom.roborazzi.captureRoboImage
import org.json.JSONObject
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * What only shows in motion, at a phone's own height with motion on: tops folding, cards growing into their stories,
 * a chart under a finger, and the tabs following a swipe. A picture is taken part way through each.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
abstract class FluidBase {
    @get:Rule val rule = createComposeRule()
    private val sent = mutableListOf<String>()
    private val go: (Go) -> Unit = { sent += "${it.act ?: it.href}" }
    private val st = Stories()
    private fun j(n: String) = JSONObject(File("src/shots/fixtures/$n.json").readText())
    private fun pass(ms: Long) { rule.mainClock.advanceTimeBy(ms) }
    private fun shot(n: String) = rule.onRoot().captureRoboImage("build/shots/${javaClass.simpleName}-$n.png")
    private fun desc(t: String): SemanticsNodeInteraction = rule.onAllNodes(hasContentDescription(t, substring = true)).onFirst()
    private fun show(dark: Boolean = false, content: @Composable () -> Unit) {
        rule.mainClock.autoAdvance = false
        rule.setContent {
            val P = if (dark) Palette.dark else Palette.light
            CompositionLocalProvider(LocalPalette provides P, LocalFeel provides Feelings.None, LocalMotion provides true) {
                Box(Modifier.fillMaxSize().background(P.bg)) { WithStories(st) { content() } }
            }
        }
        pass(3000)
    }
    /** A finger up the screen by [dy] px and lifted once it is still, so nothing runs on. */
    private fun scroll(dy: Float) {
        rule.onRoot().performTouchInput { down(Offset(width * 0.03f, height * 0.75f)); repeat(12) { moveBy(Offset(0f, -dy / 12)); advanceEventTime(16) }; advanceEventTime(400); moveBy(Offset(0f, 0.1f)); up() }
        pass(600)
    }
    private fun two(n: String, dark: Boolean = false, content: @Composable () -> Unit) { show(dark, content); shot(n); scroll(330f); shot("$n-mid"); scroll(2200f); shot("$n-low") }

    @Test fun today() = two("today") { TodayScreen(TodayData.of(j("today")), 0, go) }
    @Test fun todayDark() = two("today-dark", true) { TodayScreen(TodayData.of(j("today")), 0, go) }
    @Test fun food() = two("food") { FoodScreen(FoodData.of(j("day")), 0, FoodActs(go, { _, _, _ -> }, { _, _, _ -> })) }
    @Test fun heart() = two("heart") { HeartScreen(HeartData.of(j("heart-full")), 0, go) }
    @Test fun heartDark() = two("heart-dark", true) { HeartScreen(HeartData.of(j("heart-full")), 0, go) }
    @Test fun sleep() = two("sleep") { HeartScreen(HeartData.of(j("heart-sleep")), 0, go) }
    @Test fun insights() = two("insights") { InsightsScreen(InsightsData.of(j("ins-brief")), 0, go) }
    @Test fun body() = two("body") { InsightsScreen(InsightsData.of(j("ins-body")), 0, go) }
    @Test fun you() = two("you") { YouScreen(YouData.of(j("you")), 0, go) }

    @Test fun aCardGrowsAndShrinks() {
        show { HeartScreen(HeartData.of(j("heart-full")), 0, go) }
        desc("Resting heart rate.").performClick(); pass(130); shot("story-1"); pass(100); shot("story-2"); pass(1500); shot("story-open")
        assertEquals("rc-rhr", st.open)
        rule.onNode(androidx.compose.ui.test.hasContentDescription("Morning HRV")).performTouchInput { click() }; pass(160); shot("story-morph"); pass(1500); shot("story-morphed")
        rule.onRoot().performTouchInput { down(Offset(width * 0.5f, height * 0.42f)); repeat(10) { moveBy(Offset(0f, height * 0.03f)); advanceEventTime(16) } }
        pass(60); shot("story-pull"); rule.onRoot().performTouchInput { up() }; pass(1500)
        assertNull(st.open); shot("story-shut")
    }
    @Test fun aStoryPulledALittleStays() {
        show { HeartScreen(HeartData.of(j("heart-full")), 0, go) }
        desc("Morning HRV.").performClick(); pass(1500)
        rule.onRoot().performTouchInput { down(Offset(width * 0.5f, height * 0.42f)); repeat(4) { moveBy(Offset(0f, 20f)); advanceEventTime(60) }; advanceEventTime(300); moveBy(Offset(0f, 0.1f)); up() }
        pass(1500); assertEquals("rc-hrv", st.open)
        assertTrue(st.shut()); pass(1500); assertNull(st.open)
    }
    @Test fun theNightsOpen() { show(true) { HeartScreen(HeartData.of(j("heart-sleep")), 0, go) }; desc("Sleep, 14 nights.").performClick(); pass(1600); shot("sleep-open") }
    @Test fun fourWeeksOpen() { show { InsightsScreen(InsightsData.of(j("ins-brief")), 0, go) }; desc("Last 4 weeks").performClick(); pass(1600); shot("brief-open") }
    @Test fun aFingerOnAChart() {
        show { HeartScreen(HeartData.of(j("heart-full")), 0, go) }
        desc("Morning HRV.").performClick(); pass(1500)
        rule.onAllNodes(hasContentDescription("13 Dec", substring = true)).onFirst().performTouchInput { down(Offset(width * 0.8f, height * 0.5f)); repeat(10) { moveBy(Offset(-width * 0.03f, 0f)); advanceEventTime(16) } }
        pass(500); shot("droplet")
    }

    private fun tabs(s: ShellState, asked: MutableList<String>) = show {
        val t = rememberTabs(s, false) { asked += it }.also { bar = it }; val lean = remember { Lean() }
        TabPager(t, lean) { w -> when (w) { "food" -> FoodScreen(s.food!!, 0, FoodActs(go, { _, _, _ -> }, { _, _, _ -> })); "recovery" -> HeartScreen(s.heart!!, 0, go); "review" -> InsightsScreen(s.insights!!, 0, go); else -> TodayScreen(s.today!!, s.again[w] ?: 0, go) } }
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.BottomCenter) { TabBar(s.tab, t) { t.tap(it) } }
    }
    private fun state() = ShellState().apply { today = TodayData.of(j("today")); food = FoodData.of(j("day")); heart = HeartData.of(j("heart-full")); insights = InsightsData.of(j("ins-brief")) }

    @Test fun tabsFollowTheFinger() {
        val s = state(); val asked = mutableListOf<String>(); tabs(s, asked)
        rule.onRoot().performTouchInput { down(Offset(width * 0.85f, height * 0.06f)); repeat(12) { moveBy(Offset(-width * 0.05f, 0f)); advanceEventTime(16) } }
        pass(50); shot("tabs-between"); assertEquals("today", s.tab)
        rule.onRoot().performTouchInput { up() }; pass(2000); shot("tabs-food")
        assertEquals("food", s.tab); assertEquals(listOf("food"), asked)
    }
    /** A finger on the pill, in fractions of the root's width: down, then over in steps of a frame. */
    private fun pill(from: Float, to: Float, n: Int = 16, up: Boolean = true) {
        rule.onRoot().performTouchInput { down(Offset(width * from, height - 36.dp.toPx())) }; pass(16)
        repeat(n) { rule.onRoot().performTouchInput { moveBy(Offset(width * (to - from) / n, 0f)) }; pass(16) }
        if (up) rule.onRoot().performTouchInput { up() }
    }
    private lateinit var bar: Tabs
    @Test fun thePillCarriesTheScreens() {
        val s = state(); val asked = mutableListOf<String>(); tabs(s, asked)
        val seen = mutableListOf(bar.at)
        rule.onRoot().performTouchInput { down(Offset(width * 0.14f, height - 36.dp.toPx())) }; pass(48)
        repeat(24) { k -> rule.onRoot().performTouchInput { moveBy(Offset(width * 0.02f, 0f)) }; pass(16); seen += bar.at; if (k % 3 == 0) shot("film-pill-%02d".format(k / 3)) }
        assertTrue("it went back: $seen", seen.zipWithNext().all { (a, b) -> b >= a - 0.01f })
        assertTrue("$seen", seen.last() > 1.6f); assertEquals("today", s.tab); assertTrue(asked.isEmpty())
        rule.onRoot().performTouchInput { up() }; pass(2000)
        assertEquals("recovery", s.tab); assertEquals(listOf("recovery"), asked); assertEquals(2f, bar.at, 0.001f); shot("pill-heart")
        desc("Today").performClick(); pass(2000); assertEquals("today", s.tab); assertEquals(0f, bar.at, 0.001f)
    }
    @Test fun thePillStopsAtTheEnds() {
        val s = state(); val asked = mutableListOf<String>(); tabs(s, asked)
        pill(0.14f, 0.01f, up = false); shot("pill-end"); assertEquals(0f, bar.at, 0.001f)
        rule.onRoot().performTouchInput { up() }; pass(2000); assertEquals("today", s.tab); assertTrue(asked.isEmpty())
    }
    @Test fun aFlickOfThePillGoesOneOn() {
        val s = state(); val asked = mutableListOf<String>(); tabs(s, asked)
        pill(0.14f, 0.26f, 4); pass(2000); assertEquals("food", s.tab); assertEquals(1f, bar.at, 0.001f)
        // Caught again while it still glides: it goes with the finger, and is asked for once.
        desc("Today").performClick(); pass(80); pill(0.3f, 0.62f); pass(2000); assertEquals(bar.at, bar.at.toInt().toFloat(), 0.001f); assertEquals(TABS[bar.at.toInt()].id, s.tab)
    }
    @Test fun aTapRightAfterThePillIsLetGoCounts() {
        val s = state(); val asked = mutableListOf<String>(); tabs(s, asked)
        pill(0.14f, 0.5f); pass(48); desc("Insights").performClick(); pass(2500); assertEquals("review", s.tab); assertEquals(3f, bar.at, 0.001f)
    }
    @Test fun aRowOfChoicesSlides() {
        val picked = mutableListOf<String>(); var cur by mutableStateOf("a"); var take = true
        show { Box(Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) { Seg(listOf("a" to "Recovery", "b" to "Sleep", "c" to "Cardio"), cur) { picked += it; if (take) cur = it } } }
        fun slide(from: Float, by: Float, name: String?) { rule.onRoot().performTouchInput { down(Offset(width * from, height * 0.5f)) }; repeat(12) { k -> rule.onRoot().performTouchInput { moveBy(Offset(width * by / 12, 0f)) }; pass(16); if (name != null && k % 3 == 0) shot("$name-${k / 3}") }; pass(100); rule.onRoot().performTouchInput { up() }; pass(1200) }
        slide(0.2f, 0.62f, "film-seg"); assertEquals(listOf("c"), picked); shot("seg")
        slide(0.8f, -0.08f, null); assertEquals(listOf("c"), picked)
        desc("Sleep").performClick(); pass(1200); assertEquals(listOf("c", "b"), picked)
        take = false; slide(0.5f, 0.35f, null); assertEquals("c", picked.last()); assertEquals("b", cur); pass(1500); shot("seg-refused")
    }
    @Test fun aShortSwipeStays() {
        val s = state(); val asked = mutableListOf<String>(); tabs(s, asked)
        rule.onRoot().performTouchInput { swipe(Offset(width * 0.85f, height * 0.06f), Offset(width * 0.7f, height * 0.06f), 900) }; pass(2000)
        assertEquals("today", s.tab); assertTrue(asked.isEmpty())
    }
    @Test fun aTapGlidesAndASecondGoesToTheTop() {
        val s = state(); val asked = mutableListOf<String>(); tabs(s, asked)
        desc("Insights").performClick(); pass(2000); assertEquals("review", s.tab); shot("tabs-insights")
        desc("Today").performClick(); pass(2000); assertEquals("today", s.tab); assertNull(s.again["today"])
        desc("Today").performClick(); pass(500); assertEquals(1, s.again["today"])
        assertEquals(listOf("review", "today", "today"), asked)
    }
}

@Config(qualifiers = "w412dp-h880dp-xhdpi", sdk = [34]) class Fluid412 : FluidBase()
@Config(qualifiers = "w320dp-h640dp-xhdpi", sdk = [34]) class Fluid320 : FluidBase()
@Config(qualifiers = "w1100dp-h800dp-hdpi", sdk = [34]) class FluidTablet : FluidBase()
