package app.health

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitHorizontalTouchSlopOrCancellation
import androidx.compose.foundation.gestures.horizontalDrag
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * What you picked, shown at once, while the page catches up. An answer to an earlier pick never moves it back; only if
 * the page has not agreed after two seconds does what it says win.
 */
@Stable
internal class Picked<T>(first: T) {
    var v by mutableStateOf(first); private set
    var mine by mutableStateOf<T?>(null); private set
    fun pick(x: T) { v = x; mine = x }
    fun told(x: T) { v = x; mine = null }
}

@Composable
internal fun <T> rememberPicked(told: T): Picked<T> {
    val p = remember { Picked(told) }
    LaunchedEffect(told, p.mine) {
        if (p.mine != null && p.mine != told) delay(2000)
        p.told(told)
    }
    return p
}

/** Where a sliding pill is, counted in places from the left. */
@Stable
internal class PillState(at: Int) {
    /** The place picked now, or -1 with none (You is open). */
    var on = at
    val x = Animatable(at.toFloat())
    /** A finger is sliding it: nothing else moves it. */
    var held by mutableStateOf(false)
}

/** The pill springs to place [i], unless a finger has it. */
@Composable
internal fun rememberPill(i: Int): PillState {
    val p = remember { PillState(maxOf(0, i)) }
    androidx.compose.runtime.SideEffect { p.on = i }
    LaunchedEffect(i, p.held) { if (i >= 0 && !p.held) p.x.animateTo(i.toFloat(), spring(dampingRatio = 0.68f, stiffness = 460f)) }
    return p
}

/**
 * The one way every pill in the app slides: it follows the finger, the screen changes as it crosses each place
 * ([over], with a detent), and letting go keeps the place it is on ([done]). A sideways slide only: a list the switch
 * sits in still scrolls, and a tap still picks.
 */
internal fun Modifier.pillSlide(p: PillState, n: Int, over: (Int) -> Unit, done: (Int) -> Unit): Modifier = composed {
    val scope = rememberCoroutineScope(); val feel = LocalFeel.current
    val overNow by rememberUpdatedState(over); val doneNow by rememberUpdatedState(done)
    pointerInput(n) {
        if (n < 2) return@pointerInput
        awaitEachGesture {
            val down = awaitFirstDown(requireUnconsumed = false)
            val w = size.width.toFloat() / n
            fun place(px: Float) = (px / w - 0.5f).coerceIn(0f, n - 1f)
            var at = p.on
            val from = at
            fun move(px: Float) {
                val f = place(px)
                scope.launch { p.x.animateTo(f, spring(dampingRatio = 0.9f, stiffness = 1600f)) }
                // Past the middle by a little, so a finger resting on the line between two does not flicker.
                if (abs(f - at) > 0.56f) { at = f.roundToInt(); feel("detent"); overNow(at) }
            }
            val start = awaitHorizontalTouchSlopOrCancellation(down.id) { ch, _ -> ch.consume() } ?: return@awaitEachGesture
            p.held = true
            try {
                move(start.position.x)
                horizontalDrag(start.id) { ch -> ch.consume(); move(ch.position.x) }
            } finally {
                if (at != from) doneNow(at)
                p.held = false
            }
        }
    }
}

/**
 * A row of choices on a track, with a pill you can tap along or slide. [over] is called as the pill crosses a choice,
 * so what is under it can change with the finger; [pick] once, when a choice is made.
 */
@Composable
internal fun Seg(items: List<Pair<String, String>>, cur: String, modifier: Modifier = Modifier, small: Boolean = false, over: (String) -> Unit = {}, pick: (String) -> Unit) {
    val P = LocalPalette.current
    val on = rememberPicked(cur)
    val i = items.indexOfFirst { it.first == on.v }.coerceAtLeast(0)
    val pill = rememberPill(i)
    BoxWithConstraints(modifier.fillMaxWidth().height(if (small) 34.dp else 40.dp).background(P.bg3, RoundedCornerShape(50)).padding(3.dp)) {
        val w = maxWidth / items.size.coerceAtLeast(1)
        Box(
            Modifier.width(w).fillMaxHeight().graphicsLayer {
                translationX = pill.x.value * w.toPx()
                val st = (abs(pill.x.velocity) * 0.05f).coerceAtMost(0.2f); scaleX = 1f + st; scaleY = 1f - st * 0.3f
                shadowElevation = if (P.dark) 0f else 2f * density; shape = RoundedCornerShape(50); clip = true
            }.background(P.bg2)
        )
        Row(Modifier.fillMaxSize().pillSlide(pill, items.size, over = { items.getOrNull(it)?.first?.let { v -> on.pick(v); over(v) } }, done = { items.getOrNull(it)?.first?.let(pick) })) {
            items.forEach { (v, l) ->
                Box(Modifier.width(w).fillMaxHeight().squish(l, sink = 0.93f, tilt = 0f, haptic = "tick") { on.pick(v); over(v); pick(v) }, contentAlignment = Alignment.Center) {
                    Txt(l, if (small) 13.sp else 14.sp, if (v == on.v) P.ink else P.soft, FontWeight.SemiBold, lines = 1)
                }
            }
        }
    }
}

/** While a part you moved to is on its way from the page: its cards' shapes, breathing, instead of an empty screen. */
@Composable
internal fun PartWait() {
    val P = LocalPalette.current; val moving = LocalMotion.current
    val a = remember { Animatable(0f) }
    // Nothing for the first moment, so a part that is ready at once never flashes them.
    LaunchedEffect(Unit) { delay(120); while (moving) { a.animateTo(1f, androidx.compose.animation.core.tween(700)); a.animateTo(0.45f, androidx.compose.animation.core.tween(700)) }; a.snapTo(0.8f) }
    androidx.compose.foundation.layout.Column(Modifier.graphicsLayer { alpha = a.value }, verticalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(12.dp)) {
        for (h in listOf(168.dp, 96.dp, 96.dp)) Box(Modifier.fillMaxWidth().height(h).background(P.bg3, RoundedCornerShape(22.dp)))
    }
}
