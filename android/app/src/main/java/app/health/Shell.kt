package app.health

import androidx.compose.animation.core.snap
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.animation.togetherWith
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.ui.layout.onSizeChanged
import androidx.activity.compose.PredictiveBackHandler
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.withFrameNanos
import androidx.compose.animation.core.animate
import androidx.compose.foundation.MutatePriority
import kotlinx.coroutines.channels.Channel
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.derivedStateOf
import androidx.compose.foundation.interaction.DragInteraction
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.pager.HorizontalPager
import kotlinx.coroutines.launch
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs

/**
 * The app's screens, drawn natively: the tab bar, Today, Food (Food.kt), Heart (Heart.kt), Insights (Insights.kt), You (You.kt),
 * every page pushed over them (Add.kt, Day.kt, Watch.kt, Page.kt), every sheet (Sheet.kt, LogSheet.kt, Why.kt), the log
 * button and the toasts. What they show comes from the app's own core (CoreHost.kt, core/Core.kt), and a tap goes back to
 * it. For what the core does not do yet (the live strap and its lab, the data and checks pages) the hidden page works it
 * out and hands its screen over, read off it (native.js), and is shown itself only where that reading fails (written to the
 * error log). Until the core has started, Today comes from the engine (NativeToday.kt). The shell keeps no data of its own.
 */
class ShellState(private val onError: (Throwable) -> Unit = {}) {
    var tab by mutableStateOf("today")
    /** The page has something up over its tab (a sheet, a page, the quick log): it is shown, not the native screen. */
    var cover by mutableStateOf(false)
    var today by mutableStateOf<TodayData?>(null)
    /** Food's figures. Each tab's are here as they last were, and kept fresh while you are on the one beside it. */
    var food by mutableStateOf<FoodData?>(null)
    /** Heart's Recovery and Sleep (a morning check or a session running with the strap is the page's). */
    var heart by mutableStateOf<HeartData?>(null)
    /** Insights' six parts. */
    var insights by mutableStateOf<InsightsData?>(null)
    /** You: the targets and every setting, while You is open. */
    var you by mutableStateOf<YouData?>(null)
    /** The weigh-in or the waist, while it is open (Sheet.kt). */
    var sheet by mutableStateOf<SheetData?>(null)
    /** Adding food, while its page is open (Add.kt). */
    var add by mutableStateOf<AddData?>(null)
    /** One day as a timeline, while it is open (Day.kt). */
    var day by mutableStateOf<DayData?>(null)
    /** The watch's page, every measure or one measure's chart, while it is open (Watch.kt). */
    var watch by mutableStateOf<WatchData?>(null)
    /** A settings page, or one read off the page's own screen, while it is open (Page.kt). */
    var page by mutableStateOf<PageData?>(null)
    /** The backup needs you: a dot on the face at the top of each screen. */
    var youDue by mutableStateOf(false)
    var saveErr by mutableStateOf("")
    var haptics by mutableStateOf("full")
    var motion by mutableStateOf(true)
    var dark by mutableStateOf(false)
    var toast by mutableStateOf<Toast?>(null)
    /** By tab, bumped when the one already open is tapped again: its screen goes back to its top. */
    val again = mutableStateMapOf<String, Int>()
    /** The card opened into its story (Story.kt). */
    val stories = Stories()
    /** Recovery at its three sizes (Topic.kt). */
    val topics = Topics()
    /** The strap is recording, and what it reads. */
    var rec by mutableStateOf(false)
    var bpm by mutableStateOf<Int?>(null)
    /** What the live bar was told to skip; it asks again once something else is due. */
    var skipped by mutableStateOf<String?>(null)
    /** What Back makes smaller first, unless a page or a sheet is over it. */
    fun shrinks(): Shrinks? = if (cover || sheet != null || add != null || day != null || watch != null || page != null) null else stories.takeIf { it.open != null } ?: topics.top(tab)
    /** The page has the wide layout (a tablet, wide.js): it draws everything, its own rail included. Null until it says. */
    var wide by mutableStateOf<Boolean?>(null)
    /** + was tapped and the log has not opened yet: more taps wait, so a second one cannot shut it again. */
    var opening by mutableStateOf(false)

    /** The figures have come at least once: until then nothing of the page is shown. */
    var heard by mutableStateOf(false); private set
    /** The settings pages open on one another, the one shown last, so going back shows the one before at once. */
    val stack = androidx.compose.runtime.mutableStateListOf<PageData>()
    private fun stacked(p: PageData) {
        val at = stack.indexOfFirst { it.key == p.key }
        if (at >= 0) { while (stack.size > at + 1) stack.removeAt(stack.lastIndex); stack[at] = p } else stack.add(p)
    }

    fun take(json: String) {
        val o = try { JSONObject(json) } catch (e: Exception) { return }
        heard = true
        tab = o.optString("tab", tab)
        cover = o.optBoolean("cover", false)
        if (cover) opening = false
        if (o.has("wide")) wide = o.optBoolean("wide", false)
        haptics = o.optString("haptics", "full")
        youDue = o.optBoolean("youDue", false)
        saveErr = o.optString("saveErr")
        motion = o.optBoolean("motion", true)
        // Only a Today whose figures changed is taken: a new object each time redrew the whole screen on every message.
        o.optJSONObject("today")?.let { t ->
            val raw = t.toString()
            if (raw != lastToday) try { today = TodayData.of(t); lastToday = raw } catch (e: Exception) { onError(e) /* the last good Today stays */ }
        }
        val sh = o.optJSONObject("sheet")
        val kind = sh?.optString("kind")
        if (sh == null || (kind != "weigh" && kind != "log" && kind != "why" && kind != "gen")) { sheet = null; lastSheet = "" }
        else { val raw = sh.toString(); if (raw != lastSheet) try { sheet = when (kind) { "log" -> LogData.of(sh); "why" -> WhyData.of(sh); "gen" -> GenData(PageData.of(sh)); else -> WeighData.of(sh) }; lastSheet = raw } catch (e: Exception) { onError(e); sheet = null; lastSheet = "" } }
        if (sheet is LogData) opening = false
        val ad = o.optJSONObject("add")
        if (ad == null) { add = null; lastAdd = "" }
        else { val raw = ad.toString(); if (raw != lastAdd) try { add = AddData.of(ad); lastAdd = raw } catch (e: Exception) { onError(e); add = null; lastAdd = "" } }
        val dy = o.optJSONObject("day")
        if (dy == null) { day = null; lastDay = "" }
        else { val raw = dy.toString(); if (raw != lastDay) try { day = DayData.of(dy); lastDay = raw } catch (e: Exception) { onError(e); day = null; lastDay = "" } }
        val wv = o.optJSONObject("watch")
        if (wv == null) { watch = null; lastWatch = "" }
        else { val raw = wv.toString(); if (raw != lastWatch) try { watch = WatchData.of(wv); lastWatch = raw } catch (e: Exception) { onError(e); watch = null; lastWatch = "" } }
        val pg = o.optJSONObject("page")
        if (pg == null) { page = null; lastPage = "" }
        else { val raw = pg.toString(); if (raw != lastPage) try { page = PageData.of(pg).also(::stacked); lastPage = raw } catch (e: Exception) { onError(e); page = null; lastPage = "" } }
        // Said only while the strap is on; the page says it with Heart alone.
        val st = o.optJSONObject("strap") ?: o.optJSONObject("heart")?.optJSONObject("strap")
        rec = st?.optBoolean("rec") ?: false; bpm = st?.takeIf { it.has("bpm") && !it.isNull("bpm") }?.optInt("bpm")
        if (tab in PARTS) part(tab, o.optJSONObject(PARTS.getValue(tab)))
    }
    /** The figures of a tab you are not on, so it is there already as a finger swipes to it (Core.kt beside). */
    fun takeBeside(id: String, json: String) {
        if (id == tab) return
        val o = try { JSONObject(json) } catch (e: Exception) { return }
        if (id == "today") { val raw = o.toString(); if (raw != lastToday) try { today = TodayData.of(o); lastToday = raw } catch (e: Exception) { onError(e) } } else part(id, o)
    }
    /** One tab's figures, taken only if they changed. */
    private fun part(id: String, o: JSONObject?) {
        val raw = o?.toString() ?: ""
        if (o != null && raw == last[id]) return
        last[id] = raw
        try { when (id) { "food" -> food = o?.let(FoodData::of); "recovery" -> heart = o?.let(HeartData::of); "review" -> insights = o?.let(InsightsData::of); "me" -> you = o?.let(YouData::of) } }
        catch (e: Exception) { onError(e); last[id] = ""; when (id) { "food" -> food = null; "recovery" -> heart = null; "review" -> insights = null; "me" -> you = null } }
    }
    private val last = HashMap<String, String>()
    private var lastSheet = ""
    private var lastAdd = ""
    private var lastDay = ""
    private var lastWatch = ""
    private var lastPage = ""
    private var lastToday = ""

    fun takeToast(json: String) {
        val o = try { JSONObject(json) } catch (e: Exception) { return }
        val msg = o.optString("msg").takeIf { it.isNotBlank() } ?: return
        toast = Toast(msg, o.optString("label"), o.optLong("ms", 2400L).coerceIn(1200L, 8000L), System.nanoTime())
    }
}

/** Each tab with figures of its own, and the name they come under. */
private val PARTS = mapOf("food" to "food", "recovery" to "heart", "review" to "insights", "me" to "you")

data class Toast(val msg: String, val label: String, val ms: Long, val id: Long)

/** Where a tap goes: one of the page's acts with its data, or one of its screens. */
data class Go(val act: String?, val d: Map<String, String>, val href: String?) {
    fun json(): String = JSONObject().apply {
        act?.let { put("act", it) }; href?.let { put("href", it) }
        put("d", JSONObject().apply { d.forEach { (k, v) -> put(k, v) } })
    }.toString()

    companion object {
        fun of(o: JSONObject?): Go? {
            o ?: return null
            val d = o.optJSONObject("d")?.let { j -> j.keys().asSequence().associateWith { j.optString(it) } } ?: emptyMap()
            return Go(o.optString("act").ifEmpty { null }, d, o.optString("href").ifEmpty { null })
        }
        fun act(a: String, vararg d: Pair<String, String>) = Go(a, d.toMap(), null)
        fun href(h: String) = Go(null, emptyMap(), h)
    }
}

/** One of the three rings, ready to draw: how full (f), the figure, its unit, its word, and the recovery zone. */
data class RingV(val f: Float, val v: String, val u: String, val l: String, val z: String, val over: Boolean)
data class NextV(val id: String, val c: String, val icon: String, val t: String, val s: String, val b: String, val go: Go?)
data class MealV(val m: String, val l: String, val n: Int, val k: Int, val p: Int, val due: Boolean, val icon: String)
data class InsightV(val t: String, val c: String, val href: String)

class TodayData(
    val greet: String, val date: String, val next: NextV, val rec: RingV, val fuel: RingV, val eaten: Int, val target: Int,
    val sleep: RingV, val line2: String, val meals: List<MealV>, val weightToday: Double?, val weightTrend: String,
    val weightRate: String?, val spark: List<Pair<Float, Float>>, val span: Int, val steps: Int?, val stepGoal: Int, val active: Int?,
    val insights: List<InsightV>, val startLeft: Int?, val startStrap: Boolean, val pet: Boolean = true,
) {
    companion object {
        private fun ring(o: JSONObject?) = RingV(
            (o?.optDouble("f", 0.0) ?: 0.0).toFloat().takeIf { it.isFinite() } ?: 0f, o?.optString("v", "–") ?: "–",
            o?.optString("u") ?: "", o?.optString("l") ?: "", o?.optString("z") ?: "", o?.optBoolean("over") ?: false,
        )
        private fun JSONObject.intOrNull(k: String): Int? = if (isNull(k) || !has(k)) null else optInt(k)
        private fun <T> JSONArray?.list(f: (JSONObject) -> T): List<T> = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it)?.let(f) }

        fun of(t: JSONObject): TodayData {
            val n = t.getJSONObject("next"); val w = t.optJSONObject("weight") ?: JSONObject(); val s = t.optJSONObject("steps") ?: JSONObject()
            val fu = t.optJSONObject("fuel"); val start = t.optJSONObject("start")
            return TodayData(
                greet = t.optString("greet"), date = t.optString("date"),
                next = NextV(n.optString("id"), n.optString("c"), n.optString("icon"), n.optString("t"), n.optString("s"), n.optString("b"), Go.of(n.optJSONObject("go"))),
                rec = ring(t.optJSONObject("rec")), fuel = ring(fu), eaten = fu?.optInt("eaten") ?: 0, target = fu?.optInt("target") ?: 0,
                sleep = ring(t.optJSONObject("sleep")), line2 = t.optString("line2"),
                meals = t.optJSONArray("meals").list { MealV(it.optString("m"), it.optString("l"), it.optInt("n"), it.optInt("k"), it.optInt("p"), it.optBoolean("due"), it.optString("icon")) },
                weightToday = if (w.isNull("today")) null else w.optDouble("today"), weightTrend = w.optString("trend"),
                weightRate = if (w.isNull("rate")) null else w.optString("rate"),
                spark = w.optJSONArray("spark")?.let { a -> (0 until a.length()).mapNotNull { j -> a.optJSONArray(j)?.let { p -> p.optDouble(0).toFloat() to p.optDouble(1).toFloat() } } } ?: emptyList(),
                span = w.optInt("span", 1).coerceAtLeast(1),
                steps = s.intOrNull("v"), stepGoal = s.optInt("goal", 0), active = s.intOrNull("active"),
                insights = t.optJSONArray("insights").list { InsightV(it.optString("t"), it.optString("c"), it.optString("href")) },
                startLeft = start?.optInt("left"), startStrap = start?.optBoolean("strap") ?: false,
                pet = t.optBoolean("pet", true),
            )
        }
    }
}

/** What a settings page sends before it goes (its typed values), so a swipe back keeps them as the Back button does. */
internal var pageBeforeBack: (() -> Unit)? = null

/**
 * A page pushed over the tabs. It slides in from the right edge on a spring with a shadow down its left side, and
 * leaves the same way. The phone's back gesture pulls it: it follows the finger from either edge, the screen under it
 * comes forward as it goes ([back], 0 to 1), and it goes for good when the phone says the gesture counts. A phone with
 * back buttons gets the same pull from the left edge. With [under], a page was open beneath this one: that is what the
 * pull uncovers, and only the top page moves.
 */
@Composable
private fun Pushed(
    visible: Boolean, insets: WindowInsets, back: androidx.compose.runtime.MutableState<Float>, onBack: () -> Unit, inner: Modifier = Modifier,
    key: String = "", under: (@Composable () -> Unit)? = null, content: @Composable () -> Unit,
) {
    val P = LocalPalette.current; val moving = LocalMotion.current; val feel = LocalFeel.current
    val off = remember { Animatable(0f) }; val scope = rememberCoroutineScope()
    var wide by remember { mutableStateOf(1f) }
    val goBack by androidx.compose.runtime.rememberUpdatedState(onBack)
    val nested by androidx.compose.runtime.rememberUpdatedState(under != null)
    // The page beneath is up now (or this one is still here a second later): back in place, with nothing to see.
    var left by remember { mutableStateOf(false) }; val keyLeft = remember { mutableStateOf("") }
    LaunchedEffect(key, left, visible) { if (left && visible) { if (keyLeft.value == key) delay(1200); off.snapTo(0f); back.value = 0f; left = false } }
    // Said in the same frame the page beneath takes over, a beat before the pull is put back to nothing.
    val swapped = left && visible && keyLeft.value != key
    val pulling by remember { derivedStateOf { off.value > 0.5f } }
    fun follow(px: Float) { scope.launch { off.snapTo(px.coerceIn(0f, wide)) }; if (!nested) back.value = (px / wide).coerceIn(0f, 1f) }
    fun leave(v: Float) {
        keyLeft.value = key; left = true
        // Over the tabs the page is told at once; over another page once this one is out of sight, as they share a place.
        val told = !nested; if (told) goBack()
        scope.launch { off.animateTo(wide, spring(dampingRatio = 1f, stiffness = 900f, visibilityThreshold = 2f), initialVelocity = v.coerceAtLeast(0f)); if (!told) goBack() }
        if (!nested) scope.launch { Animatable(back.value).animateTo(1f, spring(dampingRatio = 1f, stiffness = 600f)) { back.value = value } }
    }
    fun stay(v: Float = 0f) {
        scope.launch { off.animateTo(0f, Springs.medium(), initialVelocity = v) }
        if (!nested) scope.launch { Animatable(back.value).animateTo(0f, Springs.medium()) { back.value = value } }
    }
    PredictiveBackHandler(enabled = visible) { events ->
        var from = Float.NaN; var n = 0
        try {
            events.collect { e -> if (from.isNaN()) from = e.touchX; n++; if (moving) follow(abs(e.touchX - from)) }
            if (moving && n > 0) { feel("swipe"); leave(0f) } else goBack()
        } catch (e: kotlin.coroutines.cancellation.CancellationException) { stay(); throw e }
    }
    AnimatedVisibility(
        visible = visible,
        enter = if (moving) slideInHorizontally(Springs.open()) { it } else fadeIn(snap()),
        exit = if (moving) slideOutHorizontally(Springs.gone()) { it } else fadeOut(snap()),
    ) {
        androidx.compose.runtime.DisposableEffect(Unit) { onDispose { back.value = 0f; left = false; scope.launch { off.snapTo(0f) } } }
        Box(Modifier.fillMaxSize().pointerInput(Unit) { awaitPointerEventScope { while (true) awaitPointerEvent() } }) {
        if (under != null && pulling && !swapped) Box(
            Modifier.fillMaxSize().graphicsLayer { translationX = -size.width * 0.22f * (1f - off.value / wide) }
                .drawWithContent { drawContent(); drawRect(Color.Black, alpha = 0.28f * (1f - off.value / wide).coerceIn(0f, 1f)) }
                .background(P.bg).windowInsetsPadding(insets).then(inner), contentAlignment = Alignment.TopCenter,
        ) { Box(Modifier.column()) { under() } }
        Box(
            Modifier.fillMaxSize().onSizeChanged { wide = it.width.toFloat().coerceAtLeast(1f) }
                .graphicsLayer { translationX = if (swapped) 0f else off.value; shadowElevation = if (moving) 28.dp.toPx() else 0f; shape = RectangleShape; clip = false }
                .background(P.bg)
                .pointerInput(moving) {
                    if (!moving) return@pointerInput
                    // Claimed early (the first pass), so a list underneath never scrolls while the page is pulled. With
                    // gesture navigation the phone keeps this edge for itself and the pull above is used instead.
                    val edge = 24.dp.toPx(); val slop = viewConfiguration.touchSlop
                    awaitEachGesture {
                        val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                        if (down.position.x > edge) return@awaitEachGesture
                        val vt = VelocityTracker(); vt.addPosition(down.uptimeMillis, down.position)
                        var pulling = false; var sx = 0f; var up = false; var x = 0f
                        while (true) {
                            val ev = awaitPointerEvent(PointerEventPass.Initial)
                            val ch = ev.changes.firstOrNull { it.id == down.id } ?: break
                            // Taken over by the phone's own gesture: a cancel, not a letting go.
                            if (!ch.pressed) { up = !ch.isConsumed; break }
                            val dx = ch.positionChange().x; sx += dx
                            if (!pulling) {
                                if (sx > slop) { pulling = true; feel("tick") }
                                else if (abs(ch.position.y - down.position.y) > slop || sx < -slop) return@awaitEachGesture
                            }
                            if (pulling) { ch.consume(); vt.addPosition(ch.uptimeMillis, ch.position); x += dx; follow(x) }
                        }
                        if (!pulling) return@awaitEachGesture
                        val v = vt.calculateVelocity().x
                        if (up && (x > size.width / 3f || v > 1100f)) { feel("swipe"); leave(v) } else stay(v)
                    }
                }
                .windowInsetsPadding(insets).then(inner),
            contentAlignment = Alignment.TopCenter,
        ) { Box(Modifier.column()) { content() } }
        }
    }
}

/** The page's width on a tablet (MainActivity): the phone layout, in a column in the middle. */
const val PAGE_MAX_DP = 640
/**
 * The frame's own screens on a tablet: a column in the middle, a little wider than the page's, upright or on its side,
 * so a screen reads the same way round both ways. On a phone it is the whole width.
 */
fun Modifier.column(): Modifier = this.fillMaxHeight().widthIn(max = 760.dp).fillMaxWidth()

/** A tab's own width: the whole phone, and on a tablet room for two columns of cards (Cards). */
private fun Modifier.tabColumn(tall: Boolean = true): Modifier = (if (tall) this.fillMaxHeight() else this).widthIn(max = 1240.dp).fillMaxWidth()

/**
 * A tab's cards, 12 dp apart: one under another on a phone, and in two columns where there is room for both, each card
 * going under the shorter one. The first [head] keep the whole width. It asks only how wide it is, so turning the
 * tablet or splitting the screen needs nothing of its own.
 */
@Composable
internal fun Cards(modifier: Modifier = Modifier, head: Int = 0, content: @Composable () -> Unit) = Layout(content, modifier) { items, c ->
    val gap = 12.dp.roundToPx(); val w = c.maxWidth; val two = w >= 840.dp.roundToPx(); val half = (w - gap) / 2
    val y = intArrayOf(0, 0); val at = ArrayList<Pair<Int, Int>>(items.size)
    val placed = items.mapIndexed { i, m ->
        val full = !two || i < head
        val p = m.measure(Constraints(maxWidth = if (full) w else half))
        val col = if (full || y[0] <= y[1]) 0 else 1; val top = if (full) maxOf(y[0], y[1]) else y[col]
        at.add((if (col == 0) 0 else half + gap) to top)
        val next = if (p.height == 0) top else top + p.height + gap
        if (full) y.fill(next) else y[col] = next
        p
    }
    layout(w, (maxOf(y[0], y[1]) - gap).coerceAtLeast(c.minHeight)) { placed.forEachIndexed { i, p -> p.placeRelative(at[i].first, at[i].second) } }
}

internal data class Tab(val id: String, val label: String, val icon: String, val colour: (Palette) -> Color)
internal val TABS = listOf(
    Tab("today", "Today", "today") { it.accent }, Tab("food", "Food", "food") { it.fuel },
    Tab("recovery", "Heart", "heart") { it.heart }, Tab("review", "Insights", "insight") { it.sleep },
)

@Composable
fun Shell(a: MainActivity, s: ShellState) {
    val P = if (s.dark) Palette.dark else Palette.light
    val feel = remember(a) { Feelings(a.feel) { s.haptics } }
    CompositionLocalProvider(LocalPalette provides P, LocalFeel provides feel, LocalMotion provides s.motion, LocalYouDue provides s.youDue, LocalStories provides s.stories, LocalTopics provides s.topics) {
        // Clear where nothing native is drawn: the page is an ordinary view behind this layer (MainActivity), so it draws
        // itself as any page does, and a touch that lands on no native control goes through to it.
        Box(Modifier.fillMaxSize()) {
            val bars = WindowInsets.systemBars.union(WindowInsets.displayCutout)

            val today = s.today; val food = s.food
            // The page has its wide layout only in a browser: in the app it is a phone-wide column (MainActivity), and the
            // frame draws the tablet's screens itself, in a column in the middle (Modifier.column).
            val wide = s.wide == true
            // Which tab the frame draws itself. Something up over the tab (a page, a sheet) is drawn below, by its own host.
            val which = when {
                s.cover || wide -> null
                s.tab == "today" && today != null -> "today"
                s.tab == "food" && food != null -> "food"
                s.tab == "recovery" && s.heart != null -> "recovery"
                s.tab == "review" && s.insights != null -> "review"
                s.tab == "me" && s.you != null -> "me"
                else -> null
            }
            // A page pushed over the tabs (adding food, a day, the watch, a settings page): the tab under it slides
            // back a little and dims, as a card under another, and comes forward again as a finger pulls the page away.
            val back = remember { mutableStateOf(0f) }
            val pushedUp = !wide && (s.add != null || s.day != null || s.watch != null || s.page != null)
            val depth by animateFloatAsState(if (pushedUp && s.motion) 1f else 0f, Springs.heavy(), label = "depth")
            // Under a pushed page the tab it was opened from stays drawn, as it last was, so the page slides in over it
            // and a pull back shows it, never the page's own screen underneath.
            val kept = remember { mutableStateOf<String?>(null) }
            val stay = pushedUp || depth > 0.01f
            if (which != null) kept.value = which else if (!stay) kept.value = null
            val under = which ?: kept.value.takeIf { stay }
            val kToday = remember { mutableStateOf<TodayData?>(null) }; s.today?.let { kToday.value = it }
            val kFood = remember { mutableStateOf<FoodData?>(null) }; s.food?.let { kFood.value = it }
            val kHeart = remember { mutableStateOf<HeartData?>(null) }; s.heart?.let { kHeart.value = it }
            val kIns = remember { mutableStateOf<InsightsData?>(null) }; s.insights?.let { kIns.value = it }
            val kYou = remember { mutableStateOf<YouData?>(null) }; s.you?.let { kYou.value = it }
            val shown = remember { mutableStateOf("today") }
            val tabs = rememberTabs(s, pushedUp) { a.goTab(it) }
            val lean = remember { Lean() }
            LeanSource(lean, s.motion && (!pushedUp || back.value > 0f))
            LeanSwipe(lean, tabs)
            LaunchedEffect(s.tab, s.cover) { s.stories.shut(); s.topics.all.forEach { if (it.over) it.set(it.rest) } }
            // A sheet over the tab sets it back a little, as a page does.
            val low by animateFloatAsState(if (which != null && s.sheet != null && s.motion) 1f else 0f, Springs.heavy(), label = "low")
            // Before the page has said anything there is nothing right to show of it: a quiet heart instead, on the
            // app's own colour, so a start goes straight from the icon to your Today with no half-made screen between.
            var late by remember { mutableStateOf(false) }
            LaunchedEffect(Unit) { delay(15_000); late = true }
            BootCover(under == null && !s.heard && !late)
            AnimatedVisibility(
                visible = under != null,
                enter = fadeIn(Springs.gone()) + scaleIn(Springs.medium(), initialScale = 0.98f),
                exit = fadeOut(Springs.gone()) + scaleOut(Springs.gone(), targetScale = 0.985f),
            ) {
                // Over the page: it takes every touch, so none reaches the page drawn underneath.
                Box(Modifier.fillMaxSize()
                    .graphicsLayer { val k = depth * (1f - back.value); translationX = -size.width * 0.22f * k; scaleX = 1f - 0.04f * maxOf(k, low, s.topics.q); scaleY = scaleX
                        // Wholly covered, it is not drawn at all.
                        alpha = if (s.topics.q >= 1f) 0f else 1f }
                    .drawWithContent { drawContent(); val k = depth * (1f - back.value); if (k > 0.01f) drawRect(Color.Black, alpha = 0.28f * k) }
                    .background(P.bg).pointerInput(Unit) { awaitPointerEventScope { while (true) awaitPointerEvent() } }
                    .windowInsetsPadding(bars)) {
                    if (under != null) shown.value = under
                    Column {
                    if (s.saveErr.isNotEmpty()) Box(Modifier.align(Alignment.CenterHorizontally).tabColumn(false)) { SaveStrip(s.saveErr) }
                    // You, opened from the face at the top right, comes in from the right; going back, it leaves that way.
                    AnimatedContent(shown.value == "me", label = "you", transitionSpec = { beside(if (targetState) 1 else -1, s.motion) }) { you ->
                        if (you) Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) { Box(Modifier.tabColumn()) { (s.you ?: kYou.value)?.let { YouScreen(it, 0) { g -> a.go(g) } } } }
                        else TabPager(tabs, lean) { w ->
                            val again = s.again[w] ?: 0
                            when (w) {
                                "food" -> (s.food ?: kFood.value)?.let { FoodScreen(it, again, a.foodActs) }
                                "recovery" -> (s.heart ?: kHeart.value)?.let { HeartScreen(it, again) { g -> a.go(g) } }
                                "review" -> (s.insights ?: kIns.value)?.let { InsightsScreen(it, again) { g -> a.go(g) } }
                                else -> (s.today ?: kToday.value)?.let { TodayScreen(it, again, { g -> a.go(g) }, s.heart ?: kHeart.value) }
                            }
                        }
                    }
                    }
                }
            }

            // The log did not open: the frame stops waiting and asks the page where it is, so it never sits over a
            // sheet that did open. The page loading for the first time gets longer.
            LaunchedEffect(s.opening) {
                if (!s.opening) return@LaunchedEffect
                delay(if (a.pageReady) 1600L else 9000L)
                if (s.opening) { s.opening = false; a.sync() }
            }

            if (under != null) CompositionLocalProvider(LocalLean provides lean) { StoryHost(s.stories); TopicHost(s.topics) }

            val keyboard = WindowInsets.ime.getBottom(LocalDensity.current) > 0
            AnimatedVisibility(
                visible = !s.cover && !keyboard && !wide && s.stories.open == null, modifier = Modifier.align(Alignment.BottomCenter),
                enter = slideInVertically(Springs.medium()) { it } + fadeIn(), exit = slideOutVertically(Springs.gone()) { it } + fadeOut(Springs.gone()),
            ) {
                // They sink out of the way as a topic takes the screen, and come back under the finger that shrinks it.
                Box(Modifier.fillMaxWidth().graphicsLayer { translationY = size.height * s.topics.q }
                    // What scrolls beneath fades out behind them instead of showing in the gaps.
                    .background(Brush.verticalGradient(0f to P.bg.copy(alpha = 0f), 0.45f to P.bg.copy(alpha = 0.9f), 1f to P.bg)), contentAlignment = Alignment.BottomCenter) { Column(Modifier.widthIn(max = 560.dp).fillMaxWidth()) {
                    CompositionLocalProvider(LocalLean provides lean) { LiveBar(live(s.today ?: kToday.value, s.rec, s.bpm, s.skipped), s.opening, skip = { s.skipped = it }, go = { a.go(it) }) {
                        if (!s.opening) {
                            s.opening = true
                            if (!a.pageReady) s.toast = Toast("Opening the log as soon as the app has loaded", "", 2400L, System.nanoTime())
                            a.go(Go.act("log"))
                        }
                    } }
                    TabBar(s.tab, tabs) { tabs.tap(it) }
                } }
            }

            // Adding food, over the page's own add page, which stays underneath for its forms and sheets.
            val add = s.add
            Pushed(add != null && !wide, bars.union(WindowInsets.ime), back, { a.go(Go.act("close")) }) {
                val shown = remember { mutableStateOf<AddData?>(null) }
                if (add != null) shown.value = add
                shown.value?.let { d -> AddScreen(d, { g -> a.go(g) }) { q -> a.query(q) } }
            }

            // One day as a timeline, over the page's own day view, which stays underneath for its sheets.
            val day = s.day
            Pushed(day != null && !wide, bars, back, { a.go(Go.act("close")) }) {
                val shown = remember { mutableStateOf<DayData?>(null) }
                if (day != null) shown.value = day
                shown.value?.let { d -> DayScreen(d) { g -> a.go(g) } }
            }

            // The watch's page. A measure opened from the list slides in over it; going back slides it away.
            val watch = s.watch
            Pushed(watch != null && !wide, bars, back, { a.go(Go.act("close")) }) {
                val shown = remember { mutableStateOf<WatchData?>(null) }
                if (watch != null) shown.value = watch
                val w = shown.value
                val trail = remember { mutableListOf<String>() }
                if (w != null) AnimatedContent(w, transitionSpec = {
                    beside(deeper(trail, initialState.key, targetState.key), s.motion)
                }, contentKey = { it.key }, label = "watch") { d -> WatchScreen(d) { g -> a.go(g) } }
            }

            // A settings page. Opening another one slides it in; its own changes redraw in place.
            val page = s.page
            // Going back slides the other way, and a page pulled away with a finger has the one before already behind it.
            LaunchedEffect(page == null) { if (page == null) { delay(500); s.stack.clear() } }
            val pulled = remember { mutableStateOf(false) }; val deep = remember { mutableIntStateOf(0) }
            val prev = s.stack.getOrNull(s.stack.size - 2)
            Pushed(
                page != null && !wide, bars, back, { pulled.value = true; pageBeforeBack?.invoke(); a.go(Go.act("close")) }, Modifier.imePadding(),
                key = page?.key ?: "", under = prev?.takeIf { page != null }?.let { d -> { CompositionLocalProvider(LocalMotion provides false) { PageScreen(d, {}, peek = true) } } },
            ) {
                val shown = remember { mutableStateOf<PageData?>(null) }
                if (page != null) shown.value = page
                val pd = shown.value
                if (pd != null) AnimatedContent(pd, transitionSpec = {
                    val dir = if (s.stack.size >= deep.intValue) 1 else -1
                    deep.intValue = s.stack.size
                    if (dir < 0 && pulled.value) androidx.compose.animation.EnterTransition.None togetherWith androidx.compose.animation.ExitTransition.None
                    else (slideInHorizontally(Springs.medium()) { dir * it / 4 } + fadeIn(tween(160))) togetherWith (slideOutHorizontally(tween(180)) { -dir * it / 6 } + fadeOut(tween(120)))
                }, contentKey = { it.key }, label = "page") { d ->
                    // One uncovered by a pull was on screen already: it does not arrive a second time.
                    var seen by remember { mutableStateOf(pulled.value) }
                    LaunchedEffect(d.key) { pulled.value = false; deep.intValue = s.stack.size; seen = false }
                    CompositionLocalProvider(LocalMotion provides (s.motion && !seen)) { PageScreen(d, { g -> a.go(g) }) }
                }
            }

            // Over the screen and its tab bar: the weigh-in, the waist and the log.
            // Over the add page too: holding a food for any amount opens its sheet over the shell's own list.
            // Over any pushed page too: the evidence behind a figure on it.
            SheetHost(if (which != null || pushedUp) s.sheet else null, Modifier.fillMaxSize()) { g -> a.go(g) }

            ToastHost(s, which != null || ((s.add != null || s.day != null || s.watch != null || s.page != null) && !wide), Modifier.align(Alignment.BottomCenter).windowInsetsPadding(bars).padding(bottom = if (which != null && !pushedUp && s.topics.all.none { it.over }) 140.dp else 82.dp)) { a.toastAct() }
        }
    }
}

/** Which way a page goes: 1 when it was opened from the one before, -1 when it is one already passed ([trail]). */
private fun deeper(trail: MutableList<String>, from: String, to: String): Int {
    val i = trail.lastIndexOf(to)
    if (i >= 0) { while (trail.size > i) trail.removeAt(trail.size - 1); return -1 }
    trail += from; return 1
}

/** The four tabs side by side. A finger sweeps from one to the next, which is there under it; a tap or a link glides there. */
internal class Tabs(val pager: PagerState, private val s: ShellState, private val go: (String) -> Unit, private val scope: kotlinx.coroutines.CoroutineScope) {
    /** A finger is what is moving them, or was the last to: the pill keeps to it until they rest. */
    var finger by mutableStateOf(false)
    /** A finger may move them: every tab has its figures, and nothing is open over them. */
    var free by mutableStateOf(false)
    /** The tabs either side are kept drawn, once the first has settled. */
    var near by mutableStateOf(false)
    val at: Float get() = pager.currentPage + pager.currentPageOffsetFraction

    suspend fun glide(i: Int) { finger = false; if (s.motion) pager.animateScrollToPage(i, animationSpec = Springs.heavy()) else pager.scrollToPage(i) }
    fun tap(id: String) {
        val i = TABS.indexOfFirst { it.id == id }
        if (id == s.tab && pager.targetPage == i) s.again[id] = (s.again[id] ?: 0) + 1
        else if (id == s.tab) scope.launch { glide(i) } else s.tab = id
        go(id)
    }
    /** The pill under the tabs is taken: the screens go where it is carried, all in one scroll until they rest. */
    private var carried: Channel<Float>? = null
    private var end = 0 to 0f
    private var last = 0
    /** From the pill being taken until the screens rest: caught mid-glide, the glide it ends is not where you are. */
    private var held = 0
    fun grab() {
        finger = true; val c = Channel<Float>(Channel.CONFLATED); carried?.close(); carried = c; val mine = ++last; held = mine
        scope.launch {
            try { pager.scroll(MutatePriority.UserInput) {
                val page = (pager.layoutInfo.pageSize + pager.layoutInfo.pageSpacing).toFloat()
                for (x in c) scrollBy((x - at) * page)
            }
            // Let go, it only glides: a tap on another tab may take over.
            pager.scroll {
                val page = (pager.layoutInfo.pageSize + pager.layoutInfo.pageSpacing).toFloat(); val (i, v) = end
                if (s.motion) animate(at, i.toFloat(), v, Springs.travel()) { x, _ -> scrollBy((x - at) * page) }
                scrollBy((i - at) * page)
            } } finally { if (held == mine) held = 0 }
            rest(pager.currentPage)
        }
    }
    fun carry(x: Float) { carried?.trySend(x) }
    fun drop(i: Int, v: Float) { end = i to v; carried?.close(); carried = null }
    /** They came to rest: if a finger brought them to another tab, that is where you are. */
    fun rest(i: Int) { if (held != 0) return; val by = finger; finger = false; val id = TABS[i].id; if (by && s.tab != id && s.tab != "me") { s.tab = id; go(id) } }
}

@Composable
internal fun rememberTabs(s: ShellState, pushedUp: Boolean, go: (String) -> Unit): Tabs {
    val first = remember { TABS.indexOfFirst { it.id == s.tab }.coerceAtLeast(0) }
    val pager = rememberPagerState(first) { TABS.size }; val scope = rememberCoroutineScope()
    val t = remember(pager) { Tabs(pager, s, go, scope) }
    val keyboard = WindowInsets.ime.getBottom(LocalDensity.current) > 0
    val ready = s.today != null && s.food != null && s.heart != null && s.insights != null
    t.free = ready && !pushedUp && !keyboard && s.stories.open == null && s.topics.all.none { it.over }
    LaunchedEffect(ready) { if (ready) { delay(700); t.near = true } }
    val i = TABS.indexOfFirst { it.id == s.tab }
    LaunchedEffect(i) { if (i >= 0 && pager.targetPage != i) { if (pager.layoutInfo.pageSize == 0) pager.scrollToPage(i) else t.glide(i) } }
    LaunchedEffect(pager) { pager.interactionSource.interactions.collect { if (it is DragInteraction.Start) t.finger = true } }
    LaunchedEffect(pager) { snapshotFlow { pager.isScrollInProgress to pager.settledPage }.collect { (on, at) -> if (!on) t.rest(at) } }
    return t
}

/** The tabs' screens, each in its own column. Only one you can see has moving water; those waiting beside it are still. */
@Composable
internal fun TabPager(tabs: Tabs, lean: Lean, screen: @Composable (String) -> Unit) {
    val still = remember { Lean() }
    HorizontalPager(tabs.pager, beyondViewportPageCount = if (tabs.near) 1 else 0, userScrollEnabled = tabs.free, key = { TABS[it].id }) { i ->
        val seen by remember(i) { derivedStateOf { tabs.pager.isScrollInProgress || tabs.pager.currentPage == i } }
        val rise = remember(i) { i == tabs.pager.currentPage }
        CompositionLocalProvider(LocalLean provides if (seen) lean else still, LocalRise provides rise) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) { Box(Modifier.tabColumn()) { screen(TABS[i].id) } }
        }
    }
}

/** The sweep of a swipe pushes the water in the rings the other way, and it settles once the tabs do. */
@Composable
private fun LeanSwipe(lean: Lean, t: Tabs) {
    LaunchedEffect(t.pager.isScrollInProgress) {
        if (!t.pager.isScrollInProgress) { lean.push = 0f; return@LaunchedEffect }
        var was = t.at
        while (true) withFrameNanos { val now = t.at; lean.push = (lean.push * 0.7f + (now - was) * 5f).coerceIn(-0.6f, 0.6f); was = now }
    }
}

/** Over every tab while your changes are not reaching the phone's storage: it goes by itself once they do. */
@Composable
internal fun SaveStrip(t: String) {
    val P = LocalPalette.current
    Box(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp).background(P.bad.copy(alpha = 0.14f), RoundedCornerShape(14.dp)).padding(horizontal = 14.dp, vertical = 10.dp)) {
        Txt(t, 13.5.sp, P.ink, FontWeight.SemiBold)
    }
}

/** A toast in the shell, for what the page said while Today is up: it rises on a spring, and Undo is one tap. */
@Composable
private fun ToastHost(s: ShellState, native: Boolean, modifier: Modifier, act: () -> Unit) {
    val P = LocalPalette.current
    val t = s.toast
    var shown by remember { mutableStateOf<Toast?>(null) }
    LaunchedEffect(t?.id) {
        if (t == null) return@LaunchedEffect
        shown = t; delay(t.ms); if (s.toast?.id == t.id) s.toast = null
    }
    AnimatedVisibility(
        visible = t != null && native, modifier = modifier,
        enter = slideInVertically(Springs.bouncy()) { it / 2 } + fadeIn() + scaleIn(Springs.bouncy(), initialScale = 0.9f),
        exit = fadeOut(Springs.gone()) + scaleOut(Springs.gone(), targetScale = 0.96f),
    ) {
        val x = shown ?: return@AnimatedVisibility
        Row(
            Modifier.padding(horizontal = 16.dp).background(if (P.dark) P.bg3 else P.ink, RoundedCornerShape(16.dp)).padding(start = 16.dp, end = 6.dp).height(48.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            BasicText(x.msg, style = TextStyle(color = if (P.dark) P.ink else P.bg, fontSize = 14.sp, fontWeight = FontWeight.Medium), maxLines = 2)
            if (x.label.isNotEmpty()) {
                Spacer(Modifier.width(10.dp))
                Box(Modifier.squish(x.label) { s.toast = null; act() }.padding(horizontal = 12.dp, vertical = 10.dp)) {
                    BasicText(x.label, style = TextStyle(color = if (P.dark) P.accent else Color(0xFFFFBF66), fontSize = 14.sp, fontWeight = FontWeight.Bold))
                }
            } else Spacer(Modifier.width(10.dp))
        }
    }
}

/** The app starting: nothing but its own colour and, if it takes a moment, a small heart beating until Today is ready. */
@Composable
private fun BoxScope.BootCover(on: Boolean) {
    val P = LocalPalette.current; val moving = LocalMotion.current
    AnimatedVisibility(on, Modifier.matchParentSize(), enter = androidx.compose.animation.EnterTransition.None, exit = fadeOut(tween(260, 120))) {
        val show = remember { Animatable(0f) }; val beat = remember { Animatable(1f) }
        LaunchedEffect(Unit) {
            delay(350); show.animateTo(1f, tween(300))
            while (moving) { beat.animateTo(1.16f, tween(130)); beat.animateTo(1f, tween(260)); delay(610) }
        }
        Box(Modifier.fillMaxSize().background(P.bg).pointerInput(Unit) { awaitPointerEventScope { while (true) awaitPointerEvent() } }, contentAlignment = Alignment.Center) {
            androidx.compose.foundation.Canvas(Modifier.size(30.dp).graphicsLayer { scaleX = beat.value; scaleY = scaleX; alpha = show.value * 0.9f }) { drawPath(heartPath(size), P.heart) }
        }
    }
}
