package app.health

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.snap
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.sign

/** The one thing that matters now: [key] tells one from the next, [can] whether it may be skipped. */
class LiveV(val key: String, val c: String, val icon: String, val t: String, val s: String, val says: String, val go: Go?, val can: Boolean, val bpm: Int? = null)

/** What the bar says: a strap recording first, then what is due, or that it was skipped for now. Null until Today has come. */
internal fun live(d: TodayData?, rec: Boolean, bpm: Int?, skipped: String?): LiveV? {
    if (rec) return LiveV("rec", "heart", "strap", "Recording", bpm?.let { "$it bpm" } ?: "Finding your pulse", "Recording. Open the strap", Go.href("#strap-live"), false, bpm)
    val n = d?.next ?: return null; val key = "${n.id}|${d.date}|${n.t}"
    if (n.id != "none" && key == skipped) return LiveV("skipped", "soft", n.icon, "Skipped for now", "Tap to bring it back", "Skipped: ${n.t}. Bring it back", null, false)
    return LiveV(key, n.c, n.icon.ifEmpty { "check" }, n.t, n.s.ifBlank { n.b }, "${n.t}. ${n.b}", n.go, n.id != "none")
}

/**
 * The slim bar over the tabs, on every screen: a tap does what it says, a push aside skips it, and + logs anything. The
 * one leaving is gone before the next comes in.
 */
@Composable
internal fun LiveBar(v: LiveV?, opening: Boolean, modifier: Modifier = Modifier, skip: (String?) -> Unit, go: (Go) -> Unit, log: () -> Unit) {
    val P = LocalPalette.current; val moving = LocalMotion.current; val feel = LocalFeel.current; val scope = rememberCoroutineScope()
    val x = remember { Animatable(0f) }; val now by rememberUpdatedState(v); val gone by rememberUpdatedState(skip)
    val shape = RoundedCornerShape(28.dp)
    // Thrown aside: it stays out of sight while the next one comes in.
    var out by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(v?.key) { if (v?.key == out) out = null }
    Row(
        modifier.fillMaxWidth().padding(horizontal = 12.dp).padding(bottom = 8.dp).shadow(if (P.dark) 0.dp else 6.dp, shape).background(if (P.dark) P.bg3 else P.bg2, shape)
            .then(if (P.dark) Modifier else Modifier.border(1.dp, P.line, shape)).heightIn(min = 56.dp).padding(4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier.weight(1f).clip(RoundedCornerShape(24.dp)).pointerInput(moving) {
                val vt = VelocityTracker()
                detectHorizontalDragGestures(
                    onDragStart = { vt.resetTracking() },
                    onDragCancel = { scope.launch { x.animateTo(0f, Springs.medium()) } },
                    onDragEnd = {
                        val s = vt.calculateVelocity().x; val cur = now
                        scope.launch {
                            if (cur?.can == true && (abs(x.value) > size.width * 0.3f || abs(s) > 900f * density && s * x.value > 0f)) {
                                feel("swipe")
                                // Bounds end it the moment it is out of sight, so the bar is never left empty while a spring settles.
                                val w = size.width.toFloat(); x.updateBounds(-w, w)
                                if (moving) x.animateTo(sign(x.value) * w * 1.3f, Springs.gone(), s)
                                out = cur.key; x.updateBounds(null, null); x.snapTo(0f); gone(cur.key)
                            } else x.animateTo(0f, Springs.medium(), s)
                        }
                    },
                ) { ch, dx ->
                    ch.consume(); vt.addPosition(ch.uptimeMillis, ch.position)
                    // What cannot be skipped gives a little and comes back.
                    scope.launch { x.snapTo(x.value + if (now?.can == true) dx else dx * 0.2f) }
                }
            }.graphicsLayer { translationX = x.value; alpha = 1f - 0.6f * (abs(x.value) / size.width.coerceAtLeast(1f)).coerceIn(0f, 1f) },
        ) {
            AnimatedContent(
                v, contentKey = { it?.key }, label = "live", contentAlignment = Alignment.CenterStart,
                transitionSpec = {
                    if (!moving) fadeIn(snap()) togetherWith fadeOut(snap())
                    else (slideInVertically(Springs.medium()) { it } + fadeIn(androidx.compose.animation.core.tween(150, if (initialState?.key == out) 0 else 90))) togetherWith (slideOutVertically(Springs.medium()) { -it / 2 } + fadeOut(androidx.compose.animation.core.tween(90)))
                },
            ) { n ->
                if (n == null) Box(Modifier.fillMaxWidth().height(48.dp)) else {
                    val c = if (n.c == "soft") P.soft else P.named(n.c)
                    Row(
                        Modifier.fillMaxWidth().graphicsLayer { alpha = if (n.key == out) 0f else 1f }.squish(n.says, sink = 0.97f, tilt = 0f) { if (n.go != null) go(n.go) else { out = null; skip(null) } }
                            .then(if (n.can) Modifier.semantics { customActions = listOf(CustomAccessibilityAction("Skip for now") { skip(n.key); true }) } else Modifier)
                            .heightIn(min = 48.dp).padding(start = 4.dp, end = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        val lean = LocalLean.current
                        Box(Modifier.size(40.dp).graphicsLayer { if (n.bpm != null && moving) { val b = 1f + 0.12f * beat(lean.clock.doubleValue, n.bpm); scaleX = b; scaleY = b } }.background(c.copy(alpha = 0.15f), CircleShape), contentAlignment = Alignment.Center) { Icon(n.icon, c, 20.dp, 2f) }
                        Spacer(Modifier.width(12.dp))
                        Column(Modifier.weight(1f)) {
                            Txt(n.t, 14.sp, P.ink, FontWeight.SemiBold, lines = 1)
                            if (n.s.isNotBlank()) Txt(n.s, 12.sp, P.soft, lines = 1, tnum = true)
                        }
                    }
                }
            }
        }
        // While the log is on its way the plus has turned a quarter: the tap was heard.
        val turn by androidx.compose.animation.core.animateFloatAsState(if (opening) 90f else 0f, Springs.medium(), label = "plus")
        Box(Modifier.size(48.dp).squish("Log something", sink = 0.88f, tilt = 0f) { log() }.background(P.accent, CircleShape), contentAlignment = Alignment.Center) {
            Icon("plus", P.onAccent, 24.dp, 2.6f, Modifier.graphicsLayer { rotationZ = turn })
        }
    }
}
