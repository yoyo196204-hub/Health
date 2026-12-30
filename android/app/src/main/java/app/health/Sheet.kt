package app.health

import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.gestures.draggable
import androidx.compose.animation.AnimatedVisibilityScope
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.exponentialDecay
import androidx.compose.animation.core.spring
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.horizontalDrag
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.roundToInt

// ---------- the figures, as the page hands them over (native.js shellSheet) ----------

/** What a sheet drawn by the shell shows: the weigh-in, or the log. */
sealed interface SheetData

class WeighData(
    val s: String, val k: String, val days: List<Pair<String, String>>, val title: String, val hint: String, val v: Float, val base: Float,
    val step: Float, val unit: String, val lo: Float, val hi: Float, val first: Boolean, val last: String, val has: Boolean, val save: String,
) : SheetData {
    val isW get() = s == "weights"
    companion object {
        fun of(o: JSONObject): WeighData {
            val d = o.optJSONArray("days")
            return WeighData(
                o.optString("s", "weights"), o.optString("k"),
                if (d == null) emptyList() else (0 until d.length()).mapNotNull { i -> d.optJSONArray(i)?.let { it.optString(0) to it.optString(1) } },
                o.optString("title"), o.optString("hint"), o.optDouble("v", 70.0).toFloat(), o.optDouble("base", 70.0).toFloat(),
                o.optDouble("step", 0.1).toFloat().coerceAtLeast(0.05f), o.optString("unit"), o.optDouble("lo", 30.0).toFloat(), o.optDouble("hi", 250.0).toFloat(),
                o.optBoolean("first"), o.optString("last"), o.optBoolean("has"), o.optString("save", "Save"),
            )
        }
    }
}

private fun one(v: Float): String = ((v * 10f).roundToInt() / 10f).let { if (it % 1f == 0f) it.toInt().toString() else it.toString() }
private fun signed(d: Float): String = (if (d > 0) "+" else if (d < 0) "−" else "") + one(abs(d))

/** The line under the number, in the page's own words (view-today.js wgNote). */
internal fun weighNote(w: WeighData, v: Float, touched: Boolean): String {
    val d = v - w.base
    val head = when {
        w.first && !touched -> "Your first ${if (w.isW) "weigh-in" else "waist"}: spin the dial or tap the number"
        w.first -> "Your first ${if (w.isW) "weigh-in" else "waist"}: ${one(v)} ${w.unit}"
        w.isW -> "${if (abs(d) < 0.05f) "On" else "${signed(d)} kg from"} your trend of ${one(w.base)} kg"
        else -> "${if (abs(d) < 0.25f) "Same as" else "${signed(d)} cm from"} the last, ${one(w.base)} cm"
    }
    return if (w.last.isNotBlank() && !(w.first)) "$head · last ${w.last}" else head
}

// ---------- the sheet ----------

/**
 * A sheet that rises from the bottom over whatever is on screen, on a spring; drag it down, by its handle or from the top of its list, or tap
 * outside it, to put it away. The page keeps the sheet's place in history, so the back gesture closes it too. It is
 * drawn inside an AnimatedVisibility (Shell.kt), which plays its rise and its fall.
 */
@Composable
fun BoxScope.Sheet(av: AnimatedVisibilityScope, close: () -> Unit, content: @Composable () -> Unit) {
    val P = LocalPalette.current; val scope = rememberCoroutineScope(); val moving = LocalMotion.current
    val drag = remember { Animatable(0f) }
    var h by remember { mutableFloatStateOf(1f) }
    fun drop(v: Float) { if (drag.value > h * 0.3f || (v > 1400f && drag.value > 0f)) close() else scope.launch { drag.animateTo(0f, Springs.medium()) } }
    fun pull(dy: Float) { scope.launch { drag.snapTo((drag.value + dy).coerceAtLeast(0f)) } }
    // The phone's back gesture draws the sheet down with the finger, and it goes, or springs back, as you let go.
    var going by remember { mutableStateOf(false) }
    androidx.activity.compose.PredictiveBackHandler(enabled = !going) { events ->
        try {
            events.collect { e -> if (moving) drag.snapTo(h * 0.3f * e.progress) }
            going = true; close()
            // Still here a moment later: something else was put away first, so it comes back up.
            scope.launch { delay(900); going = false; drag.animateTo(0f, Springs.medium()) }
        } catch (e: kotlin.coroutines.cancellation.CancellationException) { scope.launch { drag.animateTo(0f, Springs.bouncy()) }; throw e }
    }
    // A list in the sheet pulled down past its top takes the sheet with it.
    val list = remember {
        object : NestedScrollConnection {
            override fun onPreScroll(available: Offset, source: NestedScrollSource) = if (source == NestedScrollSource.UserInput && available.y < 0f && drag.value > 0f) { val u = maxOf(available.y, -drag.value); pull(u); Offset(0f, u) } else Offset.Zero
            override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource) = if (source == NestedScrollSource.UserInput && available.y > 0f) { pull(available.y); Offset(0f, available.y) } else Offset.Zero
            override suspend fun onPreFling(available: Velocity) = if (drag.value > 0f) { drop(available.y); available } else Velocity.Zero
        }
    }
    with(av) {
        Box(
            Modifier.matchParentSize()
                .animateEnterExit(enter = if (moving) fadeIn(Springs.light()) else EnterTransition.None, exit = if (moving) fadeOut(Springs.gone()) else ExitTransition.None)
                .graphicsLayer { alpha = 1f - (drag.value / h).coerceIn(0f, 1f) * 0.7f }
                .background(Color.Black.copy(alpha = if (P.dark) 0.55f else 0.38f))
                .pointerInput(Unit) { detectTapGestures { close() } }
                .semantics { contentDescription = "Close" },
        )
        Column(
            Modifier.align(Alignment.BottomCenter).widthIn(max = 680.dp).fillMaxWidth()
                .animateEnterExit(
                    enter = if (moving) slideInVertically(Springs.open()) { it } else EnterTransition.None,
                    exit = if (moving) slideOutVertically(Springs.gone()) { it } else ExitTransition.None,
                )
                .graphicsLayer { translationY = drag.value; h = size.height.coerceAtLeast(1f) }
                .background(P.bg2, RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp))
                .pointerInput(Unit) { detectTapGestures { } }
                .draggable(rememberDraggableState { pull(it) }, Orientation.Vertical, onDragStopped = { drop(it) }).nestedScroll(list)
                .windowInsetsPadding(WindowInsets.navigationBars.union(WindowInsets.ime))
                .padding(horizontal = 20.dp).padding(bottom = 16.dp),
        ) {
            Box(Modifier.fillMaxWidth().height(30.dp).semantics { contentDescription = "Drag down to close" }, contentAlignment = Alignment.Center) {
                Box(Modifier.width(40.dp).height(5.dp).background(P.faint.copy(alpha = 0.6f), CircleShape))
            }
            content()
        }
    }
}

/**
 * The scale and the tape: the number, large, set with a thumb on the ruler (a detent at each step, and a flick that
 * runs on and settles), with − and + that repeat while held, or typed after a tap on it. It starts at your last
 * reading and says how far from your trend it is.
 */
@Composable
fun WeighSheet(w: WeighData, go: (Go) -> Unit) {
    val P = LocalPalette.current; val feel = LocalFeel.current
    var v by remember(w.s, w.k) { mutableFloatStateOf(w.v.coerceIn(w.lo, w.hi)) }
    var touched by remember(w.s, w.k) { mutableStateOf(false) }
    var typing by remember(w.s, w.k) { mutableStateOf(false) }
    val snap = { x: Float -> ((x / w.step).roundToInt() * w.step).coerceIn(w.lo, w.hi) }
    fun set(x: Float) { val n = snap(x); if (n != v) { v = n; touched = true } }
    val c = if (w.isW) P.body else P.fuel

    Column {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Chip(if (w.isW) "body" else "tape", c, size = 38.dp)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Txt(w.title, 21.sp, P.ink, FontWeight.Bold)
                Txt(w.hint, 12.5.sp, P.soft, lines = 2)
            }
        }
        if (w.days.size > 1) { Spacer(Modifier.height(14.dp)); Seg(w.days, w.k, small = true) { if (it != w.k) go(Go.act("wgday", "v" to it)) } }
        Spacer(Modifier.height(16.dp))
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
            Stepper("−", "Less") { set(v - w.step); feel("tick") }
            Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                if (typing) TypeIn(w, v, { set(it) }) { typing = false }
                else Row(Modifier.squish("${one(v)} ${w.unit}. Tap to type it", sink = 0.95f, tilt = 0f) { typing = true }, verticalAlignment = Alignment.Bottom) {
                    Txt(if (w.first && !touched) "–" else one(v), 46.sp, P.ink, FontWeight.Bold, tnum = true, lines = 1, spacing = (-1).sp)
                    Spacer(Modifier.width(4.dp))
                    Txt(w.unit, 18.sp, P.soft, FontWeight.SemiBold, modifier = Modifier.padding(bottom = 8.dp))
                }
            }
            Stepper("+", "More") { set(v + w.step); feel("tick") }
        }
        Spacer(Modifier.height(10.dp))
        Ruler(w, v, c) { set(it) }
        Spacer(Modifier.height(10.dp))
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { Txt(weighNote(w, v, touched), 13.sp, P.soft, tnum = true, lines = 2) }
        Spacer(Modifier.height(18.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (w.has) Box(Modifier.squish("Remove", sink = 0.93f) { go(Go.act("wgnat", "do" to "wgdel", "k" to w.k, "v" to one(v))) }
                .border(1.2.dp, P.line, RoundedCornerShape(16.dp)).padding(horizontal = 18.dp, vertical = 13.dp)) { Txt("Remove", 15.sp, P.bad, FontWeight.SemiBold) }
            Spacer(Modifier.weight(1f))
            Box(
                Modifier.squish(w.save, sink = 0.95f) { feel("ok"); go(Go.act("wgnat", "do" to "wgsave", "k" to w.k, "v" to if (w.first && !touched) "" else one(v))) }
                    .background(c, RoundedCornerShape(16.dp)).padding(horizontal = 26.dp, vertical = 13.dp),
            ) { Txt(w.save, 15.sp, if (P.dark) P.bg else Color.White, FontWeight.Bold, lines = 1) }
        }
    }
}

/** − or +: a tap steps once; held, it repeats, slowly at first and then faster. */
@Composable
private fun Stepper(t: String, label: String, step: () -> Unit) {
    val P = LocalPalette.current; val scope = rememberCoroutineScope(); val now by rememberUpdatedState(step)
    var held by remember { mutableStateOf(false) }
    Box(
        Modifier.size(54.dp).graphicsLayer { val s = if (held) 0.9f else 1f; scaleX = s; scaleY = s }.background(P.bg3, CircleShape)
            .semantics { contentDescription = label }
            .pointerInput(Unit) {
                awaitEachGesture {
                    awaitFirstDown(); held = true; now()
                    val job = scope.launch { delay(420); var gap = 120L; while (true) { now(); delay(gap); gap = (gap * 0.88f).toLong().coerceAtLeast(45L) } }
                    do { val e = awaitPointerEvent() } while (e.changes.any { it.pressed })
                    job.cancel(); held = false
                }
            },
        contentAlignment = Alignment.Center,
    ) { Txt(t, 26.sp, P.ink, FontWeight.Medium) }
}

/**
 * The ruler: a tick at each step, longer at each whole one, numbered every 1 kg (2 cm). It follows the thumb exactly,
 * between ticks too, with a detent at each one crossed; a flick runs on, slowing, and comes to rest on a tick.
 */
@Composable
private fun Ruler(w: WeighData, v: Float, c: Color, set: (Float) -> Unit) {
    val P = LocalPalette.current; val feel = LocalFeel.current; val scope = rememberCoroutineScope(); val tm = androidx.compose.ui.text.rememberTextMeasurer()
    val cur by rememberUpdatedState(v)
    val px = 11.dp   // one step on the ruler
    val lo = w.lo / w.step; val hi = w.hi / w.step
    // Where the ruler is, in steps: continuous while it moves, a whole step at rest.
    val pos = remember(w.s, w.k) { Animatable(v / w.step).apply { updateBounds(lo, hi) } }
    var held by remember { mutableStateOf(false) }
    // Set by − and + or typed: the ruler glides there.
    LaunchedEffect(v) { if (!held && abs(pos.value - v / w.step) >= 0.5f) pos.animateTo(v / w.step, Springs.track()) }
    fun follow(p: Float) { val n = p.roundToInt() * w.step; if (abs(n - cur) >= w.step / 2) { set(n); feel("detent") } }
    Canvas(
        Modifier.fillMaxWidth().height(74.dp).semantics { contentDescription = "Ruler, ${one(v)} ${w.unit}. Drag to set" }
            .pointerInput(w.s, w.k) {
                val stepPx = px.toPx()
                awaitEachGesture {
                    val down = awaitFirstDown(); held = true
                    scope.launch { pos.stop() }
                    val vt = VelocityTracker(); vt.addPosition(down.uptimeMillis, down.position)
                    horizontalDrag(down.id) { ch ->
                        vt.addPosition(ch.uptimeMillis, ch.position)
                        val to = (pos.value - ch.positionChange().x / stepPx).coerceIn(lo, hi); ch.consume()
                        scope.launch { pos.snapTo(to) }; follow(to)
                    }
                    val vs = -vt.calculateVelocity().x / stepPx
                    scope.launch {
                        if (abs(vs) > 30f) pos.animateDecay(vs, exponentialDecay(frictionMultiplier = 2.2f)) { follow(value) }
                        pos.animateTo(pos.value.roundToInt().toFloat(), Springs.track())
                        follow(pos.value); held = false
                    }
                }
            },
    ) {
        val stepPx = px.toPx(); val mid = size.width / 2; val n = (size.width / stepPx / 2).toInt() + 2
        val per = if (w.isW) 10 else 4   // steps to a numbered tick: 1 kg, 2 cm
        val at = pos.value; val base = at.roundToInt()
        for (i in -n..n) {
            val idx = base + i; val x = mid + (idx - at) * stepPx; val major = idx % per == 0; val half = idx % (per / 2) == 0
            if (idx * w.step < w.lo - 1e-3f || idx * w.step > w.hi + 1e-3f) continue
            val fade = 1f - (abs(x - mid) / mid).coerceIn(0f, 1f)
            val len = when { major -> 26.dp.toPx(); half -> 17.dp.toPx(); else -> 10.dp.toPx() }
            drawLine(P.soft.copy(alpha = 0.2f + 0.6f * fade), Offset(x, 8.dp.toPx()), Offset(x, 8.dp.toPx() + len), (if (major) 2f else 1.3f) * density, StrokeCap.Round)
            if (major) {
                val t = tm.measure(one(idx * w.step), TextStyle(fontSize = 11.sp, color = P.soft.copy(alpha = 0.35f + 0.65f * fade)))
                drawText(t, topLeft = Offset(x - t.size.width / 2, 40.dp.toPx()))
            }
        }
        // The needle: where the number is.
        drawLine(c, Offset(mid, 2.dp.toPx()), Offset(mid, 40.dp.toPx()), 3.5f * density, StrokeCap.Round)
        drawCircle(c, 4.dp.toPx(), Offset(mid, 2.dp.toPx()))
    }
}

/** The number typed: the keyboard's Done keeps it, if it is a number in range. */
@Composable
private fun TypeIn(w: WeighData, v: Float, set: (Float) -> Unit, done: () -> Unit) {
    val P = LocalPalette.current
    var t by remember { mutableStateOf(if (w.first) "" else one(v)) }
    val fr = remember { FocusRequester() }
    LaunchedEffect(Unit) { fr.requestFocus() }
    fun keep() { t.replace(',', '.').toFloatOrNull()?.takeIf { it in w.lo..w.hi }?.let(set); done() }
    BasicTextField(
        t, { t = it.filter { ch -> ch.isDigit() || ch == '.' || ch == ',' }.take(5) },
        Modifier.width(150.dp).focusRequester(fr).background(P.bg3, RoundedCornerShape(14.dp)).padding(vertical = 6.dp),
        textStyle = TextStyle(fontSize = 40.sp, fontWeight = FontWeight.Bold, color = P.ink, textAlign = TextAlign.Center, fontFeatureSettings = "tnum"),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Done),
        keyboardActions = KeyboardActions(onDone = { keep() }),
        singleLine = true,
    )
}

/**
 * Where a sheet is drawn over the native screens (Shell.kt): it rises when the page opens one, and falls when the
 * page closes it, still showing what it showed.
 */
@Composable
fun SheetHost(w: SheetData?, modifier: Modifier = Modifier, go: (Go) -> Unit) {
    val shown = remember { mutableStateOf<SheetData?>(null) }
    if (w != null) shown.value = w
    androidx.compose.animation.AnimatedVisibility(w != null, modifier, enter = EnterTransition.None, exit = ExitTransition.None) {
        Box(Modifier.fillMaxSize()) {
            // The evidence is a page of its own in the page's history (#why-…), so it closes by going back; the others are pop-ups.
            shown.value?.let { d -> Sheet(this@AnimatedVisibility, { go(Go.act(if (d is WhyData) "close" else "popclose")) }) {
                when (d) { is WeighData -> WeighSheet(d, go); is LogData -> LogSheet(d, go); is WhyData -> WhySheet(d); is GenData -> GenSheet(d, go) }
            } }
        }
    }
}
