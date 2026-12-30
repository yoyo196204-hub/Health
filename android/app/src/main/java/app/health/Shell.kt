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
import androidx.compose.foundation.layout.BoxScope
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.delay
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs
import androidx.activity.compose.PredictiveBackHandler
import androidx.compose.runtime.derivedStateOf
import androidx.compose.ui.layout.onSizeChanged

/**
 * The app's screens, drawn natively: the tab bar, Today, Food (Food.kt), Heart (Heart.kt), Insights (Insights.kt), You (You.kt),
 * every page pushed over them (Add.kt, Day.kt, Watch.kt, Page.kt), every sheet (Sheet.kt, LogSheet.kt, Why.kt), the log
 * button and the toasts. The page underneath is the engine: it works out every figure and hands each screen over
 * (native.js shellToday, shellFood, …), so the two can never disagree. It is drawn only as a fallback, if a screen's
 * reader fails (written to the error log; test/robust.js opens every screen and taps every button to keep that from happening). Before the page has loaded,
 * Today comes from the app's own engine (NativeToday.kt), which is checked against the page's after that. A tap here is sent back as the
 * page's own act, so each thing is done one way. The shell keeps no data of its own.
 */
class ShellState(private val onError: (Throwable) -> Unit = {}) {
    var tab by mutableStateOf("today")
    /** The page has something up over its tab (a sheet, a page, the quick log): it is shown, not the native screen. */
    var cover by mutableStateOf(false)
    var today by mutableStateOf<TodayData?>(null)
    /** Food's figures, while Food is the tab and the page hands them over (on a wide screen it keeps its own Food). */
    var food by mutableStateOf<FoodData?>(null)
    /** Heart's Recovery and Sleep, while Heart is the tab and the page hands them over (Cardio and a morning check are the page's). */
    var heart by mutableStateOf<HeartData?>(null)
    /** Insights' Brief and Body, while Insights is the tab and the page hands them over (Long run and Links are the page's). */
    var insights by mutableStateOf<InsightsData?>(null)
    /** You: the targets and every setting, while You is open (each setting's own page is the page's). */
    var you by mutableStateOf<YouData?>(null)
    /** The weigh-in or the waist, while the page has it open over a native screen (Sheet.kt). */
    var sheet by mutableStateOf<SheetData?>(null)
    /** Adding food, while the page has its add page open on a phone (Add.kt); its forms stay the page's. */
    var add by mutableStateOf<AddData?>(null)
    /** One day as a timeline, while the page has a day open on a phone (Day.kt). */
    var day by mutableStateOf<DayData?>(null)
    /** The watch's page, every measure or one measure's chart, while the page has it open on a phone (Watch.kt). */
    var watch by mutableStateOf<WatchData?>(null)
    /** A settings page the page read off its own screen, while it is open on a phone (Page.kt). */
    var page by mutableStateOf<PageData?>(null)
    /** The backup needs you: a dot on the face at the top of each screen. */
    var youDue by mutableStateOf(false)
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
    /** The page has said where it is at least once: until then nothing of it is shown. */
    var heard by mutableStateOf(false); private set
    /** A tab was picked whose figures have not come yet: the one before stays until they do. */
    var waiting by mutableStateOf(false)
    private var asked: String? = null; private var askedAt = 0L
    fun pick(id: String) { tab = id; asked = id; askedAt = android.os.SystemClock.uptimeMillis(); waiting = true }
    /** The settings pages open on one another, the one shown last, so going back shows the one before at once. */
    val stack = androidx.compose.runtime.mutableStateListOf<PageData>()
    private fun stacked(p: PageData) {
        val at = stack.indexOfFirst { it.key == p.key }
        if (at >= 0) { while (stack.size > at + 1) stack.removeAt(stack.lastIndex); stack[at] = p } else stack.add(p)
    }

    fun take(json: String) {
        val o = try { JSONObject(json) } catch (e: Exception) { return }
        heard = true
        // A message sent before the page heard of the tab just picked does not pull the frame back to the old one.
        val from = o.optString("tab", tab)
        if (asked == null || from == asked || android.os.SystemClock.uptimeMillis() - askedAt > 3000) { tab = from; asked = null; waiting = false }
        cover = o.optBoolean("cover", false)
        if (cover) opening = false
        if (o.has("wide")) wide = o.optBoolean("wide", false)
        haptics = o.optString("haptics", "full")
        youDue = o.optBoolean("youDue", false)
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
        if (from == "food") {
            val f = o.optJSONObject("food")
            if (f == null) { food = null; lastFood = "" }
            else { val raw = f.toString(); if (raw != lastFood) try { food = FoodData.of(f); lastFood = raw } catch (e: Exception) { onError(e); food = null; lastFood = "" } }
        }
        if (from == "recovery") {
            val h = o.optJSONObject("heart")
            if (h == null) { heart = null; lastHeart = "" }
            else { val raw = h.toString(); if (raw != lastHeart) try { heart = HeartData.of(h); lastHeart = raw } catch (e: Exception) { onError(e); heart = null; lastHeart = "" } }
        }
        if (from == "review") {
            val h = o.optJSONObject("insights")
            if (h == null) { insights = null; lastInsights = "" }
            else { val raw = h.toString(); if (raw != lastInsights) try { insights = InsightsData.of(h); lastInsights = raw } catch (e: Exception) { onError(e); insights = null; lastInsights = "" } }
        }
        if (from == "me") {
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
        enter = if (moving) slideInHorizontally(spring(dampingRatio = 0.9f, stiffness = 520f)) { it } else fadeIn(tween(140)),
        exit = if (moving) slideOutHorizontally(spring(dampingRatio = 1f, stiffness = 650f)) { it } else fadeOut(tween(120)),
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
            val stay = pushedUp || depth > 0.01f || (s.waiting && !s.cover)
            if (which != null) kept.value = which else if (!stay) kept.value = null
            val under = which ?: kept.value.takeIf { stay }
            val kToday = remember { mutableStateOf<TodayData?>(null) }; s.today?.let { kToday.value = it }
            val kFood = remember { mutableStateOf<FoodData?>(null) }; s.food?.let { kFood.value = it }
            val kHeart = remember { mutableStateOf<HeartData?>(null) }; s.heart?.let { kHeart.value = it }
            val kIns = remember { mutableStateOf<InsightsData?>(null) }; s.insights?.let { kIns.value = it }
            val kYou = remember { mutableStateOf<YouData?>(null) }; s.you?.let { kYou.value = it }
            // Before the page has said anything there is nothing right to show of it: a quiet heart instead, on the
            // app's own colour, so a start goes straight from the icon to your Today with no half-made screen between.
            var late by remember { mutableStateOf(false) }
            LaunchedEffect(Unit) { delay(15_000); late = true }
            BootCover(under == null && !s.heard && !late)

            // Back: the pages and sheets above put themselves away; here, with none up, it is the page's own way back.
            // On Today with nothing up it is left to the phone, which shows its home screen behind as you pull.
            val leaving = remember { Animatable(0f) }
            PredictiveBackHandler(enabled = s.heard && (s.cover || wide || s.tab != "today")) { events ->
                try { events.collect { e -> if (s.motion) leaving.snapTo(e.progress) }; a.goBack() }
                finally { kotlinx.coroutines.withContext(kotlinx.coroutines.NonCancellable) { leaving.animateTo(0f, Springs.medium()) } }
            }
            AnimatedVisibility(
                visible = under != null,
                enter = fadeIn(spring(stiffness = 700f)) + scaleIn(Springs.medium(), initialScale = 0.98f),
                exit = fadeOut(tween(110)) + scaleOut(tween(110), targetScale = 0.985f),
            ) {
                // Over the page: it takes every touch, so none reaches the page drawn underneath.
                Box(Modifier.fillMaxSize()
                    .graphicsLayer { val k = depth * (1f - back.value); translationX = -size.width * 0.22f * k; scaleX = 1f - 0.04f * k - 0.06f * leaving.value; scaleY = scaleX }
                    .drawWithContent { drawContent(); val k = depth * (1f - back.value); if (k > 0.01f) drawRect(Color.Black, alpha = 0.28f * k) }
                    .background(P.bg).pointerInput(Unit) { awaitPointerEventScope { while (true) awaitPointerEvent() } }
                    .windowInsetsPadding(bars), contentAlignment = Alignment.TopCenter) { Box(Modifier.column()) {
                    val shown = remember { mutableStateOf("today") }
                    if (under != null) shown.value = under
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
                if (s.opening) { s.opening = false; a.emit("shellSync", "{}") }
            }

            val keyboard = WindowInsets.ime.getBottom(LocalDensity.current) > 0
            AnimatedVisibility(
                visible = !s.cover && !keyboard && !wide, modifier = Modifier.align(Alignment.BottomCenter),
                enter = slideInVertically(Springs.medium()) { it } + fadeIn(), exit = slideOutVertically(tween(160)) { it } + fadeOut(tween(160)),
            ) {
                Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.BottomCenter) { Box(Modifier.widthIn(max = 560.dp).fillMaxWidth()) { TabBar(s.tab, { id ->
                    if (id == s.tab) s.again++ else s.pick(id)
                }, { id -> a.goTab(id) }) } }
            }

            // Adding food, over the page's own add page, which stays underneath for its forms and sheets.
            val add = s.add
            Pushed(add != null && !wide, bars.union(WindowInsets.ime), back, { a.go(Go.act("close")) }) {
                val shown = remember { mutableStateOf<AddData?>(null) }
                if (add != null) shown.value = add
                shown.value?.let { d -> AddScreen(d, { g -> a.go(g) }) { q -> a.emit("query", JSONObject().put("q", q).toString()) } }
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

            ToastHost(s, which != null || ((s.add != null || s.day != null || s.watch != null || s.page != null) && !wide), Modifier.align(Alignment.BottomCenter).windowInsetsPadding(bars).padding(bottom = 64.dp + 18.dp)) { a.toastAct() }
        }
    }
}

/**
 * Four tabs on a pill that moves between them on a spring. On its way it stretches with its speed and settles round,
 * like a drop of liquid, and takes on the colour of the tab it lands on; the icon it lands on hops.
 */
@Composable
private fun TabBar(current: String, over: (String) -> Unit, pick: (String) -> Unit) {
    val P = LocalPalette.current
    val chosen = rememberPicked(current)
    val i = TABS.indexOfFirst { it.id == chosen.v }
    val pill = rememberPill(i); val x = pill.x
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
        // The same slide as every other pill (Pill.kt): the screen changes as it crosses a tab.
        Row(Modifier.fillMaxSize().pillSlide(pill, TABS.size, over = { TABS[it].id.let { id -> chosen.pick(id); over(id) } }, done = { pick(TABS[it].id) })) {
            TABS.forEachIndexed { j, t ->
                val on = j == i
                val hop = remember { Animatable(1f) }
                LaunchedEffect(on) { if (on) { hop.snapTo(0.72f); hop.animateTo(1f, Springs.bouncy()) } }
                val col by animateColorAsState(if (on) t.colour(P) else P.soft, Springs.medium(), label = "tab")
                val ink by animateColorAsState(if (on) P.ink else P.soft, Springs.medium(), label = "label")
                Column(
                    Modifier.width(w).fillMaxHeight().squish(t.label, sink = 0.86f, tilt = 0f, haptic = "tick") { chosen.pick(t.id); over(t.id); pick(t.id) },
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
