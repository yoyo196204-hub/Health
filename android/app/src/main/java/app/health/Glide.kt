package app.health

import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitHorizontalTouchSlopOrCancellation
import androidx.compose.foundation.gestures.horizontalDrag
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.input.pointer.PointerInputChange
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.roundToInt

/**
 * The one way of choosing between things side by side: a pill on a track, for the four tabs and for every row of
 * options. A tap sends it across; or a finger carries it, with a tick at each choice it passes, and lets go. Between two
 * choices it is drawn out like a drop, and pushed past the last one it squashes against the end.
 */
internal class Glide(private val scope: CoroutineScope) {
    /** How far a finger pushes past an end, in choices, already resisted. */
    var over by mutableFloatStateOf(0f)
    /** Under a finger it swells a little. */
    val lift = Animatable(0f)
    fun touch(on: Boolean, moving: Boolean) { scope.launch { if (!moving) lift.snapTo(0f) else lift.animateTo(if (on) 1f else 0f, if (on) Springs.light() else Springs.bouncy()) } }
    fun free() { scope.launch { val a = Animatable(over); a.animateTo(0f, Springs.bouncy()) { over = value } } }
}

/** How much choice [j] has the pill, 0 to 1, with the pill at [x]. */
private fun near(x: Float, j: Int) = (1f - abs(x - j)).coerceIn(0f, 1f)

/** The pill at [x] of [n], in [c], with a hairline edge in [edge]. Only drawn: nothing is laid out as it moves. */
private fun DrawScope.pill(x: Float, n: Int, g: Glide, c: Color, edge: Color) {
    val w = size.width / n; val between = abs(x - x.roundToInt()) * 2f; val lift = g.lift.value * 2.dp.toPx(); val squash = abs(g.over) * w
    var l = x * w - between * w * 0.12f - lift; var r = (x + 1f) * w + between * w * 0.12f + lift
    if (g.over < 0f) r -= squash else l += squash
    val t = between * size.height * 0.07f - lift - squash * 0.06f; val h = size.height - 2 * t; val round = CornerRadius(h / 2)
    drawRoundRect(c, Offset(l, t), Size(r - l, h), round)
    if (edge.alpha > 0f) drawRoundRect(edge, Offset(l, t), Size(r - l, h), round, Stroke(1f))
}

/**
 * A finger along the track. Touched away from the pill, the pill catches up with the finger as it moves instead of
 * jumping to it. [move] is where it now is, [end] the choice it was let go at (a flick carries it one further) and how fast.
 */
@Composable
private fun Modifier.glides(n: Int, g: Glide, on: Boolean, at: () -> Float, start: () -> Unit, move: (Float) -> Unit, end: (Int, Float) -> Unit): Modifier {
    val feel = LocalFeel.current; val moving = LocalMotion.current
    val a by rememberUpdatedState(at); val s by rememberUpdatedState(start); val m by rememberUpdatedState(move); val e by rememberUpdatedState(end)
    return if (!on || n < 2) this else pointerInput(n, moving) {
        awaitEachGesture {
            val down = awaitFirstDown(requireUnconsumed = false); g.touch(true, moving)
            try {
                val first = awaitHorizontalTouchSlopOrCancellation(down.id) { c, _ -> c.consume() } ?: return@awaitEachGesture
                val w = size.width / n.toFloat(); val last = (n - 1).toFloat(); val vt = VelocityTracker()
                var pos = a(); var gap = first.position.x / w - 0.5f - pos; var tick = pos.roundToInt(); var v = 0f
                s()
                fun to(c: PointerInputChange) {
                    vt.addPosition(c.uptimeMillis, c.position); gap *= 0.86f
                    val raw = c.position.x / w - 0.5f - gap; pos = raw.coerceIn(0f, last)
                    g.over = if (moving) rubber(raw - pos, 0.3f) else 0f; m(pos)
                    if (pos.roundToInt() != tick) { tick = pos.roundToInt(); feel("detent") }
                }
                try { to(first); if (horizontalDrag(first.id) { to(it); it.consume() }) v = vt.calculateVelocity().x / w }
                finally { g.free(); e((pos + (v * 0.12f).coerceIn(-0.7f, 0.7f)).roundToInt().coerceIn(0, n - 1), v) }
            } finally { g.touch(false, moving) }
        }
    }
}

/** A thing in two colours, one over the other, so it turns as the pill comes without being built again. */
@Composable
private fun Turns(amount: () -> Float, plain: @Composable () -> Unit, lit: @Composable () -> Unit) {
    Box(contentAlignment = Alignment.Center) {
        Box(Modifier.graphicsLayer { alpha = 1f - amount() }) { plain() }
        Box(Modifier.graphicsLayer { alpha = amount() }.clearAndSetSemantics { }) { lit() }
    }
}

/** The four tabs, floating. The pill and the screens are one movement: whichever a finger carries, the other goes with it. */
@Composable
internal fun TabBar(current: String, tabs: Tabs, pick: (String) -> Unit) {
    val P = LocalPalette.current; val scope = rememberCoroutineScope(); val g = remember { Glide(scope) }
    val here = TABS.any { it.id == current }; val shape = RoundedCornerShape(28.dp)
    val shown by androidx.compose.animation.core.animateFloatAsState(if (here) 1f else 0f, Springs.medium(), label = "pill")
    val tints = TABS.map { it.colour(P) }
    Box(
        Modifier.fillMaxWidth().navigationBarsPadding().padding(start = 12.dp, end = 12.dp, bottom = 8.dp).shadow(if (P.dark) 0.dp else 6.dp, shape).background(if (P.dark) P.bg3 else P.bg2, shape)
            .then(if (P.dark) Modifier else Modifier.border(1.dp, P.line, shape)).height(56.dp).padding(4.dp)
            .glides(TABS.size, g, tabs.free && here, { tabs.at }, tabs::grab, tabs::carry, tabs::drop)
            .drawBehind {
                val x = tabs.at.coerceIn(0f, TABS.size - 1f); val i = floor(x).toInt(); val c = lerp(tints[i], tints[minOf(i + 1, tints.lastIndex)], x - i)
                pill(x, TABS.size, g, c.copy(alpha = (if (P.dark) 0.24f else 0.15f) * shown.coerceIn(0f, 1f)), Color.Transparent)
            },
    ) {
        Row(Modifier.fillMaxSize()) {
            TABS.forEachIndexed { j, t ->
                val lit = { near(tabs.at, j) * shown.coerceIn(0f, 1f) }
                Column(
                    Modifier.weight(1f).fillMaxHeight().semantics { selected = t.id == current }.squish(t.label, sink = 0.9f, tilt = 0f, haptic = "tick") { pick(t.id) },
                    horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
                ) {
                    Box(Modifier.graphicsLayer { val k = lit() * (1f + 0.6f * g.lift.value); scaleX = 1f + 0.10f * k; scaleY = scaleX; translationY = -1.dp.toPx() * k }) {
                        Turns(lit, { Icon(t.icon, P.soft, 22.dp, 1.9f) }) { Icon(t.icon, tints[j], 22.dp, 2.1f) }
                    }
                    Spacer(Modifier.height(2.dp))
                    Turns(lit, { Txt(t.label, 12.sp, P.soft, FontWeight.SemiBold, lines = 1) }) { Txt(t.label, 12.sp, P.ink, FontWeight.SemiBold, lines = 1) }
                }
            }
        }
    }
}

/** A row of choices: what is picked changes as the pill is let go, or at a tap. */
@Composable
internal fun Seg(items: List<Pair<String, String>>, cur: String, modifier: Modifier = Modifier, small: Boolean = false, pick: (String) -> Unit) {
    val P = LocalPalette.current; val moving = LocalMotion.current; val scope = rememberCoroutineScope(); val g = remember { Glide(scope) }
    val i = items.indexOfFirst { it.first == cur }.coerceAtLeast(0); val now by rememberUpdatedState(i)
    val x = remember { Travel(i.toFloat()) }
    val bound = remember { intArrayOf(i) }
    val go = { to: Int, v: Float -> bound[0] = to; if (moving) x.go(scope, to.toFloat(), v, Springs.pill()) else x.to(to.toFloat()) }
    var asked by remember { mutableIntStateOf(0) }
    LaunchedEffect(i) { if (bound[0] != i) go(i, 0f) }
    // Let go at a choice that was not taken up: the pill goes back to the one that holds.
    LaunchedEffect(asked) { if (asked > 0) { delay(1500); if (!x.running && x.at != now.toFloat()) go(now, 0f) } }
    Box(
        modifier.fillMaxWidth().height(if (small) 36.dp else 44.dp).background(P.bg3, RoundedCornerShape(50)).padding(3.dp)
            .glides(items.size, g, true, { x.at }, { x.hold() }, { x.to(it) }) { to, v -> go(to, v); if (to != now) items.getOrNull(to)?.let { asked++; pick(it.first) } }
            .drawBehind { pill(x.at, items.size, g, P.bg2, if (P.dark) Color.Transparent else P.line) },
    ) {
        Row(Modifier.fillMaxSize()) {
            items.forEachIndexed { j, (v, l) ->
                val size = if (small) 13.sp else 14.sp
                Box(Modifier.weight(1f).fillMaxHeight().semantics { selected = v == cur }.squish(l, sink = 0.93f, tilt = 0f, haptic = "tick") { pick(v) }, contentAlignment = Alignment.Center) {
                    Turns({ near(x.at, j) }, { Txt(l, size, P.soft, FontWeight.SemiBold, lines = 1) }) { Txt(l, size, P.ink, FontWeight.SemiBold, lines = 1) }
                }
            }
        }
    }
}
