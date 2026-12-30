package app.health

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeLeft
import androidx.compose.ui.test.swipeRight
import androidx.compose.ui.test.click
import androidx.compose.ui.test.pinch
import androidx.compose.ui.test.swipeDown
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.onFirst
import com.github.takahirom.roborazzi.captureRoboImage
import org.json.JSONObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * Pictures of the native screens, from the page's own figures (src/shots/fixtures, written from the page's
 * shellFood on the test seed). Only built with -Pshots; see build.gradle.kts.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
abstract class ShotsBase {
    @get:Rule val rule = createComposeRule()
    private fun fixture(n: String) = FoodData.of(JSONObject(File("src/shots/fixtures/$n.json").readText()))
    private val acts = FoodActs({}, { _, _, _ -> }, { _, _, _ -> })

    @Composable
    private fun Frame(dark: Boolean, content: @Composable () -> Unit) {
        val P = if (dark) Palette.dark else Palette.light
        CompositionLocalProvider(LocalPalette provides P, LocalFeel provides Feelings.None, LocalMotion provides false) {
            Box(Modifier.fillMaxSize().background(P.bg)) { content() }
        }
    }

    protected fun shoot(name: String, fixture: String, dark: Boolean = false) {
        val d = fixture(fixture)
        rule.setContent { Frame(dark) { FoodScreen(d, 0, acts) } }
        rule.waitForIdle()
        rule.onRoot().captureRoboImage("build/shots/${javaClass.simpleName}-$name.png")
    }

    @Test fun day() = shoot("day", "day")
    @Test fun dayDark() = shoot("day-dark", "day", dark = true)
    @Test fun empty() = shoot("empty", "empty")
    @Test fun past() = shoot("past", "past")
    @Test fun mini() = shoot("mini", "mini")

    protected fun shootHeart(name: String, fixture: String, dark: Boolean = false) {
        val d = HeartData.of(JSONObject(File("src/shots/fixtures/$fixture.json").readText()))
        rule.setContent { Frame(dark) { HeartScreen(d, 0) {} } }
        rule.waitForIdle()
        rule.onRoot().captureRoboImage("build/shots/${javaClass.simpleName}-$name.png")
    }
    @Test fun heart() = shootHeart("heart", "heart-rec")
    @Test fun heartFull() = shootHeart("heart-full", "heart-full")
    @Test fun heartFullDark() = shootHeart("heart-full-dark", "heart-full", dark = true)
    @Test fun heartRhr() = shootHeart("heart-rhr", "heart-rhr")
    @Test fun heartSleep() = shootHeart("heart-sleep", "heart-sleep")
    @Test fun heartSleepDark() = shootHeart("heart-sleep-dark", "heart-sleep", dark = true)
    @Test fun heartEmpty() = shootHeart("heart-empty", "heart-empty")

    protected fun shootIns(name: String, fixture: String, dark: Boolean = false) {
        val d = InsightsData.of(JSONObject(File("src/shots/fixtures/$fixture.json").readText()))
        rule.setContent { Frame(dark) { InsightsScreen(d, 0) {} } }
        rule.waitForIdle()
        rule.onRoot().captureRoboImage("build/shots/${javaClass.simpleName}-$name.png")
    }
    @Test fun insBrief() = shootIns("ins-brief", "ins-brief")
    @Test fun insBriefDark() = shootIns("ins-brief-dark", "ins-brief", dark = true)
    @Test fun insBody() = shootIns("ins-body", "ins-body")
    @Test fun insBodyDark() = shootIns("ins-body-dark", "ins-body", dark = true)
    @Test fun insEmpty() = shootIns("ins-empty", "ins-empty")
    @Test fun insEmptyBody() = shootIns("ins-empty-body", "ins-empty-body")

    protected fun shootYou(name: String, fixture: String, dark: Boolean = false) {
        val d = YouData.of(JSONObject(File("src/shots/fixtures/$fixture.json").readText()))
        rule.setContent { Frame(dark) { YouScreen(d, 0) {} } }
        rule.waitForIdle()
        rule.onRoot().captureRoboImage("build/shots/${javaClass.simpleName}-$name.png")
    }
    @Test fun you() = shootYou("you", "you")
    @Test fun youDark() = shootYou("you-dark", "you", dark = true)
    @Test fun youStale() = shootYou("you-stale", "you-stale")

    protected fun shootWeigh(name: String, fixture: String, dark: Boolean = false) {
        val d = WeighData.of(JSONObject(File("src/shots/fixtures/$fixture.json").readText()))
        val t = TodayData.of(JSONObject(File("src/shots/fixtures/today.json").readText()))
        rule.setContent { Frame(dark) { TodayScreen(t, 0, go = {}); SheetHost(d, Modifier.fillMaxSize()) {} } }
        rule.waitForIdle()
        rule.onRoot().captureRoboImage("build/shots/${javaClass.simpleName}-$name.png")
    }
    @Test fun weigh() = shootWeigh("weigh", "weigh")
    @Test fun weighDark() = shootWeigh("weigh-dark", "weigh", dark = true)
    @Test fun weighWaist() = shootWeigh("weigh-waist", "weigh-waist")
    @Test fun weighFirst() = shootWeigh("weigh-first", "weigh-first")
}

@Config(qualifiers = "w412dp-h2400dp-xxhdpi", sdk = [34]) class Shots412 : ShotsBase()
@Config(qualifiers = "w360dp-h2400dp-xxhdpi", sdk = [34]) class Shots360 : ShotsBase()
@Config(qualifiers = "w320dp-h2400dp-xhdpi", sdk = [34]) class Shots320 : ShotsBase()

/** A screen with the place its cards open into over it, as the shell has it. */
@Composable
internal fun WithStories(st: Stories = androidx.compose.runtime.remember { Stories() }, screen: @Composable () -> Unit) =
    CompositionLocalProvider(LocalStories provides st) { screen(); StoryHost(st) }

/** The gestures on Food: what each sends back to the page. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w412dp-h2400dp-xxhdpi", sdk = [34])
class FoodGestures {
    @get:Rule val rule = createComposeRule()
    private val sent = mutableListOf<String>()
    private fun show(motion: Boolean = true) {
        val d = FoodData.of(JSONObject(File("src/shots/fixtures/day.json").readText()))
        val acts = FoodActs({ sent += "go:${it.act ?: it.href}:${it.d.entries.joinToString(",") { e -> "${e.key}=${e.value}" }}" }, { k, i, id -> sent += "swipe:$k:$i:$id" }, { i, id, q -> sent += "portion:$i:$id:$q" })
        rule.setContent {
            CompositionLocalProvider(LocalPalette provides Palette.light, LocalFeel provides Feelings.None, LocalMotion provides motion) {
                Box(Modifier.fillMaxSize().background(Palette.light.bg)) { FoodScreen(d, 0, acts) }
            }
        }
        rule.waitForIdle()
    }
    private fun row() = rule.onNode(androidx.compose.ui.test.hasContentDescription("Whey protein", substring = true))

    @Test fun swipeLeftRemoves() {
        show(); row().performTouchInput { swipeLeft(startX = right - 10f, endX = left + 10f, durationMillis = 250) }
        rule.mainClock.advanceTimeBy(2000); rule.waitForIdle()
        assert(sent.any { it.startsWith("swipe:fdelrow:") && it.endsWith(":whey") }) { sent.toString() }
    }
    @Test fun swipeRightLogsAgain() {
        show(); row().performTouchInput { swipeRight(startX = left + 10f, endX = right - 10f, durationMillis = 250) }
        rule.mainClock.advanceTimeBy(2000); rule.waitForIdle()
        assert(sent.any { it.startsWith("swipe:fagain:") }) { sent.toString() }
    }
    @Test fun shortDragSpringsBack() {
        show(); row().performTouchInput { swipeLeft(startX = right - 10f, endX = right - 80f, durationMillis = 600) }
        rule.mainClock.advanceTimeBy(2000); rule.waitForIdle()
        assert(sent.none { it.startsWith("swipe:") }) { sent.toString() }
    }
    @Test fun tapOpensTheEntry() {
        show(); row().performTouchInput { click(center) }
        rule.waitForIdle()
        assert(sent.any { it.startsWith("go:fedit:i=") }) { sent.toString() }
    }
    @Test fun pinchChangesThePortion() {
        show()
        row().performTouchInput {
            pinch(center - androidx.compose.ui.geometry.Offset(20f, 0f), center - androidx.compose.ui.geometry.Offset(200f, 0f),
                center + androidx.compose.ui.geometry.Offset(20f, 0f), center + androidx.compose.ui.geometry.Offset(200f, 0f), 400)
        }
        rule.waitForIdle()
        assert(sent.any { it.startsWith("portion:") && it.endsWith(":2.0") }) { sent.toString() }
        assert(sent.none { it.startsWith("go:fedit") }) { "a pinch is not a tap: $sent" }
    }
    @Test fun bandSwipeGoesToYesterday() {
        show(); rule.onNode(androidx.compose.ui.test.hasText("Food · 12 December", substring = true)).performTouchInput { swipeRight(startX = left + 5f, endX = left + 400f, durationMillis = 250) }
        rule.mainClock.advanceTimeBy(1500); rule.waitForIdle()
        assert(sent.any { it.startsWith("go:gday:k=") }) { sent.toString() }
    }
}

/** The gestures on Heart: what each sends back to the page, and what it does in place. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w412dp-h2400dp-xxhdpi", sdk = [34])
class HeartGestures {
    @get:Rule val rule = createComposeRule()
    private val sent = mutableListOf<String>()
    private fun show(f: String = "heart-full") {
        val d = HeartData.of(JSONObject(File("src/shots/fixtures/$f.json").readText()))
        rule.setContent {
            CompositionLocalProvider(LocalPalette provides Palette.light, LocalFeel provides Feelings.None, LocalMotion provides true) {
                Box(Modifier.fillMaxSize().background(Palette.light.bg)) { WithStories { HeartScreen(d, 0) { sent += "go:${it.act ?: it.href}:${it.d.entries.joinToString(",") { e -> "${e.key}=${e.value}" }}" } } }
            }
        }
        rule.mainClock.advanceTimeBy(3000); rule.waitForIdle()
    }
    private fun desc(s: String) = rule.onNode(androidx.compose.ui.test.hasContentDescription(s, substring = true))

    private fun openCard(s: String) { desc("$s.").performClick(); rule.mainClock.advanceTimeBy(1500); rule.waitForIdle() }

    @Test fun sleepTabSwitchesAndTellsThePage() {
        show(); rule.onNode(androidx.compose.ui.test.hasContentDescription("Sleep") and androidx.compose.ui.test.hasClickAction()).performClick()
        rule.mainClock.advanceTimeBy(1000); rule.waitForIdle()
        assert(sent.any { it == "go:sub:t=recovery,v=sleep" }) { sent.toString() }
        rule.onNode(androidx.compose.ui.test.hasText("Night by night")).assertExists()
    }
    @Test fun aPartTakesYouToItsSection() {
        show(); desc("Resting HR, 55 bpm").performClick()
        rule.mainClock.advanceTimeBy(1000); rule.waitForIdle()
        assert(sent.any { it == "go:htr:v=rhr" }) { sent.toString() }
        rule.onNode(androidx.compose.ui.test.hasContentDescription("Close")).assertExists()
    }
    @Test fun scrubbingReadsAnotherDay() {
        show(); openCard("Morning HRV"); sent.clear()
        val before = rule.onAllNodes(androidx.compose.ui.test.hasText("13 Dec", substring = true)).fetchSemanticsNodes().size
        rule.onAllNodes(androidx.compose.ui.test.hasContentDescription("13 Dec", substring = true)).onFirst()
            .performTouchInput { swipeRight(startX = left + 40f, endX = left + 120f, durationMillis = 300) }
        rule.mainClock.advanceTimeBy(800); rule.waitForIdle()
        assert(rule.onAllNodes(androidx.compose.ui.test.hasText("13 Dec", substring = true)).fetchSemanticsNodes().size < before || before == 0) { "the readout moved off today" }
        assert(sent.isEmpty()) { "reading a chart sends nothing: $sent" }
    }
    @Test fun pullingDownSyncs() {
        show(); rule.onRoot().performTouchInput { swipeDown(startY = top + 200f, endY = top + 1400f, durationMillis = 400) }
        rule.mainClock.advanceTimeBy(300); rule.waitForIdle()
        assert(sent.any { it.startsWith("go:refresh") }) { sent.toString() }
    }
    @Test fun aShortPullDoesNot() {
        show(); rule.onRoot().performTouchInput { swipeDown(startY = top + 200f, endY = top + 260f, durationMillis = 400) }
        rule.mainClock.advanceTimeBy(300); rule.waitForIdle()
        assert(sent.none { it.startsWith("go:refresh") }) { sent.toString() }
    }
    @Test fun theMorningChecksOpenAndOneOpens() {
        show(); openCard("Morning HRV"); rule.onNode(androidx.compose.ui.test.hasContentDescription("Every morning check", substring = true)).performClick()
        rule.mainClock.advanceTimeBy(600); rule.waitForIdle()
        rule.onAllNodes(androidx.compose.ui.test.hasContentDescription("Sun, 13 Dec, 26", substring = true)).onFirst().performClick()
        rule.waitForIdle()
        assert(sent.any { it.startsWith("go:hrinfo:k=") }) { sent.toString() }
    }
}

/** The gestures on Insights: what each sends back to the page, and what it does in place. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w412dp-h2400dp-xxhdpi", sdk = [34])
class InsightsGestures {
    @get:Rule val rule = createComposeRule()
    private val sent = mutableListOf<String>()
    private fun show(f: String = "ins-brief") {
        val d = InsightsData.of(JSONObject(File("src/shots/fixtures/$f.json").readText()))
        rule.setContent {
            CompositionLocalProvider(LocalPalette provides Palette.light, LocalFeel provides Feelings.None, LocalMotion provides true) {
                Box(Modifier.fillMaxSize().background(Palette.light.bg)) { WithStories { InsightsScreen(d, 0) { sent += "go:${it.act ?: it.href}:${it.d.entries.joinToString(",") { e -> "${e.key}=${e.value}" }}" } } }
            }
        }
        rule.mainClock.advanceTimeBy(1500); rule.waitForIdle()
    }
    private fun desc(t: String) = rule.onAllNodes(androidx.compose.ui.test.hasContentDescription(t, substring = true)).onFirst()
    private fun text(t: String) = rule.onAllNodes(androidx.compose.ui.test.hasText(t, substring = true)).onFirst()

    @Test fun bodyTabSwitchesAndTellsThePage() {
        show(); desc("Body").performClick(); rule.mainClock.advanceTimeBy(1500); rule.waitForIdle()
        assert("go:sub:t=review,v=body" in sent) { sent.toString() }
        text("Every weigh-in").assertExists()
    }
    @Test fun longRunIsThePages() {
        show(); desc("Long run").performClick(); rule.waitForIdle()
        assert("go:sub:t=review,v=long" in sent) { sent.toString() }
        text("Last 4 weeks").assertExists()
    }
    @Test fun aTileOpensItsPart() {
        show(); desc("Weight, ").performClick(); rule.waitForIdle()
        assert("go:#review-body:" in sent) { sent.toString() }
    }
    @Test fun aLineOpensItsEvidence() {
        show(); desc("Last 4 weeks").performClick(); rule.mainClock.advanceTimeBy(1500); rule.waitForIdle(); desc("Protein at each meal").performClick(); rule.waitForIdle()
        assert("go:#why-spread:" in sent) { sent.toString() }
    }
    @Test fun weighInOpensTheSheet() {
        show("ins-body"); desc("Weigh in").performClick(); rule.waitForIdle()
        assert("go:weigh:s=weights" in sent) { sent.toString() }
        rule.onNode(androidx.compose.ui.test.hasContentDescription("Waist")).performClick(); rule.waitForIdle()
        assert("go:weigh:s=waist" in sent) { sent.toString() }
    }
    @Test fun aWeighInDraggedLeftIsRemoved() {
        show("ins-body"); desc("Every weigh-in").performClick(); rule.mainClock.advanceTimeBy(800); rule.waitForIdle()
        desc("Sat, 12 Dec, 26").performTouchInput { swipeLeft(startX = right - 10f, endX = left + 10f, durationMillis = 250) }
        rule.mainClock.advanceTimeBy(2500); rule.waitForIdle()
        assert(sent.any { it.startsWith("go:rmread:") && it.contains("s=weights") && it.contains("k=2026-12-12") }) { sent.toString() }
    }
}

/** The gestures on You, and the way in from every screen. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w412dp-h2400dp-xxhdpi", sdk = [34])
class YouGestures {
    @get:Rule val rule = createComposeRule()
    private val sent = mutableListOf<String>()
    private val go: (Go) -> Unit = { sent += "go:${it.act ?: it.href}:${it.d.entries.joinToString(",") { e -> "${e.key}=${e.value}" }}" }
    private fun show(due: Boolean = false, content: @Composable () -> Unit) {
        rule.setContent {
            CompositionLocalProvider(LocalPalette provides Palette.light, LocalFeel provides Feelings.None, LocalMotion provides true, LocalYouDue provides due) {
                Box(Modifier.fillMaxSize().background(Palette.light.bg)) { content() }
            }
        }
        rule.mainClock.advanceTimeBy(1500); rule.waitForIdle()
    }
    private fun you() = YouData.of(JSONObject(File("src/shots/fixtures/you.json").readText()))
    private fun desc(t: String) = rule.onAllNodes(androidx.compose.ui.test.hasContentDescription(t, substring = true)).onFirst()

    @Test fun backGoesBack() { val d = you(); show { YouScreen(d, 0, go) }; rule.onNode(androidx.compose.ui.test.hasContentDescription("Back")).performClick(); rule.waitForIdle(); assert("go:meback:" in sent) { sent.toString() } }
    @Test fun aTargetOpensItsReasoning() { val d = you(); show { YouScreen(d, 0, go) }; desc("Calories,").performClick(); rule.waitForIdle(); assert("go:#why-kcal:" in sent) { sent.toString() } }
    @Test fun aSettingOpensItsPage() { val d = you(); show { YouScreen(d, 0, go) }; desc("Backup:").performClick(); rule.waitForIdle(); assert("go:#set-data:" in sent) { sent.toString() } }
    @Test fun everyScreenHasTheWayIn() {
        val today = TodayData.of(JSONObject(File("src/shots/fixtures/today.json").readText()))
        show(due = true) { TodayScreen(today, 0, go) }
        desc("You and your settings").performClick(); rule.waitForIdle()
        assert("go:#me:" in sent) { sent.toString() }
    }
    @Test fun heartHasTheWayIn() {
        val h = HeartData.of(JSONObject(File("src/shots/fixtures/heart-full.json").readText()))
        show { HeartScreen(h, 0, go) }
        desc("You and your settings").performClick(); rule.waitForIdle()
        assert("go:#me:" in sent) { sent.toString() }
    }
    @Test fun insightsHasTheWayIn() {
        val d = InsightsData.of(JSONObject(File("src/shots/fixtures/ins-brief.json").readText()))
        show { InsightsScreen(d, 0, go) }
        desc("You and your settings").performClick(); rule.waitForIdle()
        assert("go:#me:" in sent) { sent.toString() }
    }
    @Test fun foodHasTheWayIn() {
        val f = FoodData.of(JSONObject(File("src/shots/fixtures/day.json").readText()))
        rule.setContent {
            CompositionLocalProvider(LocalPalette provides Palette.light, LocalFeel provides Feelings.None, LocalMotion provides true) {
                Box(Modifier.fillMaxSize().background(Palette.light.bg)) { FoodScreen(f, 0, FoodActs(go, { _, _, _ -> }, { _, _, _ -> })) }
            }
        }
        rule.mainClock.advanceTimeBy(1500); rule.waitForIdle()
        desc("You and your settings").performClick(); rule.waitForIdle()
        assert("go:#me:" in sent) { sent.toString() }
    }
}

/** The weigh-in sheet: what each of its controls sends back to the page. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w412dp-h900dp-xxhdpi", sdk = [34])
class WeighGestures {
    @get:Rule val rule = createComposeRule()
    private val sent = mutableListOf<String>()
    private val go: (Go) -> Unit = { sent += "go:${it.act ?: it.href}:${it.d.entries.sortedBy { e -> e.key }.joinToString(",") { e -> "${e.key}=${e.value}" }}" }
    private fun w(n: String = "weigh") = WeighData.of(JSONObject(File("src/shots/fixtures/$n.json").readText()))
    private fun show(d: WeighData) {
        rule.setContent {
            CompositionLocalProvider(LocalPalette provides Palette.light, LocalFeel provides Feelings.None, LocalMotion provides true) {
                Box(Modifier.fillMaxSize().background(Palette.light.bg)) { SheetHost(d, Modifier.fillMaxSize(), go) }
            }
        }
        rule.mainClock.advanceTimeBy(1500); rule.waitForIdle()
    }
    private fun desc(t: String) = rule.onAllNodes(androidx.compose.ui.test.hasContentDescription(t, substring = true)).onFirst()
    private fun save() = sent.last { it.startsWith("go:wgnat:") }

    @Test fun saveSendsTheNumberShown() {
        val d = w(); show(d); desc(d.save).performClick(); rule.waitForIdle()
        assert(save().startsWith("go:wgnat:do=wgsave,k=${d.k},v=") && kotlin.math.abs(save().substringAfter("v=").toFloat() - d.v) < 1e-3) { sent.toString() }
    }
    @Test fun plusAndMinusStepOnce() {
        val d = w(); show(d)
        desc("More").performClick(); desc("More").performClick(); desc("Less").performClick(); rule.waitForIdle()
        desc(d.save).performClick(); rule.waitForIdle()
        val v = save().substringAfter("v=").toFloat()
        assert(kotlin.math.abs(v - (d.v + d.step)) < 1e-3) { sent.toString() }
    }
    @Test fun draggingTheRulerChangesTheNumber() {
        val d = w(); show(d)
        desc("Ruler").performTouchInput { swipeLeft(centerX + 100f, centerX - 100f, 300) }
        rule.mainClock.advanceTimeBy(2000); rule.waitForIdle()
        desc(d.save).performClick(); rule.waitForIdle()
        val v = save().substringAfter("v=").toFloat()
        assert(v > d.v) { "${d.v} -> $sent" }
    }
    @Test fun theOtherDayIsAsked() { val d = w(); show(d); rule.onAllNodes(androidx.compose.ui.test.hasText("Yesterday")).onFirst().performClick(); rule.waitForIdle(); assert(sent.any { it.startsWith("go:wgday:v=") }) { sent.toString() } }
    @Test fun outsideCloses() { show(w()); desc("Close").performClick(); rule.mainClock.advanceTimeBy(800); rule.waitForIdle(); assert("go:popclose:" in sent) { sent.toString() } }
    @Test fun dragDownCloses() { show(w()); desc("Drag down to close").performTouchInput { swipeDown(centerY, centerY + 900f, 250) }; rule.mainClock.advanceTimeBy(800); rule.waitForIdle(); assert("go:popclose:" in sent) { sent.toString() } }
    @Test fun aFirstReadingIsNotMadeUp() { val d = w("weigh-first"); show(d); desc(d.save).performClick(); rule.waitForIdle(); assert(save() == "go:wgnat:do=wgsave,k=${d.k},v=") { sent.toString() } }
}
