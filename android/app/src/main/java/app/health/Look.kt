package app.health

import android.os.SystemClock
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.SpringSpec
import androidx.compose.animation.core.spring
import androidx.compose.foundation.Image
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * How the native screens look and move: the page's colours (styles.css), its icons (ui.js) and its spring weights
 * (motion.js), so the parts drawn natively and the parts still drawn by the page are one app.
 */
class Palette(
    val bg: Color, val bg2: Color, val bg3: Color, val bar: Color, val ink: Color, val ink2: Color, val soft: Color,
    val faint: Color, val line: Color, val accent: Color, val onAccent: Color, val good: Color, val mid: Color,
    val bad: Color, val fuel: Color, val pro: Color, val heart: Color, val sleep: Color, val move: Color, val body: Color,
    val dark: Boolean,
) {
    /** A colour by the page's name for it (--fuel, --heart…). */
    fun named(n: String?): Color = when (n) {
        "fuel" -> fuel; "pro" -> pro; "heart" -> heart; "sleep" -> sleep; "move" -> move; "body" -> body
        "good" -> good; "mid" -> mid; "bad" -> bad; "soft" -> soft
        "carb" -> if (dark) Color(0xFFF0BF4C) else Color(0xFFC98D06)
        "fat" -> if (dark) Color(0xFFF681A3) else Color(0xFFD94F77)
        "fibre" -> if (dark) Color(0xFFA2D863) else Color(0xFF4F9A22)
        "track" -> if (dark) Color(0x12FFFFFF) else Color(0x12191814)
        else -> accent
    }
    /** The recovery zone's colour: go, care, easy, or not known yet. */
    fun zone(z: String?): Color = when (z) { "go" -> good; "care" -> mid; "easy" -> bad; else -> soft }

    companion object {
        val light = Palette(
            bg = Color(0xFFF6F5F2), bg2 = Color(0xFFFFFFFF), bg3 = Color(0xFFEFEDE8), bar = Color(0xFFFAF9F6),
            ink = Color(0xFF191814), ink2 = Color(0xFF3B3934), soft = Color(0xFF6B675F), faint = Color(0xFFA39E93),
            line = Color(0x14191814), accent = Color(0xFFD97A06), onAccent = Color(0xFF1A1204), good = Color(0xFF15994F),
            mid = Color(0xFFBF8E00), bad = Color(0xFFD9413A), fuel = Color(0xFFD97A06), pro = Color(0xFF1D84D4),
            heart = Color(0xFFE0464D), sleep = Color(0xFF6A57DC), move = Color(0xFF0C9584), body = Color(0xFF8A6A3F), dark = false,
        )
        val dark = Palette(
            bg = Color(0xFF0C0C0B), bg2 = Color(0xFF171715), bg3 = Color(0xFF20201D), bar = Color(0xFF121211),
            ink = Color(0xFFF3F1EC), ink2 = Color(0xFFD6D3CB), soft = Color(0xFF9A968C), faint = Color(0xFF615E57),
            line = Color(0x13FFFFFF), accent = Color(0xFFF7A53A), onAccent = Color(0xFF1D1302), good = Color(0xFF3DCF7F),
            mid = Color(0xFFEFC04A), bad = Color(0xFFFF615A), fuel = Color(0xFFF7A53A), pro = Color(0xFF62BDF7),
            heart = Color(0xFFFF6672), sleep = Color(0xFFA194FF), move = Color(0xFF44D8BE), body = Color(0xFFD8B27E), dark = true,
        )
    }
}

val LocalPalette = compositionLocalOf { Palette.light }
val LocalFeel = compositionLocalOf<Feelings> { Feelings.None }
/** Whether things move: the app's own Motion setting, with the phone's "remove animations" as its default. */
val LocalMotion = compositionLocalOf { true }

/**
 * Every speed the app moves at, each a spring by the job it does, so the same kind of movement feels the same on every
 * screen. The first three are the page's weights (motion.js SPRING: stiffness k, damping c, mass 1, so the damping
 * ratio is c / 2√k).
 */
object Springs {
    /** Something growing, shrinking or moving from one place to another. It stops within a hair of its mark: ending a hundredth short, as a spring does by itself, is a jump of several pixels over a whole screen. */
    fun travel(): SpringSpec<Float> = spring(dampingRatio = 0.88f, stiffness = 380f, visibilityThreshold = 0.0004f)
    fun <T> light(): SpringSpec<T> = spring(dampingRatio = 0.70f, stiffness = 900f)
    fun <T> medium(): SpringSpec<T> = spring(dampingRatio = 0.80f, stiffness = 450f)
    fun <T> heavy(): SpringSpec<T> = spring(dampingRatio = 0.96f, stiffness = 260f)
    /** Lets go with an overshoot: a released press, an icon landing. */
    fun <T> bouncy(): SpringSpec<T> = spring(dampingRatio = 0.45f, stiffness = 420f)
    /** Slow and loose: a ring filling, a bar growing. */
    fun <T> fill(): SpringSpec<T> = spring(dampingRatio = 0.72f, stiffness = 120f)
    /** The pill behind a choice, sliding to the one picked. */
    fun <T> pill(): SpringSpec<T> = spring(dampingRatio = 0.66f, stiffness = 420f)
    /** Keeping up with a finger from point to point: a chart's droplet, a ruler. */
    fun <T> track(): SpringSpec<T> = spring(dampingRatio = 0.80f, stiffness = 700f)
    /** A page or a sheet coming in, and a card growing open. */
    fun <T> open(): SpringSpec<T> = spring(dampingRatio = 0.86f, stiffness = 300f)
    /** Something leaving for good: quick, and never past its mark. */
    fun <T> gone(): SpringSpec<T> = spring(dampingRatio = 1f, stiffness = 700f)
    /** A figure counting to its value. */
    fun <T> count(): SpringSpec<T> = spring(dampingRatio = 1f, stiffness = 65f)
    /** One line turning into another. */
    fun <T> morph(): SpringSpec<T> = spring(dampingRatio = 0.78f, stiffness = 110f)
    /** Liquid finding its level, and settling after a knock. */
    fun <T> water(): SpringSpec<T> = spring(dampingRatio = 0.30f, stiffness = 40f)
    fun <T> slosh(): SpringSpec<T> = spring(dampingRatio = 0.18f, stiffness = 45f)
}

/**
 * Haptics through the phone's own engine (Feel.kt), with the app's switch (Me › Feel: full, subtle, off) and the
 * page's rule that one touch is one buzz: a lesser kind within 90 ms of another is dropped.
 */
open class Feelings(private val feel: Feel?, private val mode: () -> String) {
    private var last = 0L; private var lastRank = -1
    operator fun invoke(kind: String) {
        val f = feel ?: return
        val m = mode()
        // Taps and choice changes are seen, not felt (feel.js buzz): only outcomes, and on Full a dial's detent.
        if (kind == "press" || kind == "tick" || kind == "hold" || kind.isEmpty()) return
        if (m == "off" || (m == "subtle" && kind !in OUTCOME)) return
        val now = SystemClock.uptimeMillis(); val r = RANK[kind] ?: 1
        if (now - last < 90 && r <= lastRank) return
        last = now; lastRank = r
        f.haptic(kind)
    }
    object None : Feelings(null, { "off" })
    companion object { private val OUTCOME = setOf("ok", "done", "warn", "heavy", "inhale", "exhale"); private val RANK =mapOf("press" to 0, "detent" to 0, "tick" to 1, "swipe" to 2, "ok" to 3, "warn" to 3, "done" to 4, "heavy" to 4) }
}

/**
 * The press every tappable thing has: it sinks under the finger and tips toward where it was touched, then springs
 * back past its rest and settles, with a light tap of haptics as it lands. Without motion it only answers the tap.
 */
fun Modifier.squish(label: String? = null, sink: Float = 0.95f, tilt: Float = 5f, haptic: String = "press", onClick: () -> Unit): Modifier = composed {
    val feel = LocalFeel.current; val moving = LocalMotion.current
    val scale = remember { Animatable(1f) }; val rx = remember { Animatable(0f) }; val ry = remember { Animatable(0f) }
    val scope = rememberCoroutineScope()
    var size by remember { mutableStateOf(IntSize.Zero) }
    // The detector is started once and calls the latest onClick. Keyed on the lambda, it was restarted every time the
    // screen redrew (a new lambda each time), which cancelled a press in progress: the tap was lost.
    val click by rememberUpdatedState(onClick)
    this
        .onSizeChanged { size = it }
        .graphicsLayer { scaleX = scale.value; scaleY = scale.value; rotationX = rx.value; rotationY = ry.value; cameraDistance = 14f * density }
        .pointerInput(Unit) {
            detectTapGestures(
                onPress = { p ->
                    feel(haptic)
                    if (moving && size.width > 0 && size.height > 0) {
                        val nx = (p.x / size.width - 0.5f) * 2f; val ny = (p.y / size.height - 0.5f) * 2f
                        // Large things tip less: a card leans, a button sinks.
                        val t = tilt * (120f / maxOf(120f, size.width / density)).coerceIn(0.3f, 1f)
                        scope.launch { scale.animateTo(sink, Springs.light()) }
                        scope.launch { rx.animateTo(-ny * t, Springs.light()) }
                        scope.launch { ry.animateTo(nx * t, Springs.light()) }
                    }
                    var lifted = false
                    // In finally: however the press ends, cancelled included, the button springs back up and is
                    // never left sunk.
                    try { lifted = tryAwaitRelease() } finally {
                        scope.launch { scale.animateTo(1f, Springs.bouncy(), initialVelocity = if (lifted && moving) 1.6f else 0f) }
                        scope.launch { rx.animateTo(0f, Springs.bouncy()) }
                        scope.launch { ry.animateTo(0f, Springs.bouncy()) }
                    }
                },
                onTap = { click() },
            )
        }
        .semantics { role = Role.Button; if (label != null) contentDescription = label; onClick(label) { click(); true } }
}

/** Whether a screen's cards rise into place as it opens. Not on one being swiped to: it is whole under the finger. */
val LocalRise = compositionLocalOf { true }

/** A card arriving: it rises into place on a spring, each a beat after the one above. Those far down come together. */
fun Modifier.arrive(index: Int): Modifier = composed {
    val rise = LocalMotion.current && LocalRise.current
    val p = remember { Animatable(if (rise) 0f else 1f) }
    LaunchedEffect(Unit) { if (p.value < 1f) { delay(34L * minOf(index, 9)); p.animateTo(1f, Springs.heavy()) } }
    graphicsLayer { alpha = p.value.coerceIn(0f, 1f); translationY = (1f - p.value) * 28f * density; scaleX = 0.97f + 0.03f * p.value; scaleY = scaleX }
}

/** The page's line icons (ui.js IC), 24-unit grid, stroked. Circles and rectangles are written as paths. */
object Ic {
    private fun circle(cx: Float, cy: Float, r: Float) = "M${cx - r},${cy}a$r,$r 0 1,0 ${2 * r},0a$r,$r 0 1,0 ${-2 * r},0"
    private fun rect(x: Float, y: Float, w: Float, h: Float, r: Float) =
        "M${x + r},${y}h${w - 2 * r}a$r,$r 0 0 1 $r,$r v${h - 2 * r}a$r,$r 0 0 1 ${-r},$r h${-(w - 2 * r)}a$r,$r 0 0 1 ${-r},${-r}v${-(h - 2 * r)}a$r,$r 0 0 1 $r,${-r}z"
    val paths: Map<String, String> = mapOf(
        "today" to "M4 17a8 8 0 0 1 16 0M12 17l4-5",
        "food" to "M7 3v8a2 2 0 0 0 4 0V3M9 11v10M16 3c-2 2-2 6 0 8v10",
        "heart" to "M3 12h4l2-5 3 10 2.5-7 1.5 2H21",
        "insight" to "M4 19l5-6 4 3 7-9M15 7h5v5",
        "sleep" to "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z",
        "move" to circle(15f, 4.5f, 2f) + "M8 21l3-6 3 2v5M6 12l3-4 4 1 3 4h3",
        "body" to rect(4f, 5f, 16f, 15f, 3f) + "M9 9a3 3 0 0 1 6 0M12 9l1.5-1.5",
        "train" to "M3 12h18M6 8v8M18 8v8M3.5 10v4M20.5 10v4",
        "spark" to "M12 3v3M12 18v3M3 12h3M18 12h3M6 6l2 2M16 16l2 2M6 18l2-2M16 8l2-2" + circle(12f, 12f, 2.5f),
        "plus" to "M12 5v14M5 12h14",
        "check" to "M4 12.5l4.5 4.5L20 5.5",
        "bolt" to "M13 3L5 14h6l-1 7 8-11h-6z",
        "fwd" to "M9 5l7 7-7 7",
        "sunrise" to "M4 18h16M7 18a5 5 0 0 1 10 0M12 4v5M5.5 9.5l2 2M18.5 9.5l-2 2",
        "sun" to circle(12f, 12f, 4f) + "M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8",
        "cup" to "M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 10h1.5a2.5 2.5 0 0 1 0 5H16M8 3c-.8 1 .8 2 0 3M12 3c-.8 1 .8 2 0 3",
        "moon" to "M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z",
        "wave" to "M2 12c2-6 4-6 6 0s4 6 6 0 4-6 6 0M4 20v-3M9 20v-5M14 20v-7M19 20v-4",
        "search" to circle(11f, 11f, 6.5f) + "M20 20l-4-4",
        "back" to "M15 5l-7 7 7 7",
        "share" to "M12 3v12M7.5 7.5 12 3l4.5 4.5M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7",
        "cal" to rect(4f, 5f, 16f, 15f, 3f) + "M4 10h16M8 3v4M16 3v4",
        "bell" to "M6 10a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6M10 20a2 2 0 0 0 4 0",
        "update" to "M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14",
        "bowl" to "M3 11h18a9 9 0 0 1-18 0zM8 7c0-1.5 1-2 1-3.5M12 7c0-1.5 1-2 1-3.5M16 7c0-1.5 1-2 1-3.5",
        "copy" to rect(8f, 8f, 12f, 12f, 2.5f) + "M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2",
        "trash" to "M4.5 7h15M10 7V4.5h4V7M6.5 7l1 13h9l1-13M10.5 11v5.5M13.5 11v5.5",
        "again" to "M4 12a8 8 0 0 1 13.7-5.6M18 3v4h-4M20 12a8 8 0 0 1-13.7 5.6M6 21v-4h4",
        "tape" to circle(9f, 12f, 6f) + circle(9f, 12f, 1.5f) + "M15 12h6v4h-6",
        "scan" to "M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M8 8v8M11 8v8M13.5 8v8M16 8v8",
        "stand" to "M3 18h7M15 21V9M12 13l3-3 3 3" + circle(15f, 5f, 2f),
        "breathe" to circle(12f, 12f, 3f) + circle(12f, 12f, 7f) + circle(12f, 12f, 10.5f),
        "pulse" to "M12 21s-7-4.5-9-9.5C1.7 8 4 5 7 5c2 0 3.5 1.2 5 3 1.5-1.8 3-3 5-3 3 0 5.3 3 4 6.5-2 5-9 9.5-9 9.5z",
        "watch" to rect(7f, 6f, 10f, 12f, 3f) + "M9 6l.7-3h4.6L15 6M9 18l.7 3h4.6L15 18M12 9.5V12l1.6 1.2",
        "strap" to "M2.5 13c3.5-2.6 15.5-2.6 19 0" + rect(8.5f, 9.5f, 7f, 6f, 2f) + "M11 12.5h2",
        "goal" to circle(12f, 12f, 8f) + circle(12f, 12f, 4f) + circle(12f, 12f, 0.6f),
        "lift" to "M3 12h18M6 8v8M18 8v8M3.5 10v4M20.5 10v4",
        "person" to circle(12f, 8f, 3.5f) + "M5 20a7 7 0 0 1 14 0",
        "link" to "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
        "checks" to "M4 12.5l4.5 4.5L20 5.5M4 20h16",
        "list" to "M8 6h12M8 12h12M8 18h12" + circle(4f, 6f, 1f) + circle(4f, 12f, 1f) + circle(4f, 18f, 1f),
        "box" to "M4 7l8-4 8 4v10l-8 4-8-4zM4 7l8 4 8-4M12 11v10",
        "gear" to "M4 7h9M17 7h3M4 17h3M11 17h9" + circle(15f, 7f, 2f) + circle(9f, 17f, 2f),
        "book" to "M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h10",
        "sync" to "M20 11a8 8 0 0 0-14.3-4.9M4 4v3.5h3.5M4 13a8 8 0 0 0 14.3 4.9M20 20v-3.5h-3.5",
    )

    fun vector(name: String, color: Color, width: Float = 1.8f): ImageVector {
        val d = paths[name] ?: paths.getValue("spark")
        return ImageVector.Builder(name, 24.dp, 24.dp, 24f, 24f).addPath(
            pathData = addPathNodes(d), fill = null, stroke = SolidColor(color),
            strokeLineWidth = width, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round,
        ).build()
    }
}

/** One of the page's icons, in a colour. */
@Composable
fun Icon(name: String, color: Color, size: Dp = 22.dp, width: Float = 1.8f, modifier: Modifier = Modifier) {
    val v = remember(name, color, width) { Ic.vector(name, color, width) }
    Image(rememberVectorPainter(v), contentDescription = null, modifier = modifier.size(size))
}
