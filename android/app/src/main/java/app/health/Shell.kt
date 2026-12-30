package app.health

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
import androidx.compose.animation.togetherWith
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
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
import androidx.compose.foundation.layout.navigationBarsPadding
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
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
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
    /** Food's figures, while Food is the tab. */
    var food by mutableStateOf<FoodData?>(null)
    /** Heart's Recovery and Sleep, while Heart is the tab (a morning check or a session running with the strap is the page's). */
    var heart by mutableStateOf<HeartData?>(null)
    /** Insights' six parts, while Insights is the tab. */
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
    /** Bumped when the tab already open is tapped again: the screen goes back to its top. */
    var again by mutableIntStateOf(0)
    /** The page has the wide layout (a tablet, wide.js): it draws everything, its own rail included. Null until it says. */
    var wide by mutableStateOf<Boolean?>(null)
    /** + was tapped and the log has not opened yet: more taps wait, so a second one cannot shut it again. */
    var opening by mutableStateOf(false)

    fun take(json: String) {
        val o = try { JSONObject(json) } catch (e: Exception) { return }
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
        else { val raw = pg.toString(); if (raw != lastPage) try { page = PageData.of(pg); lastPage = raw } catch (e: Exception) { onError(e); page = null; lastPage = "" } }
        if (tab == "food") {
            val f = o.optJSONObject("food")
            if (f == null) { food = null; lastFood = "" }
            else { val raw = f.toString(); if (raw != lastFood) try { food = FoodData.of(f); lastFood = raw } catch (e: Exception) { onError(e); food = null; lastFood = "" } }
        }
        if (tab == "recovery") {
            val h = o.optJSONObject("heart")
            if (h == null) { heart = null; lastHeart = "" }
            else { val raw = h.toString(); if (raw != lastHeart) try { heart = HeartData.of(h); lastHeart = raw } catch (e: Exception) { onError(e); heart = null; lastHeart = "" } }
        }
        if (tab == "review") {
            val h = o.optJSONObject("insights")
            if (h == null) { insights = null; lastInsights = "" }
            else { val raw = h.toString(); if (raw != lastInsights) try { insights = InsightsData.of(h); lastInsights = raw } catch (e: Exception) { onError(e); insights = null; lastInsights = "" } }
        }
        if (tab == "me") {
            val h = o.optJSONObject("you")
            if (h == null) { you = null; lastYou = "" }
            else { val raw = h.toString(); if (raw != lastYou) try { you = YouData.of(h); lastYou = raw } catch (e: Exception) { onError(e); you = null; lastYou = "" } }
        }
    }
    private var lastSheet = ""
    private var lastAdd = ""
    private var lastDay = ""
    private var lastWatch = ""
    private var lastPage = ""
    private var lastInsights = ""
    private var lastYou = ""
    private var lastHeart = ""
    private var lastToday = ""
    private var lastFood = ""

    fun takeToast(json: String) {
        val o = try { JSONObject(json) } catch (e: Exception) { return }
        val msg = o.optString("msg").takeIf { it.isNotBlank() } ?: return
        toast = Toast(msg, o.optString("label"), o.optLong("ms", 2400L).coerceIn(1200L, 8000L), System.nanoTime())
    }
}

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
 * leaves the same way. A finger from the left edge pulls it back: it follows the finger, the tab under it comes
 * forward as it goes ([back], 0 to 1), and it closes if let go past a third of the way or flung.
 */
@Composable
private fun Pushed(visible: Boolean, insets: WindowInsets, back: androidx.compose.runtime.MutableState<Float>, onBack: () -> Unit, inner: Modifier = Modifier, content: @Composable () -> Unit) {
    val P = LocalPalette.current; val moving = LocalMotion.current; val feel = LocalFeel.current
    AnimatedVisibility(
        visible = visible,
        enter = if (moving) slideInHorizontally(spring(dampingRatio = 0.9f, stiffness = 520f)) { it } else fadeIn(tween(140)),
        exit = if (moving) slideOutHorizontally(spring(dampingRatio = 1f, stiffness = 650f)) { it } else fadeOut(tween(120)),
    ) {
        val off = remember { Animatable(0f) }
        val scope = rememberCoroutineScope()
        androidx.compose.runtime.DisposableEffect(Unit) { onDispose { back.value = 0f } }
        Box(
            Modifier.fillMaxSize()
                .graphicsLayer { translationX = off.value; shadowElevation = if (moving) 28.dp.toPx() else 0f; shape = RectangleShape; clip = false }
                .background(P.bg)
                .pointerInput(moving) {
                    if (!moving) return@pointerInput
                    // Claimed early (the first pass), so a list underneath never scrolls while the page is pulled.
                    val edge = 24.dp.toPx(); val slop = viewConfiguration.touchSlop
                    awaitEachGesture {
                        val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                        if (down.position.x > edge) return@awaitEachGesture
                        val vt = VelocityTracker(); vt.addPosition(down.uptimeMillis, down.position)
                        var pulling = false; var sx = 0f
                        while (true) {
                            val ev = awaitPointerEvent(PointerEventPass.Initial)
                            val ch = ev.changes.firstOrNull { it.id == down.id } ?: break
                            if (!ch.pressed) break
                            val dx = ch.positionChange().x; sx += dx
                            if (!pulling) {
                                if (sx > slop) { pulling = true; feel("tick") }
                                else if (abs(ch.position.y - down.position.y) > slop || sx < -slop) return@awaitEachGesture
                            }
                            if (pulling) {
                                ch.consume(); vt.addPosition(ch.uptimeMillis, ch.position)
                                val x = (off.value + dx).coerceIn(0f, size.width.toFloat())
                                scope.launch { off.snapTo(x) }; back.value = x / size.width
                            }
                        }
                        if (!pulling) return@awaitEachGesture
                        val v = vt.calculateVelocity().x
                        if (off.value > size.width / 3f || v > 1100f) {
                            feel("swipe")
                            scope.launch { off.animateTo(size.width.toFloat(), spring(dampingRatio = 1f, stiffness = 700f), initialVelocity = v.coerceAtLeast(0f)) }
                            back.value = 1f; onBack()
                        } else {
                            scope.launch { off.animateTo(0f, Springs.medium(), initialVelocity = v) }
                            scope.launch { Animatable(back.value).animateTo(0f, Springs.medium()) { back.value = value } }
                        }
                    }
                }
                .pointerInput(Unit) { awaitPointerEventScope { while (true) awaitPointerEvent() } }
                .windowInsetsPadding(insets).then(inner),
            contentAlignment = Alignment.TopCenter,
        ) { Box(Modifier.column()) { content() } }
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
private fun Modifier.tabColumn(): Modifier = this.fillMaxHeight().widthIn(max = 1240.dp).fillMaxWidth()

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

private data class Tab(val id: String, val label: String, val icon: String, val colour: (Palette) -> Color)
private val TABS = listOf(
    Tab("today", "Today", "today") { it.accent }, Tab("food", "Food", "food") { it.fuel },
    Tab("recovery", "Heart", "heart") { it.heart }, Tab("review", "Insights", "insight") { it.sleep },
)

@Composable
fun Shell(a: MainActivity, s: ShellState) {
    val P = if (s.dark) Palette.dark else Palette.light
    val feel = remember(a) { Feelings(a.feel) { s.haptics } }
    CompositionLocalProvider(LocalPalette provides P, LocalFeel provides feel, LocalMotion provides s.motion, LocalYouDue provides s.youDue) {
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
            AnimatedVisibility(
                visible = under != null,
                enter = fadeIn(spring(stiffness = 700f)) + scaleIn(Springs.medium(), initialScale = 0.98f),
                exit = fadeOut(tween(110)) + scaleOut(tween(110), targetScale = 0.985f),
            ) {
                // Over the page: it takes every touch, so none reaches the page drawn underneath.
                Box(Modifier.fillMaxSize()
                    .graphicsLayer { val k = depth * (1f - back.value); translationX = -size.width * 0.22f * k; scaleX = 1f - 0.04f * k; scaleY = scaleX }
                    .drawWithContent { drawContent(); val k = depth * (1f - back.value); if (k > 0.01f) drawRect(Color.Black, alpha = 0.28f * k) }
                    .background(P.bg).pointerInput(Unit) { awaitPointerEventScope { while (true) awaitPointerEvent() } }
                    .windowInsetsPadding(bars), contentAlignment = Alignment.TopCenter) { Box(Modifier.tabColumn()) {
                    val shown = remember { mutableStateOf("today") }
                    if (under != null) shown.value = under
                    Column {
                    if (s.saveErr.isNotEmpty()) SaveStrip(s.saveErr)
                    // From one native tab to the other, the new one slides in from the side its tab is on.
                    AnimatedContent(
                        targetState = shown.value, label = "tab",
                        transitionSpec = {
                            // You, opened from the face at the top right, comes in from the right; going back, it leaves that way.
                            val ord = { id: String -> if (id == "me") TABS.size else TABS.indexOfFirst { it.id == id } }
                            val dir = if (ord(targetState) > ord(initialState)) 1 else -1
                            (slideInHorizontally(Springs.medium()) { dir * it / 5 } + fadeIn(tween(160))) togetherWith
                                (slideOutHorizontally(Springs.medium()) { -dir * it / 6 } + fadeOut(tween(110)))
                        },
                    ) { w ->
                        when (w) {
                            "food" -> (s.food ?: kFood.value)?.let { FoodScreen(it, s.again, a.foodActs) }
                            "recovery" -> (s.heart ?: kHeart.value)?.let { HeartScreen(it, s.again) { g -> a.go(g) } }
                            "review" -> (s.insights ?: kIns.value)?.let { InsightsScreen(it, s.again) { g -> a.go(g) } }
                            "me" -> (s.you ?: kYou.value)?.let { YouScreen(it, s.again) { g -> a.go(g) } }
                            else -> (s.today ?: kToday.value)?.let { TodayScreen(it, s.again, go = { g -> a.go(g) }) }
                        }
                    }
                    }
                    Fab(s.opening, Modifier.align(Alignment.BottomEnd).padding(end = 16.dp, bottom = 64.dp + 16.dp)) {
                        if (!s.opening) {
                            s.opening = true
                            if (!a.pageReady) s.toast = Toast("Opening the log as soon as the app has loaded", "", 2400L, System.nanoTime())
                            a.go(Go.act("log"))
                        }
                    }
                } }
            }

            // The log did not open: the frame stops waiting and asks the page where it is, so it never sits over a
            // sheet that did open. The page loading for the first time gets longer.
            LaunchedEffect(s.opening) {
                if (!s.opening) return@LaunchedEffect
                delay(if (a.pageReady) 1600L else 9000L)
                if (s.opening) { s.opening = false; a.sync() }
            }

            val keyboard = WindowInsets.ime.getBottom(LocalDensity.current) > 0
            AnimatedVisibility(
                visible = !s.cover && !keyboard && !wide, modifier = Modifier.align(Alignment.BottomCenter),
                enter = slideInVertically(Springs.medium()) { it } + fadeIn(), exit = slideOutVertically(tween(160)) { it } + fadeOut(tween(160)),
            ) {
                Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.BottomCenter) { Box(Modifier.widthIn(max = 560.dp).fillMaxWidth()) { TabBar(s.tab) { id ->
                    if (id == s.tab) s.again++ else s.tab = id
                    a.goTab(id)
                } } }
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
                if (w != null) AnimatedContent(w, transitionSpec = {
                    val deeper = targetState.key.isNotEmpty() && initialState.key.isEmpty()
                    val back = targetState.key.isEmpty() && initialState.key.isNotEmpty()
                    when {
                        deeper -> (slideInHorizontally(Springs.medium()) { it / 3 } + fadeIn(tween(160))) togetherWith (slideOutHorizontally(tween(180)) { -it / 6 } + fadeOut(tween(120)))
                        back -> (slideInHorizontally(Springs.medium()) { -it / 6 } + fadeIn(tween(160))) togetherWith (slideOutHorizontally(tween(180)) { it / 3 } + fadeOut(tween(120)))
                        else -> fadeIn(tween(120)) togetherWith fadeOut(tween(90))
                    }
                }, contentKey = { it.key }, label = "watch") { d -> WatchScreen(d) { g -> a.go(g) } }
            }

            // A settings page. Opening another one slides it in; its own changes redraw in place.
            val page = s.page
            Pushed(page != null && !wide, bars, back, { pageBeforeBack?.invoke(); a.go(Go.act("close")) }, Modifier.imePadding()) {
                val shown = remember { mutableStateOf<PageData?>(null) }
                if (page != null) shown.value = page
                val pd = shown.value
                if (pd != null) AnimatedContent(pd, transitionSpec = {
                    (slideInHorizontally(Springs.medium()) { it / 4 } + fadeIn(tween(160))) togetherWith (slideOutHorizontally(tween(180)) { -it / 6 } + fadeOut(tween(120)))
                }, contentKey = { it.key }, label = "page") { d -> PageScreen(d) { g -> a.go(g) } }
            }

            // Over the screen and its tab bar: the weigh-in, the waist and the log.
            // Over the add page too: holding a food for any amount opens its sheet over the shell's own list.
            // Over any pushed page too: the evidence behind a figure on it.
            SheetHost(if (which != null || pushedUp) s.sheet else null, Modifier.fillMaxSize()) { g -> a.go(g) }

            ToastHost(s, which != null || ((s.add != null || s.day != null || s.watch != null || s.page != null) && !wide), Modifier.align(Alignment.BottomCenter).windowInsetsPadding(bars).padding(bottom = 64.dp + 18.dp)) { a.toastAct() }
        }
    }
}

/**
 * Four tabs on a pill that moves between them on a spring. On its way it stretches with its speed and settles round,
 * like a drop of liquid, and takes on the colour of the tab it lands on; the icon it lands on hops.
 */
@Composable
private fun TabBar(current: String, pick: (String) -> Unit) {
    val P = LocalPalette.current
    val i = TABS.indexOfFirst { it.id == current }
    val x = remember { Animatable(maxOf(0, i).toFloat()) }
    LaunchedEffect(i) { if (i >= 0) x.animateTo(i.toFloat(), spring(dampingRatio = 0.62f, stiffness = 380f)) }
    val shown by animateFloatAsState(if (i >= 0) 1f else 0f, Springs.medium(), label = "pill")
    val tint by animateColorAsState(TABS.getOrNull(i)?.colour?.invoke(P) ?: P.accent, Springs.medium(), label = "tint")
    BoxWithConstraints(
        Modifier.fillMaxWidth().background(P.bar).drawBehind { drawLine(P.line, Offset(0f, 0f), Offset(size.width, 0f), 1f) }
            .navigationBarsPadding().height(64.dp).padding(horizontal = 6.dp)
    ) {
        val w = maxWidth / TABS.size
        Box(
            Modifier.width(w).fillMaxHeight().graphicsLayer {
                translationX = x.value * w.toPx()
                val stretch = (abs(x.velocity) * 0.09f).coerceAtMost(0.55f)
                scaleX = (1f + stretch) * shown; scaleY = (1f - stretch * 0.3f) * shown; alpha = shown
            }, contentAlignment = Alignment.Center,
        ) { Box(Modifier.width(62.dp).height(34.dp).background(tint.copy(alpha = 0.15f), RoundedCornerShape(17.dp))) }
        Row(Modifier.fillMaxSize()) {
            TABS.forEachIndexed { j, t ->
                val on = j == i
                val hop = remember { Animatable(1f) }
                LaunchedEffect(on) { if (on) { hop.snapTo(0.72f); hop.animateTo(1f, Springs.bouncy()) } }
                val col by animateColorAsState(if (on) t.colour(P) else P.soft, Springs.medium(), label = "tab")
                val ink by animateColorAsState(if (on) P.ink else P.soft, Springs.medium(), label = "label")
                Column(
                    Modifier.width(w).fillMaxHeight().squish(t.label, sink = 0.86f, tilt = 0f, haptic = "tick") { pick(t.id) },
                    horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = androidx.compose.foundation.layout.Arrangement.Center,
                ) {
                    Icon(t.icon, col, 23.dp, if (on) 2.1f else 1.8f, Modifier.graphicsLayer { scaleX = hop.value; scaleY = hop.value; translationY = if (on) -1.5f * density else 0f })
                    Spacer(Modifier.height(3.dp))
                    BasicText(t.label, style = TextStyle(color = ink, fontSize = 10.5.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 0.2.sp))
                }
            }
        }
    }
}

/** The log button: everything that can be logged, as on every tab of the page. The plus turns as it is pressed. */
@Composable
private fun Fab(opening: Boolean, modifier: Modifier, tap: () -> Unit) {
    val P = LocalPalette.current
    // While the log is on its way the plus has turned a quarter: the tap was heard.
    val turn by animateFloatAsState(if (opening) 90f else 0f, Springs.medium(), label = "fab")
    Box(
        modifier.size(58.dp).squish("Log something", sink = 0.88f, tilt = 0f) {
            tap()
        }.graphicsLayer { shadowElevation = 10f * density; shape = RoundedCornerShape(20.dp); clip = true }.background(P.accent),
        contentAlignment = Alignment.Center,
    ) { Icon("plus", P.onAccent, 26.dp, 2.6f, Modifier.graphicsLayer { rotationZ = turn }) }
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
        exit = fadeOut(tween(160)) + scaleOut(tween(160), targetScale = 0.96f),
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
