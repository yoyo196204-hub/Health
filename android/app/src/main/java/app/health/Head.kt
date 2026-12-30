package app.health

import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.scrollable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.isTraversalGroup
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.traversalIndex
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.util.lerp
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

/** A ring that leaves its card for the top of the screen as it scrolls by: how it is drawn (told how far it has flown), and the figure that then stands beside it. */
class Orb(val id: String, val v: String, val ring: @Composable (flown: () -> Float) -> Unit)

/** How far a screen's top has folded, and where its rings sit and fly to. */
@Stable
class HeadState(val scroll: ScrollState) {
    internal var tall by mutableFloatStateOf(0f)
    internal var low by mutableFloatStateOf(0f)
    internal var box: LayoutCoordinates? = null
    internal val spots = mutableStateMapOf<String, Rect>()
    internal val slots = mutableStateMapOf<String, Rect>()

    /** 0 open, 1 folded. */
    fun p(): Float = if (tall <= low) 0f else (scroll.value / (tall - low)).coerceIn(0f, 1f)
    /** How far a ring has flown, 0 in its card and 1 in the top. One that could not finish on a short screen stays home. */
    fun fly(id: String): Float {
        val r = spots[id] ?: return 0f
        val from = (r.top - low - r.height * 0.25f).coerceAtLeast(0f); val way = r.height * 0.95f
        return if (scroll.maxValue == Int.MAX_VALUE || scroll.maxValue < from + way) 0f else ((scroll.value - from) / way).coerceIn(0f, 1f)
    }
}

/** A ring's own place in its card: hidden there while it is in flight. */
@Composable
internal fun OrbHome(head: HeadState, orb: Orb, modifier: Modifier = Modifier) {
    DisposableEffect(orb.id) { onDispose { head.spots.remove(orb.id) } }
    Box(modifier.onGloballyPositioned { c ->
        val b = head.box?.takeIf { it.isAttached } ?: return@onGloballyPositioned
        val r = b.localBoundingBoxOf(c, clipBounds = false).translate(0f, head.scroll.value.toFloat())
        val was = head.spots[orb.id]
        if (was == null || (r.topLeft - was.topLeft).getDistance() > 0.5f || r.size != was.size) head.spots[orb.id] = r
    }.graphicsLayer { alpha = if (head.fly(orb.id) > 0f) 0f else 1f }) { orb.ring { 0f } }
}

/** A ring in the top, in dp, and the folded title, in sp. */
private const val ORB = 30
private const val FOLDED = 18.5f

/**
 * A screen under a top that folds as it scrolls. Open, it is a large title with a line over or under it; folded, the
 * title is small beside the screen's rings, and what is [pin]ned (the switch between its parts) stays in reach. A finger
 * on the top scrolls the screen too. [again] going up sends it back to its beginning; [part] is what is shown under it. Every tab and page has this one top, so their titles and buttons line up.
 */
@Composable
fun Headed(
    title: String, modifier: Modifier = Modifier, again: Int = 0, part: Any? = null, over: String = "", under: String = "", size: TextUnit = 30.sp,
    lead: (@Composable () -> Unit)? = null, orbs: List<Orb> = emptyList(), pin: (@Composable () -> Unit)? = null, touch: Modifier = Modifier,
    scroll: ScrollState = rememberScrollState(), trail: @Composable RowScope.() -> Unit = {}, body: @Composable (HeadState) -> Unit,
) {
    val P = LocalPalette.current; val moving = LocalMotion.current
    val head = remember(scroll) { HeadState(scroll) }
    val scope = rememberCoroutineScope()
    val first = remember { again }
    LaunchedEffect(again) { if (again != first) { if (moving) scroll.animateScrollTo(0, Springs.heavy()) else scroll.scrollTo(0) } }
    // Another part under the same top starts at its beginning, the top staying folded if it was.
    val part0 = remember { arrayOf(part) }
    LaunchedEffect(part) { if (part != part0[0]) { part0[0] = part; val to = (head.tall - head.low).roundToInt().coerceAtLeast(0); if (scroll.value > to) { if (moving) scroll.animateScrollTo(to, Springs.heavy()) else scroll.scrollTo(to) } } }

    Layout(contents = listOf(
        {
            Layout(
                contents = listOf<@Composable () -> Unit>(
                    { if (over.isNotBlank()) Box(Modifier.graphicsLayer { alpha = (1f - 2.2f * head.p()).coerceAtLeast(0f) }) { Eyebrow(over) } },
                    { Txt(title, size, P.ink, FontWeight.Bold, spacing = (-0.4).sp, lines = 2, modifier = Modifier.semantics { heading() }) },
                    { if (under.isNotBlank()) Txt(under, 13.5.sp, P.soft, FontWeight.Medium, tnum = true, lines = 1, modifier = Modifier.graphicsLayer { alpha = (1f - 2.2f * head.p()).coerceAtLeast(0f) }) },
                    { lead?.invoke() },
                    { Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp), content = trail) },
                    { if (orbs.isNotEmpty()) OrbRow(head, orbs) { scope.launch { if (moving) scroll.animateScrollTo(0, Springs.heavy()) else scroll.scrollTo(0) } } },
                    { pin?.invoke() },
                ),
                modifier = touch.semantics { isTraversalGroup = true; traversalIndex = -1f }.scrollable(scroll, Orientation.Vertical, reverseDirection = true).drawBehind {
                    drawRect(P.bg)
                    // What passes under the top fades into it instead of being cut off.
                    val k = (scroll.value / 24.dp.toPx()).coerceIn(0f, 1f); val h = 14.dp.toPx()
                    if (k > 0f) drawRect(Brush.verticalGradient(listOf(P.bg.copy(alpha = k), P.bg.copy(alpha = 0f)), this.size.height - 1f, this.size.height + h), Offset(0f, this.size.height - 1f), Size(this.size.width, h))
                },
            ) { (ov, ti, un, le, tr, ob, pi), c ->
                val w = c.maxWidth; val pad = 16.dp.roundToPx(); val gap = 8.dp.roundToPx(); val free = Constraints()
                val leadP = le.firstOrNull()?.measure(free); val lw = leadP?.let { it.width - gap } ?: 0
                val trailP = tr.first().measure(free)
                val room = (w - 2 * pad - lw).coerceAtLeast(0); val text = Constraints(maxWidth = (room - (if (trailP.width > 0) trailP.width + gap else 0)).coerceAtLeast(0))
                val overP = ov.firstOrNull()?.measure(Constraints(maxWidth = room)); val titleP = ti.first().measure(text); val underP = un.firstOrNull()?.measure(text)
                val orbP = ob.firstOrNull()?.measure(free); val pinP = pi.firstOrNull()?.measure(Constraints(minWidth = w - 2 * pad, maxWidth = w - 2 * pad))
                val oh = overP?.height ?: 0; val uh = underP?.height ?: 0
                val block = oh + titleP.height + uh; val top = (if (lead == null) 14 else 8).dp.roundToPx(); val open = maxOf(block, 44.dp.roundToPx())
                val bar = 46.dp.roundToPx(); val edge = 4.dp.roundToPx()
                val tall = (top + open + 12.dp.roundToPx() + (pinP?.let { it.height + 12.dp.roundToPx() } ?: 0)).toFloat()
                val low = (edge + bar + edge + (pinP?.let { it.height + gap } ?: 0)).toFloat()
                if (head.tall != tall) head.tall = tall
                if (head.low != low) head.low = low
                val q = head.p()
                fun mix(a: Float, b: Float) = lerp(a, b, q).roundToInt()
                layout(w, lerp(tall, low, q).roundToInt()) {
                    val y0 = top + (open - block) / 2
                    // The buttons sit on the title's own line, or by the middle of the title and the line under it.
                    val mid = if (uh > 0) y0 + block / 2f else y0 + oh + titleP.height / 2f
                    val shut = edge + bar / 2f
                    overP?.placeWithLayer(pad + lw, y0) { translationY = -q * oh }
                    underP?.placeWithLayer(pad + lw, y0 + oh + titleP.height) { translationY = -q * (oh + uh) }
                    val k = minOf(FOLDED / size.value, bar.toFloat() / titleP.height)
                    titleP.placeWithLayer(pad + lw, y0 + oh) {
                        transformOrigin = TransformOrigin(0f, 0f)
                        val s = lerp(1f, k, q); scaleX = s; scaleY = s
                        translationY = (shut - titleP.height * k / 2f - (y0 + oh)) * q
                        val f = orbs.firstOrNull()?.let { head.fly(it.id) } ?: 0f
                        if (f > 0f && orbP != null) {
                            // Beside its rings if there is room for both, else it gives way to them.
                            val by = orbP.width + 12.dp.toPx()
                            if (by + titleP.width * k <= text.maxWidth) translationX = by * f else alpha = (1f - 1.8f * f).coerceAtLeast(0f)
                        }
                    }
                    leadP?.let { it.place(pad - 12.dp.roundToPx(), mix(mid - it.height / 2f, shut - it.height / 2f)) }
                    trailP.place(w - pad - trailP.width, mix(mid - trailP.height / 2f, shut - trailP.height / 2f))
                    // On a very narrow screen the rings draw in to fit beside the buttons.
                    orbP?.placeWithLayer(pad + lw, (shut - orbP.height / 2f).roundToInt()) { transformOrigin = TransformOrigin(0f, 0.5f); val s = minOf(1f, text.maxWidth.toFloat() / orbP.width); scaleX = s; scaleY = s }
                    pinP?.place(pad, mix(top + open + 12.dp.toPx(), (edge + bar + edge).toFloat()))
                }
            }
        },
        {
            Box(Modifier.fillMaxSize().verticalScroll(scroll).layout { m, c ->
                val p = m.measure(c); val t = head.tall.roundToInt()
                layout(p.width, p.height + t) { p.place(0, t) }
            }) { body(head) }
        },
        { orbs.forEach { Flight(head, it) } },
    ), modifier = modifier.fillMaxSize().semantics { isTraversalGroup = true }.onPlaced { head.box = it }) { (top, screen, flying), c ->
        val t = top.first().measure(c.copy(minWidth = 0, minHeight = 0)); val s = screen.first().measure(c)
        val f = flying.map { it.measure(Constraints()) }
        layout(c.maxWidth, c.maxHeight) { s.place(0, 0); t.place(0, 0, 1f); f.forEach { it.place(0, 0, 2f) } }
    }
}

/** Back, at the left of a page's top. */
@Composable
fun BackButton(back: () -> Unit) {
    val P = LocalPalette.current
    Box(Modifier.size(44.dp).squish("Back", sink = 0.88f, tilt = 0f) { back() }, contentAlignment = Alignment.Center) { Icon("back", P.ink, 22.dp) }
}

private operator fun <T> List<T>.component6() = this[5]
private operator fun <T> List<T>.component7() = this[6]

/** The rings' places in the folded top, each with its figure, which comes in as its ring lands. A tap goes back up to them. */
@Composable
private fun OrbRow(head: HeadState, orbs: List<Orb>, up: () -> Unit) {
    val P = LocalPalette.current
    val there by remember(orbs) { derivedStateOf { head.fly(orbs[0].id) > 0.6f } }
    Row(Modifier.then(if (there) Modifier.squish("Back to the top", sink = 0.94f, tilt = 0f) { up() } else Modifier.clearAndSetSemantics { }), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        orbs.forEach { o ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Spacer(Modifier.size(ORB.dp).onGloballyPositioned { c ->
                    val b = head.box?.takeIf { it.isAttached } ?: return@onGloballyPositioned
                    val at = b.localBoundingBoxOf(c, clipBounds = false)
                    if (head.slots[o.id] != at) head.slots[o.id] = at
                })
                Spacer(Modifier.width(6.dp))
                Txt(o.v, 14.5.sp, P.ink, FontWeight.Bold, tnum = true, lines = 1, modifier = Modifier.graphicsLayer { val f = ((head.fly(o.id) - 0.55f) / 0.45f).coerceIn(0f, 1f); alpha = f; translationX = (1f - f) * -8f * density })
            }
        }
    }
}

/** A ring on its way between its card and the top, drawn only while it is away from the card. */
@Composable
private fun Flight(head: HeadState, o: Orb) {
    val away by remember(o.id) { derivedStateOf { head.fly(o.id) > 0f } }
    if (!away) return
    Box(Modifier.graphicsLayer {
        val r = head.spots[o.id]; val to = head.slots[o.id]
        if (r == null || to == null || this.size.width <= 0f) { alpha = 0f; return@graphicsLayer }
        val f = head.fly(o.id); val e = f * f * (3f - 2f * f)
        val s = lerp(r.width / this.size.width, to.width / this.size.width, e)
        transformOrigin = TransformOrigin(0f, 0f); scaleX = s; scaleY = s
        translationX = lerp(r.center.x, to.center.x, e) - this.size.width * s / 2f
        translationY = lerp(r.center.y - head.scroll.value, to.center.y, e) - this.size.height * s / 2f
    }.clearAndSetSemantics { }) { CompositionLocalProvider(LocalFresh provides false) { o.ring { head.fly(o.id) } } }
}
