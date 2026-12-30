package app.health

import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.util.lerp
import kotlinx.coroutines.launch

/** Which card has been opened into its story, and how far. */
@Stable
class Stories {
    internal class Card(val full: @Composable () -> Unit, val small: @Composable () -> Unit)
    var open by mutableStateOf<String?>(null); private set
    /** 0 a card in its place, 1 the whole story. */
    internal var p by mutableStateOf(Animatable(0f)); private set
    internal var asked by mutableIntStateOf(0)
    internal val cards = mutableStateMapOf<String, Card>()
    internal val homes = HashMap<String, LayoutCoordinates>()
    internal val seeds = HashMap<String, LayoutCoordinates>()
    internal var home = Rect.Zero
    internal var seed: Rect? = null

    fun show(id: String) {
        if (open != null) return
        home = homes[id].box() ?: return; seed = seeds[id].box(); p = Animatable(0f); open = id
    }
    /** Shrinks it back into its card. False when nothing is open. */
    fun shut(): Boolean { if (open == null) return false; asked++; return true }
    internal fun gone() { open = null; seed = null }
    private fun LayoutCoordinates?.box(): Rect? = this?.takeIf { it.isAttached }?.let { Rect(it.positionInRoot(), Size(it.size.width.toFloat(), it.size.height.toFloat())) }
}

val LocalStories = staticCompositionLocalOf { Stories() }
/** The story a card's graph is being drawn for: the small one marks where it starts, the large one grows from there. */
internal class Growing(val id: String, val st: Stories) { var page: LayoutCoordinates? = null; var at by mutableStateOf<Offset?>(null) }
internal val LocalGrowing = staticCompositionLocalOf<Growing?> { null }

/** A card that says the short of it, and grows into the whole when tapped. */
@Composable
internal fun StoryCard(id: String, label: String, modifier: Modifier = Modifier, full: @Composable () -> Unit, small: @Composable () -> Unit) {
    val st = LocalStories.current
    SideEffect { st.cards[id] = Stories.Card(full, small) }
    DisposableEffect(id, st) { onDispose { st.cards.remove(id); st.homes.remove(id); st.seeds.remove(id); if (st.open == id) st.gone() } }
    Box(modifier.onPlaced { st.homes[id] = it }.graphicsLayer { alpha = if (st.open == id) 0f else 1f }.squish(label, sink = 0.97f) { st.show(id) }.card()) {
        CompositionLocalProvider(LocalGrowing provides Growing(id, st)) { small() }
    }
}

/** Where a card's small graph sits, so the large one can grow out of it. */
@Composable
internal fun Modifier.seed(): Modifier { val g = LocalGrowing.current ?: return this; return onPlaced { g.st.seeds[g.id] = it } }

/** The large graph, growing out of the small one as its story opens. */
@Composable
internal fun Modifier.grown(): Modifier {
    val g = LocalGrowing.current ?: return this
    return onGloballyPositioned { c -> g.page?.takeIf { it.isAttached }?.let { val o = it.localPositionOf(c, Offset.Zero); if (g.at == null) g.at = o } }.graphicsLayer {
        val from = g.st.seed; val at = g.at; val p = g.st.p.value
        if (from == null || at == null || p >= 1f || size.width <= 0f || size.height <= 0f) return@graphicsLayer
        // In the page's own coordinates, which are the card's at 0 and the open story's at 1.
        val start = from.topLeft - g.st.home.topLeft
        transformOrigin = TransformOrigin(0f, 0f)
        scaleX = lerp(from.width / size.width, 1f, p); scaleY = lerp(from.height / size.height, 1f, p)
        translationX = (start.x - at.x) * (1f - p); translationY = (start.y - at.y) * (1f - p)
    }
}

private class Window(val r: Rect, val round: Float) : Shape {
    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density) = Outline.Rounded(RoundRect(r, CornerRadius(round)))
}

/**
 * The open story, over the tabs: the card grows from its own place to its whole height on a spring, its graph with
 * it. Pulled down past its top it shrinks under the finger, and closes if let go part way or flung; so do the round
 * button, a tap beside it, and Back.
 */
@Composable
fun StoryHost(st: Stories) {
    val id = st.open ?: return
    val card = st.cards[id] ?: return
    val P = LocalPalette.current; val moving = LocalMotion.current; val feel = LocalFeel.current; val scope = rememberCoroutineScope(); val d = LocalDensity.current
    val was = remember(id) { st.asked }
    LaunchedEffect(id) { if (moving) st.p.animateTo(1f, Springs.open()) else st.p.snapTo(1f) }
    LaunchedEffect(st.asked) { if (st.asked != was) { if (moving) st.p.animateTo(0f, Springs.open()) { if (value < 0.004f) st.gone() }; st.gone() } }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val w = constraints.maxWidth.toFloat(); val h = constraints.maxHeight.toFloat()
        // As tall as what it says, up to the whole screen; a list opened inside it makes it taller.
        var says by remember(id) { mutableFloatStateOf(0f) }
        val head = with(d) { 48.dp.toPx() }; val roof = with(d) { WindowInsets.statusBars.getTop(this) + 10.dp.toPx() }
        val top = remember(id) { Animatable(roof) }; val fit = maxOf(roof, h - says - head)
        val first = remember(id) { booleanArrayOf(true) }
        LaunchedEffect(fit, says > 0f) { if (says > 0f) { if (first[0] || !moving) top.snapTo(fit) else top.animateTo(fit, Springs.medium()); first[0] = false } }
        val full = with(d) { val cw = minOf(w, 760.dp.toPx()); Rect((w - cw) / 2, top.value, (w + cw) / 2, h) }
        val round = with(d) { 24.dp.toPx() }; val way = h * 0.75f
        val scroll = rememberScrollState()
        fun drag(dy: Float) { scope.launch { st.p.snapTo((st.p.value - dy / way).coerceIn(0f, 1f)) } }
        fun drop(v: Float) { if (st.p.value < 0.8f || (v > 1400f && st.p.value < 1f)) { feel("swipe"); st.shut() } else scope.launch { st.p.animateTo(1f, Springs.medium()) } }
        val pull = remember(id, h) {
            object : NestedScrollConnection {
                override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset =
                    if (source == NestedScrollSource.UserInput && available.y < 0f && st.p.value < 1f) { drag(available.y); Offset(0f, available.y) } else Offset.Zero
                override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset =
                    if (source == NestedScrollSource.UserInput && available.y > 0f) { if (moving) drag(available.y); Offset(0f, available.y) } else Offset.Zero
                override suspend fun onPreFling(available: Velocity): Velocity = if (st.p.value < 1f) { drop(available.y); available } else Velocity.Zero
            }
        }
        Box(Modifier.fillMaxSize().drawBehind { drawRect(Color.Black, alpha = (if (P.dark) 0.6f else 0.42f) * st.p.value.coerceIn(0f, 1f)) }.pointerInput(Unit) { detectTapGestures { st.shut() } })
        val g = remember(id) { Growing(id, st) }
        Box(
            Modifier.fillMaxSize().graphicsLayer {
                val p = st.p.value; val a = st.home
                shape = Window(Rect(lerp(a.left, full.left, p), lerp(a.top, full.top, p), lerp(a.right, full.right, p), lerp(a.bottom, full.bottom + round, p)), round); clip = true
            }.background(P.bg2),
        ) {
            // The small card, as it was, giving way in the first moments.
            Box(Modifier.size(with(d) { st.home.width.toDp() }, with(d) { st.home.height.toDp() }).graphicsLayer {
                val p = st.p.value; translationX = lerp(st.home.left, full.left, p); translationY = lerp(st.home.top, full.top, p); alpha = (1f - 3.6f * p).coerceIn(0f, 1f)
            }.clearAndSetSemantics { }) { card.small() }
            Column(
                Modifier.width(with(d) { full.width.toDp() }).height(with(d) { full.height.toDp() }).graphicsLayer {
                    val p = st.p.value; translationX = lerp(st.home.left, full.left, p); translationY = lerp(st.home.top, full.top, p); alpha = (4f * p - 0.1f).coerceIn(0f, 1f)
                }.onPlaced { g.page = it }.pointerInput(Unit) { detectTapGestures { } },
            ) {
                Box(Modifier.fillMaxWidth().height(48.dp).pointerInput(id) {
                    var v = 0f
                    detectVerticalDragGestures(onDragStart = { v = 0f }, onDragEnd = { drop(v) }, onDragCancel = { drop(0f) }) { ch, dy ->
                        ch.consume(); val ms = (ch.uptimeMillis - ch.previousUptimeMillis).coerceAtLeast(1L); v = 0.6f * v + 0.4f * dy / ms * 1000f; if (moving) drag(dy)
                    }
                }) {
                    Box(Modifier.align(Alignment.TopCenter).padding(top = 9.dp).size(38.dp, 5.dp).background(P.faint.copy(alpha = 0.55f), CircleShape))
                    Box(Modifier.align(Alignment.CenterEnd).padding(end = 12.dp, top = 6.dp).size(40.dp).squish("Close", sink = 0.88f, tilt = 0f) { st.shut() }.background(P.bg3, CircleShape), contentAlignment = Alignment.Center) {
                        Icon("fwd", P.ink2, 17.dp, 2.2f, Modifier.graphicsLayer { rotationZ = 90f })
                    }
                }
                Column(Modifier.fillMaxWidth().nestedScroll(pull).verticalScroll(scroll).onSizeChanged { says = it.height.toFloat() }.padding(horizontal = 16.dp)) {
                    CompositionLocalProvider(LocalGrowing provides g, LocalFresh provides false, LocalRise provides false) { card.full() }
                    Spacer(Modifier.height(with(d) { WindowInsets.navigationBars.getBottom(this).toDp() } + 28.dp))
                }
            }
        }
    }
}
