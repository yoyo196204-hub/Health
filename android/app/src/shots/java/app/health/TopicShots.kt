package app.health

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Recomposer
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.test.click
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import com.github.takahirom.roborazzi.captureRoboImage
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import kotlin.math.abs

/**
 * Recovery at its three sizes (Topic.kt) and the live bar, with motion on, frame after frame: a film is what shows whether anything
 * vanishes, jumps or comes from nowhere. The frames land in build/shots as film-<name>-<nn>.png.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
abstract class TopicBase {
    @get:Rule val rule = createComposeRule()
    private val sent = mutableListOf<String>()
    private val go: (Go) -> Unit = { sent += "${it.act ?: it.href}" }
    private val topics = Topics()
    private var source by mutableStateOf<String?>(null)
    private var skipped by mutableStateOf<String?>(null)
    private fun j(n: String) = JSONObject(File("src/shots/fixtures/$n.json").readText())
    private fun pass(ms: Long) { rule.mainClock.advanceTimeBy(ms) }
    private fun shot(n: String) = rule.onRoot().captureRoboImage("build/shots/${javaClass.simpleName}-$n.png")
    private fun film(n: String, frames: Int, every: Int = 1) { for (i in 0 until frames) { if (i % every == 0) shot("film-$n-%02d".format(i / every)); pass(16) } }
    private fun desc(t: String) = rule.onAllNodes(hasContentDescription(t, substring = true))

    /** An invented day with a score, as Today and Heart both show it. */
    private fun today() = TodayData.of(j("today").put("rec", JSONObject("""{"f":0.97,"v":"97","u":"","l":"Ready","z":"go"}""")).put("fuel", JSONObject("""{"f":0.55,"v":"720","u":"left","over":false,"eaten":880,"target":1600}""")).put("sleep", JSONObject("""{"f":0.95,"v":"7:36","u":"h","l":"Enough"}""")))
    private fun show(tab: String = "today", dark: Boolean = false, motion: Boolean = true, heart: String? = "heart-full", d: TodayData = today()) {
        rule.mainClock.autoAdvance = false; source = heart
        rule.setContent {
            val P = if (dark) Palette.dark else Palette.light; val h = source?.let { HeartData.of(j(it)) }; val st = remember { Stories() }
            CompositionLocalProvider(LocalPalette provides P, LocalFeel provides Feelings.None, LocalMotion provides motion, LocalTopics provides topics, LocalStories provides st) {
                Box(Modifier.fillMaxSize().background(P.bg)) {
                    Box(Modifier.fillMaxSize().graphicsLayer { scaleX = 1f - 0.04f * topics.q; scaleY = scaleX }) { if (tab == "today") TodayScreen(d, 0, go, h) else HeartScreen(h!!, 0, go) }
                    TopicHost(topics); StoryHost(st)
                    val s = remember { ShellState().apply { this.tab = tab } }
                    val t = rememberTabs(s, false) { }
                    Column(Modifier.align(Alignment.BottomCenter).graphicsLayer { translationY = size.height * topics.q }) { LiveBar(live(d, false, null, skipped), false, skip = { skipped = it }, go = go) { sent += "log" }; TabBar(tab, t) { } }
                }
            }
        }
        pass(3000)
    }
    private val at get() = topics.today.t.at

    @Test fun growsTwiceAndBack() {
        show(); shot("glance")
        desc("Recovery 97").onFirst().performClick(); film("card", 30, 2); pass(1200); assertEquals(1, topics.today.size); assertEquals(1f, at); shot("card")
        desc("Recovery 97").onFirst().performClick(); film("full", 32, 2); pass(1200); assertTrue(topics.today.over); assertEquals(2f, at); shot("full")
        topics.top("today")!!.shrink(); film("back", 32, 2); pass(1200); assertFalse(topics.today.over); assertEquals(1f, at)
        topics.top("today")!!.shrink(); pass(1500); assertEquals(0f, at); assertNull(topics.top("today")); shot("home")
    }
    @Test fun dark() { show(dark = true); shot("dark-glance"); desc("Recovery 97").onFirst().performClick(); pass(1500); shot("dark-card"); desc("Recovery 97").onFirst().performClick(); pass(1500); shot("dark-full") }
    @Test fun heart() { show("recovery"); shot("heart-card"); desc("Recovery 97").onFirst().performTouchInput { click(Offset(120f, 120f)) }; film("heart", 32, 2); pass(1200); assertTrue(topics.heart.over); shot("heart-full") }

    /** Nothing is built again and nothing jumps: from one frame to the next no edge moves further than a spring can carry it. */
    @Test fun movesWithoutBuildingAnything() {
        show(); val info = Recomposer.runningRecomposers.value.toList()
        fun built() = info.sumOf { it.changeCount }
        val idle = built(); repeat(45) { pass(16) }; println("step 9 idle: ${built() - idle}")
        for (step in 0 until 4) {
            val before = built(); var was = at; var most = 0f; val n = if (step < 2) 45 else 45
            if (step < 2) desc("Recovery 97").onFirst().performClick() else topics.top("today")!!.shrink()
            repeat(n) { pass(16); most = maxOf(most, abs(at - was)); was = at }
            println("step $step: ${built() - before} recompositions in $n frames, largest move $most")
            assertTrue("${built() - before} recompositions while moving", built() - before <= 12)
            assertTrue("a jump of $most", most < 0.16f)
            pass(1000)
        }
    }
    @Test fun aFingerPullsAndIsFollowed() {
        show(); topics.today.set(1); pass(1200); topics.today.set(2); pass(1500)
        rule.onRoot().performTouchInput { down(Offset(width * 0.5f, height * 0.4f)); repeat(8) { moveBy(Offset(0f, height * 0.02f)); advanceEventTime(16) } }
        val a = at; assertTrue("$a", a < 1.85f); shot("pull")
        rule.onRoot().performTouchInput { moveBy(Offset(0f, -height * 0.05f)) }; assertTrue(at > a)
        rule.onRoot().performTouchInput { repeat(8) { moveBy(Offset(0f, height * 0.03f)); advanceEventTime(16) }; up() }; film("pulled", 24, 2); pass(1200)
        assertEquals(1f, at); assertFalse(topics.today.over)
    }
    @Test fun aFingerCatchesItHalfWay() {
        show(); topics.today.set(1); pass(1200); topics.today.set(2); pass(130)
        val a = at; assertTrue(a > 1.05f && a < 1.95f)
        rule.onRoot().performTouchInput { down(Offset(width * 0.5f, height * 0.5f)) }; pass(300); assertEquals(a, at, 0.001f)
        rule.onRoot().performTouchInput { repeat(6) { moveBy(Offset(0f, height * 0.05f)); advanceEventTime(16) }; up() }; pass(1500); assertEquals(1f, at)
    }
    /** Newer figures come while it is open, first without their detail: it stays as it was, and is never blank. */
    @Test fun figuresChangingUnderneathNeverBlankIt() {
        show(); topics.today.set(1); pass(1200); topics.today.set(2); pass(1500)
        source = "heart-rec"; pass(100); desc("HRV, 47 ms").onLast().assertExists(); assertTrue(topics.today.over); shot("kept")
        topics.top("today")!!.shrink(); pass(1500); assertFalse(topics.today.over)
    }
    @Test fun aSecondQuickTapDoesNotTurnItBack() {
        show(); desc("Recovery 97").onFirst().performClick(); pass(120)
        rule.onRoot().performTouchInput { down(Offset(width * 0.5f, height * 0.18f)); up() }; pass(1500); assertEquals(1f, at)
    }
    @Test fun aCardGrownFromAGlancePullsBackDown() {
        show(); topics.today.set(1); pass(1200)
        rule.onRoot().performTouchInput { down(Offset(width * 0.5f, height * 0.3f)); repeat(8) { moveBy(Offset(0f, height * 0.03f)); advanceEventTime(16) }; up() }; pass(1500); assertEquals(0f, at)
    }
    @Test fun backLeansAndCanTurnRound() {
        show(); topics.today.set(1); pass(1200); topics.today.set(2); pass(1500)
        val b = topics.top("today")!!; b.lean(0.6f); pass(16); assertTrue(at < 1.8f); shot("lean"); b.stay(); pass(1200); assertEquals(2f, at)
        b.lean(0.5f); b.shrink(); pass(1500); assertEquals(1f, at)
    }
    @Test fun aSignalWaitsUntilItIsHome() {
        show(); topics.today.set(1); pass(1200); topics.today.set(2); pass(1500)
        desc("HRV, 47 ms").onLast().performClick(); pass(48); assertTrue(sent.isEmpty()); pass(2000)
        assertEquals(listOf("#recovery-rec"), sent); assertEquals("rc-hrv", topics.want); assertEquals(0f, at)
    }
    @Test fun whyOpensOverIt() {
        show(); topics.today.set(1); pass(1200); topics.today.set(2); pass(1500)
        desc("How the number is made").onLast().performClick(); pass(500); assertEquals(listOf("#why-score"), sent); assertTrue(topics.today.over)
    }
    @Test fun figuresThatDisagreeGoToHeartInstead() {
        show(heart = "heart-rec"); desc("Recovery 97").onFirst().performClick(); pass(1000)
        assertEquals(listOf("#recovery-rec"), sent); assertEquals(0f, at)
    }
    @Test fun withoutMotionItIsThereAtOnce() {
        show(motion = false); desc("Recovery 97").onFirst().performClick(); pass(32); assertEquals(1f, at); desc("Recovery 97").onFirst().performClick(); pass(32); assertEquals(2f, at)
        rule.onRoot().performTouchInput { down(Offset(width * 0.5f, height * 0.4f)); repeat(8) { moveBy(Offset(0f, height * 0.03f)); advanceEventTime(16) }; up() }; pass(50); assertEquals(1f, at)
    }
    @Test fun theBarSkipsAndBringsBack() {
        show(); shot("bar")
        desc("Morning check not done").onFirst().performTouchInput { down(center); repeat(8) { moveBy(Offset(width * 0.07f, 0f)); advanceEventTime(16) }; up() }; film("skip", 24, 2); desc("Skipped:").onFirst().assertExists(); pass(1500)
        assertTrue(skipped != null); shot("bar-skipped")
        desc("Bring it back").onFirst().performClick(); pass(1500); assertNull(skipped)
        desc("Morning check not done").onFirst().performTouchInput { click() }; pass(300); assertEquals(listOf("amstart"), sent)
    }
}
@Config(qualifiers = "w412dp-h880dp-xhdpi", sdk = [34]) class Topic412 : TopicBase()
@Config(qualifiers = "w320dp-h640dp-xhdpi", sdk = [34]) class Topic320 : TopicBase()
@Config(qualifiers = "w360dp-h780dp-xhdpi", sdk = [34]) class Topic360 : TopicBase()
