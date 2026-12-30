package app.health

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.SpringSpec
import androidx.compose.animation.core.animate
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.PointerInputScope
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.util.lerp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlin.math.abs

/**
 * Something on its way between two places. A finger takes hold of it at any moment and it is there in the same frame;
 * let go, it carries on at the speed it had.
 */
@Stable
class Travel(from: Float = 0f) {
    var at by mutableFloatStateOf(from); private set
    private var speed = 0f; private var job: Job? = null
    val running get() = job != null

    fun hold() { job?.cancel(); job = null; speed = 0f }
    fun to(x: Float) { hold(); at = x }
    fun go(scope: CoroutineScope, x: Float, speed: Float = this.speed, spec: SpringSpec<Float> = Springs.travel(), done: () -> Unit = {}) {
        job?.cancel()
        job = scope.launch { animate(at, x, speed, spec) { a, v -> at = a; this@Travel.speed = v }; this@Travel.speed = 0f; job = null; done() }
    }
}

/** What Back makes smaller: it leans that way under the finger, and goes, or stays if the finger turns round. */
interface Shrinks { fun lean(p: Float); fun shrink(); fun stay() }

/**
 * One subject drawn once, at three sizes: 0 a glance, 1 a card, 2 the whole screen. It is never swapped for another
 * screen; it grows and shrinks, and everything in it is placed from the one figure [t]. [rest] is its size when left alone.
 */
@Stable
class Topic(val id: String, val rest: Int) : Shrinks {
    val t = Travel(rest.toFloat())
    /** The size it has, or is on its way to. */
    var size by mutableIntStateOf(rest); private set
    /** Drawn over the tabs, on its way to the whole screen or back; its place in the tab is kept empty. */
    var over by mutableStateOf(false); private set
    internal val press = Travel()
    /** The ring's liquid, knocked by a tap: one for both drawings, so they never differ. */
    internal val slosh = Animatable(0f)
    internal var slot: LayoutCoordinates? = null
    /** Where it sits in its tab, and how tall it is there as a glance and as a card. */
    internal var home by mutableStateOf(Offset.Zero)
    internal var wide by mutableFloatStateOf(0f)
    internal var low by mutableFloatStateOf(0f)
    internal var tall by mutableFloatStateOf(0f)
    internal var full by mutableStateOf<(@Composable (ScrollState) -> Unit)?>(null)
    internal var scope: CoroutineScope? = null
    internal var moving = true

    /** Any of it is on the screen, not scrolled away. */
    internal val seen get() = slot?.takeIf { it.isAttached }?.boundsInRoot()?.let { it.height > 0f } ?: false

    /** How far it is from its card to the whole screen, 0 to 1. */
    val q get() = if (over) (t.at - 1f).coerceIn(0f, 1f) else 0f

    fun set(n: Int, speed: Float? = null) {
        val s = scope ?: return
        if (n == 2 && !over) { home = slot?.takeIf { it.isAttached }?.positionInRoot() ?: return; over = true }
        size = n
        val land = { if (n < 2) over = false }
        if (!moving) { t.to(n.toFloat()); land() } else if (speed != null) t.go(s, n.toFloat(), speed, done = land) else t.go(s, n.toFloat(), done = land)
    }
    /** Its tab has gone from the screen: it is left as it was, never half way. */
    internal fun settle() { if (over) { size = rest; over = false }; t.to(size.toFloat()); press.to(0f) }
    override fun lean(p: Float) = t.to(size - 0.3f * p * (2f - p))
    override fun shrink() = set((size - 1).coerceAtLeast(rest))
    override fun stay() = set(size)

    /** Its corners: a card's, a little rounder on the way, and square once it meets the edges of the screen. */
    internal fun round() = (22f + 6f * q).dp * ((1f - q) / 0.12f).coerceIn(0f, 1f)
    /** Its own rectangle on the screen at this moment. */
    internal fun box(w: Float, h: Float): Rect {
        val p = t.at
        if (p <= 1f) return Rect(home, Size(wide, lerp(low, tall, p)))
        val k = p - 1f
        return Rect(lerp(home.x, 0f, k), lerp(home.y, 0f, k), lerp(home.x + wide, w, k), lerp(home.y + tall, h, k))
    }
}

@Stable
class Topics {
    val today = Topic("today", 0)
    val heart = Topic("heart", 1)
    val all = listOf(today, heart)
    /** A signal tapped on Today: Heart opens it once it is there. */
    var want by mutableStateOf<String?>(null)
    /** What is open over the tabs, else what has grown inside this tab. */
    fun top(tab: String): Topic? = all.firstOrNull { it.over } ?: today.takeIf { tab == "today" && it.size > it.rest && it.seen }
    val q get() = maxOf(today.q, heart.q)
}
val LocalTopics = staticCompositionLocalOf { Topics() }

/**
 * A finger moving a topic along: it takes hold of one already on its way, or pulls once [may] says it can. [way] is
 * how far the finger goes from one size to the next.
 */
private suspend fun PointerInputScope.pulls(topic: Topic, feel: Feelings, low: Float, way: () -> Float, may: () -> Boolean) = awaitEachGesture {
    val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
    val far = way().coerceAtLeast(1f); val top = low + 1f
    var mine = topic.t.running && topic.moving && (low == 1f) == topic.over
    if (mine) { topic.t.hold(); down.consume() }
    val vt = VelocityTracker(); vt.addPosition(down.uptimeMillis, down.position)
    var sx = 0f; var sy = 0f; val caught = mine
    while (true) {
        val ch = awaitPointerEvent(PointerEventPass.Initial).changes.firstOrNull { it.id == down.id } ?: break
        vt.addPosition(ch.uptimeMillis, ch.position)
        if (!ch.pressed) { if (mine) ch.consume(); break }
        val d = ch.positionChange()
        if (!mine && !may()) { sx = 0f; sy = 0f; continue }
        sx += d.x; sy += d.y
        if (!mine) {
            if (sy > viewConfiguration.touchSlop && sy > abs(sx)) { mine = true; feel("tick") }
        } else if (topic.moving) topic.t.to((topic.t.at - d.y / far).coerceIn(minOf(low, topic.t.at), top))
        if (mine) ch.consume()
    }
    if (!mine) return@awaitEachGesture
    // Only touched on its way, not moved: it goes on to where it was going.
    if (caught && abs(sy) < viewConfiguration.touchSlop) { topic.stay(); return@awaitEachGesture }
    val v = -vt.calculateVelocity().y / far; val at = topic.t.at
    val stay = if (!topic.moving) sy < 0f else if (abs(v) > 1.2f) v > 0f else at > low + 0.72f
    if (!stay) feel("swipe")
    topic.set((if (stay) top else low).toInt(), v)
}

/** A topic's place in its tab. A tap grows it one size; as a card grown from a glance, a pull down shrinks it again. */
@Composable
internal fun TopicSlot(topic: Topic, label: String, page: ScrollState, modifier: Modifier = Modifier, open: (() -> Unit)?, full: @Composable (ScrollState) -> Unit, content: @Composable () -> Unit) {
    val scope = rememberCoroutineScope(); val moving = LocalMotion.current; val feel = LocalFeel.current
    SideEffect { topic.scope = scope; topic.moving = moving; topic.full = full.takeIf { open == null } }
    DisposableEffect(topic) { onDispose { topic.full = null; topic.slot = null; topic.settle() } }
    fun tap() {
        feel("tick"); if (moving) scope.launch { topic.slosh.knock() }
        if (open != null) open() else topic.set((topic.size + 1).coerceAtMost(2))
    }
    val shape = RoundedCornerShape(22.dp)
    Box(
        modifier.fillMaxWidth().onPlaced { topic.slot = it }
            .graphicsLayer { alpha = if (topic.over) 0f else 1f; val s = 1f - 0.03f * topic.press.at; scaleX = s; scaleY = s; this.shape = shape; clip = true }
            .card()
            .pointerInput(topic) { pulls(topic, feel, 0f, { topic.tall - topic.low }) { topic.rest == 0 && topic.size == 1 && page.value == 0 } }
            .pointerInput(topic, open == null) {
                detectTapGestures(onPress = {
                    if (topic.moving) topic.press.go(scope, 1f, spec = Springs.light())
                    try { tryAwaitRelease() } finally { if (topic.moving) topic.press.go(scope, 0f, spec = Springs.medium()) else topic.press.to(0f) }
                }) { tap() }
            }
            .semantics { role = Role.Button; contentDescription = label; onClick(if (topic.size == 0) "Show more" else "Open") { tap(); true } },
    ) { content() }
}

/**
 * The topics over the tabs. Each is built and measured before it is asked for and only put on the screen when it is, so
 * the first moment of growing has nothing to build.
 */
@Composable
fun TopicHost(topics: Topics) = topics.all.forEach { key(it.id) { Over(it) } }

@Composable
private fun Over(topic: Topic) {
    val full = topic.full ?: return
    val P = LocalPalette.current; val feel = LocalFeel.current; val scroll = rememberScrollState()
    LaunchedEffect(topic.over) { if (!topic.over) scroll.scrollTo(0) }
    Box(
        Modifier.fillMaxSize().layout { m, c -> val p = m.measure(c); layout(p.width, p.height) { if (topic.over) p.place(0, 0) } }
            .pointerInput(topic) { detectTapGestures { } }
            .pointerInput(topic) { pulls(topic, feel, 1f, { maxOf(topic.home.y, size.height * 0.5f) }) { topic.over && scroll.value == 0 } }
            .drawBehind { drawRect(Color.Black, alpha = (if (P.dark) 0.5f else 0.28f) * topic.q) },
    ) {
        Box(
            Modifier.fillMaxSize().graphicsLayer {
                // Sunk by the finger that opened it, about its own middle, exactly as it was in its tab.
                val s = 1f - 0.03f * topic.press.at * (1f - topic.q); scaleX = s; scaleY = s
                if (size.width > 0f && size.height > 0f) transformOrigin = TransformOrigin((topic.home.x + topic.wide / 2) / size.width, (topic.home.y + topic.tall / 2) / size.height)
                shape = Window(topic.box(size.width, size.height), topic.round().toPx()); clip = true
            }.background(P.bg2).drawWithContent {
                drawContent()
                val k = 1f - topic.q
                if (!P.dark && k > 0f) { val r = topic.box(size.width, size.height).deflate(0.5.dp.toPx()); drawRoundRect(P.line, r.topLeft, r.size, CornerRadius(topic.round().toPx()), Stroke(1.dp.toPx()), alpha = k) }
            },
        ) {
            Box(Modifier.fillMaxSize().verticalScroll(scroll)) { CompositionLocalProvider(LocalFresh provides false, LocalRise provides false) { full(scroll) } }
            // It comes in only once the title has gone by.
            Box(
                Modifier.windowInsetsPadding(WindowInsets.statusBars).padding(start = 12.dp, top = 6.dp).graphicsLayer { val k = ((topic.q - 0.72f) / 0.26f).coerceIn(0f, 1f); alpha = k; scaleX = 0.7f + 0.3f * k; scaleY = scaleX }
                    .size(48.dp).squish("Close", sink = 0.88f, tilt = 0f) { topic.shrink() }.background(P.bg3, CircleShape),
                contentAlignment = Alignment.Center,
            ) { Icon("fwd", P.ink2, 18.dp, 2.2f, Modifier.graphicsLayer { rotationZ = 90f }) }
        }
    }
}
