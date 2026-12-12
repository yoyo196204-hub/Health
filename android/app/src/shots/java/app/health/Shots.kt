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
}

@Config(qualifiers = "w412dp-h2400dp-xxhdpi", sdk = [34]) class Shots412 : ShotsBase()
@Config(qualifiers = "w360dp-h2400dp-xxhdpi", sdk = [34]) class Shots360 : ShotsBase()
@Config(qualifiers = "w320dp-h2400dp-xhdpi", sdk = [34]) class Shots320 : ShotsBase()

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
