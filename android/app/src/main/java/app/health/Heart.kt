package app.health

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.PathMeasure
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt

// ---------- the figures, as the page hands them over (native.js shellHeart) ----------

/** A chart as its series, by day index: what the page draws as an SVG (ui.js chart), to be drawn and read here. */
data class ChartV(
    val n: Int, val x: List<String>, val dots: List<Triple<Int, Float, Boolean>>, val line: List<Pair<Int, Float>>,
    val bars: List<Triple<Int, Float, String>>, val band: Pair<Float, Float>?, val goal: Float?, val zero: Boolean, val dp: Int,
    val c: String, val now: Boolean, val read: List<String>, val last: Int, val ci: List<Pair<Float, Float>> = emptyList(),
)
data class TBarV(val i: Int, val a: Float, val b: Float, val off: Boolean)
data class TimingV(val n: Int, val x: List<String>, val y0: Float, val y1: Float, val step: Float, val on: Float, val off: Float, val bars: List<TBarV>, val read: List<String>, val last: Int, val usual: String)
data class PartV(val l: String, val note: String, val v: String, val z: Float?, val to: String)
data class LinkV(val t: String, val href: String)
data class HeroV(
    val level: String, val zone: String, val head: String, val sub: String, val ringF: Float, val ringV: String, val ringU: String, val ringL: String,
    val pips: List<Pair<String, Boolean>>, val parts: List<PartV>, val why: List<LinkV>, val note: String, val how: LinkV?, val btn: Pair<String, Go>?,
    val hint: String?, val hintB: String,
)
data class HistV(val k: String, val d: String, val t: String)
data class TrendV(
    val stats: List<Pair<String, String>>, val sureF: Float?, val sureL: String, val chart: ChartV?, val key: List<Pair<String, String>>,
    val text: String, val flag: Boolean, val hist: List<HistV>, val how: LinkV?,
)
data class NightRowV(val k: String, val d: String, val h: String, val t: String, val vw: String, val bad: Boolean, val seg: List<Triple<Float, Float, Int>>, val tot: List<Float>?)
data class ScreenV(val ask: String?, val chart: ChartV?, val text: String, val how: LinkV?)
data class OvernightV(val hv: ChartV?, val hvText: String, val br: ChartV?, val brText: String, val more: String, val how: LinkV?)
data class SleepV(val chart: ChartV?, val text: String, val how: LinkV?, val regular: LinkV?, val timing: TimingV?, val nights: List<NightRowV>, val screen: ScreenV?, val night: OvernightV?)
data class SyncV(val busy: Boolean, val bad: Boolean, val lag: Boolean, val t: String)

class HeartData(
    val sub: String, val eyebrow: String, val rest: Int, val strapOn: Boolean, val strapRec: Boolean, val bpm: Int?, val sync: SyncV?, val pulling: Boolean,
    val due: DueV?, val hero: HeroV, val trend: String, val hrv: TrendV, val rhr: TrendV, val illOn: Boolean, val illT: String, val illHow: LinkV?,
    val sleep: SleepV, val watch: String, val cardio: PageData? = null, val am: PageData? = null,
) {
    companion object {
        private fun <T> JSONArray?.each(f: (Int) -> T?): List<T> = if (this == null) emptyList() else (0 until length()).mapNotNull { f(it) }
        private fun JSONArray?.strings(): List<String> = each { this!!.optString(it) }
        private fun JSONObject.f(k: String, d: Float = 0f): Float = optDouble(k, d.toDouble()).toFloat().takeIf { it.isFinite() } ?: d
        private fun link(o: JSONObject?): LinkV? = o?.let { LinkV(it.optString("t"), it.optString("href")) }
        private fun pair(a: JSONArray?): Pair<Float, Float>? = a?.takeIf { it.length() >= 2 }?.let { it.optDouble(0).toFloat() to it.optDouble(1).toFloat() }?.takeIf { it.first.isFinite() && it.second.isFinite() }

        fun chart(o: JSONObject?): ChartV? {
            o ?: return null
            val n = o.optInt("n").takeIf { it > 0 } ?: return null
            fun fin(a: JSONArray, i: Int) = a.optDouble(i).toFloat().takeIf { it.isFinite() }
            return ChartV(
                n, o.optJSONArray("x").strings(),
                o.optJSONArray("dots").each { j -> o.optJSONArray("dots")!!.optJSONArray(j)?.let { p -> fin(p, 1)?.let { v -> Triple(p.optInt(0), v, p.optInt(2) == 1) } } },
                o.optJSONArray("line").each { j -> o.optJSONArray("line")!!.optJSONArray(j)?.let { p -> fin(p, 1)?.let { v -> p.optInt(0) to v } } },
                o.optJSONArray("bars").each { j -> o.optJSONArray("bars")!!.optJSONArray(j)?.let { p -> fin(p, 1)?.let { v -> Triple(p.optInt(0), v, p.optString(2)) } } },
                pair(o.optJSONArray("band")), if (o.isNull("goal")) null else o.f("goal", Float.NaN).takeIf { it.isFinite() },
                o.optBoolean("zero"), o.optInt("dp"), o.optString("c"), o.optBoolean("now"),
                o.optJSONArray("read").strings(), o.optInt("last", -1), o.optJSONArray("ci").each { j -> pair(o.optJSONArray("ci")!!.optJSONArray(j)) },
            )
        }
        private fun trend(o: JSONObject?): TrendV {
            val t = o ?: JSONObject(); val s = t.optJSONObject("sure")
            return TrendV(
                t.optJSONArray("stats").each { j -> t.optJSONArray("stats")!!.optJSONArray(j)?.let { it.optString(0) to it.optString(1) } },
                s?.f("f", 0.5f), s?.optString("l") ?: "", chart(t.optJSONObject("chart")),
                t.optJSONArray("key").each { j -> t.optJSONArray("key")!!.optJSONArray(j)?.let { it.optString(0) to it.optString(1) } },
                t.optString("text"), t.optBoolean("flag"),
                t.optJSONArray("hist").each { j -> t.optJSONArray("hist")!!.optJSONObject(j)?.let { HistV(it.optString("k"), it.optString("d"), it.optString("t")) } },
                link(t.optJSONObject("how")),
            )
        }
        fun due(o: JSONObject?): DueV? = o?.let {
            DueV(it.optBoolean("done"), it.optString("id"), it.optString("c"), it.optString("icon"), it.optString("t"), it.optString("s"), it.optString("b"), Go.of(it.optJSONObject("go")), emptyList(), it.optBoolean("undo"))
        }

        fun of(o: JSONObject): HeartData {
            val h = o.getJSONObject("hero"); val r = h.optJSONObject("ring") ?: JSONObject()
            val sl = o.optJSONObject("sleep") ?: JSONObject(); val tm = sl.optJSONObject("timing"); val sc = sl.optJSONObject("screen"); val nt = sl.optJSONObject("night")
            val st = o.optJSONObject("strap"); val sy = o.optJSONObject("sync"); val ill = o.optJSONObject("ill") ?: JSONObject()
            val hero = HeroV(
                h.optString("level", "unknown"), h.optString("zone"), h.optString("head"), h.optString("sub"),
                r.f("f").coerceIn(0f, 1f), r.optString("v", "–"), r.optString("u"), r.optString("l"),
                h.optJSONArray("pips").each { j -> h.optJSONArray("pips")!!.optJSONObject(j)?.let { it.optString("l") to it.optBoolean("on") } },
                h.optJSONArray("parts").each { j ->
                    h.optJSONArray("parts")!!.optJSONObject(j)?.let { p -> PartV(p.optString("l"), p.optString("note"), p.optString("v"), if (p.isNull("z")) null else p.f("z").coerceIn(-2.5f, 2.5f), p.optString("to")) }
                },
                h.optJSONArray("why").each { j -> link(h.optJSONArray("why")!!.optJSONObject(j)) }, h.optString("note"), link(h.optJSONObject("how")),
                h.optJSONObject("btn")?.let { b -> Go.of(b.optJSONObject("go"))?.let { b.optString("t") to it } },
                h.optJSONObject("hint")?.optString("t"), h.optJSONObject("hint")?.optString("b") ?: "",
            )
            val sleep = SleepV(
                chart(sl.optJSONObject("chart")), sl.optString("text"), link(sl.optJSONObject("how")), link(sl.optJSONObject("regular")),
                tm?.let { t ->
                    TimingV(
                        t.optInt("n"), t.optJSONArray("x").strings(), t.f("y0"), t.f("y1", 1f), t.f("step", 120f).coerceAtLeast(30f), t.f("on"), t.f("off"),
                        t.optJSONArray("bars").each { j -> t.optJSONArray("bars")!!.optJSONArray(j)?.let { TBarV(it.optInt(0), it.optDouble(1).toFloat(), it.optDouble(2).toFloat(), it.optInt(3) == 1) } },
                        t.optJSONArray("read").strings(), t.optInt("last", -1), t.optString("usual"),
                    )
                }?.takeIf { it.n > 1 && it.y1 > it.y0 },
                sl.optJSONArray("nights").each { j ->
                    sl.optJSONArray("nights")!!.optJSONObject(j)?.let { n ->
                        val s = n.optJSONObject("st")
                        NightRowV(
                            n.optString("k"), n.optString("d"), n.optString("h"), n.optString("t"), n.optString("vw"), n.optBoolean("bad"),
                            s?.optJSONArray("seg").each { q -> s!!.optJSONArray("seg")!!.optJSONArray(q)?.let { Triple(it.optDouble(0).toFloat(), it.optDouble(1).toFloat(), it.optInt(2)) } },
                            s?.takeIf { !it.has("seg") }?.let { listOf(it.f("w"), it.f("l"), it.f("d"), it.f("r")) },
                        )
                    }
                },
                sc?.let { ScreenV(it.optString("ask").ifEmpty { null }, chart(it.optJSONObject("chart")), it.optString("text"), link(it.optJSONObject("how"))) },
                nt?.let { OvernightV(chart(it.optJSONObject("hv")), it.optString("hvText"), chart(it.optJSONObject("br")), it.optString("brText"), it.optString("more"), link(it.optJSONObject("how"))) },
            )
            return HeartData(
                o.optString("sub", "rec"), o.optString("eyebrow"), o.optInt("rest", 60).coerceIn(30, 120),
                st?.optBoolean("on") ?: false, st?.optBoolean("rec") ?: false, st?.takeIf { !it.isNull("bpm") && it.has("bpm") }?.optInt("bpm"),
                sy?.let { SyncV(it.optBoolean("busy"), it.optBoolean("bad"), it.optBoolean("lag"), it.optString("t")) }, o.optBoolean("pulling"),
                due(o.optJSONObject("due")), hero, o.optString("trend", "hrv"), trend(o.optJSONObject("hrv")), trend(o.optJSONObject("rhr")),
                ill.optBoolean("on"), ill.optString("t"), link(ill.optJSONObject("how")), sleep, o.optString("watch"),
                o.optJSONObject("cardio")?.let { PageData.of(it) }?.takeIf { it.blocks.isNotEmpty() },
                o.optJSONObject("am")?.let { PageData.of(it) }?.takeIf { it.blocks.isNotEmpty() },
            )
        }
    }
}

// ---------- the screen ----------

/**
 * Heart, drawn natively: Recovery and Sleep. The ring beats at your resting heart rate; the parts it is made of slide
 * to where they sit against your usual; every chart can be read by touching or dragging along it, a detent at each
 * day. Pull the page down to read the watch now. Cardio is the page's own cards, drawn here; only a morning check while it runs stays the page's.
 */
@Composable
fun HeartScreen(d: HeartData, again: Int, go: (Go) -> Unit) {
    val P = LocalPalette.current; val scope = rememberCoroutineScope(); val moving = LocalMotion.current
    val scroll = rememberScrollState()
    LaunchedEffect(again) { if (again > 0) scroll.animateScrollTo(0, Springs.heavy()) }
    // The part shown follows a tap at once; the page is told, and its answer only moves it when it differs.
    var sub by remember { mutableStateOf(d.sub) }
    LaunchedEffect(d.sub) { sub = d.sub }
    var trend by remember { mutableStateOf(d.trend) }
    LaunchedEffect(d.trend) { trend = d.trend }

    // Where each section is, so a part of the number can take you to it.
    val at = remember { mutableStateMapOf<String, Float>() }
    var top by remember { mutableFloatStateOf(0f) }
    var jump by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(jump, sub) {
        val id = jump ?: return@LaunchedEffect
        delay(if (moving) 260 else 30)
        at[id]?.let { y -> scroll.animateScrollTo((scroll.value + y - top - 12f).roundToInt().coerceAtLeast(0), Springs.heavy()) }
        jump = null
    }
    fun pickSub(v: String) { if (v != sub) { sub = v; go(Go.act("sub", "t" to "recovery", "v" to v)) } }
    fun goTo(id: String) {
        when (id) {
            "rc-hrv", "rc-rhr" -> { trend = id.removePrefix("rc-"); go(Go.act("htr", "v" to trend)); pickSub("rec") }
            "rc-sleep", "rc-night" -> pickSub("sleep")
        }
        jump = if (id == "rc-rhr") "rc-hrv" else id
    }
    fun Modifier.mark(id: String) = onGloballyPositioned { at[id] = it.positionInRoot().y }

    Pull(pulling = d.pulling || d.sync?.busy == true, rest = d.rest, onPull = { go(Go.act("refresh")) },
        modifier = Modifier.fillMaxSize().onGloballyPositioned { top = it.positionInRoot().y }) {
        Column(
            Modifier.fillMaxSize().verticalScroll(scroll).padding(horizontal = 16.dp).padding(top = 14.dp, bottom = 64.dp + 100.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            HeartHeader(d, go, Modifier.arrive(0))
            Seg(listOf("rec" to "Recovery", "sleep" to "Sleep", "cardio" to "Cardio"), sub, Modifier.arrive(1)) { pickSub(it) }
            AnimatedContent(
                targetState = sub, label = "sub",
                transitionSpec = {
                    val order = listOf("rec", "sleep", "cardio")
                    val dir = if (order.indexOf(targetState) >= order.indexOf(initialState)) 1 else -1
                    (slideInHorizontally(Springs.medium()) { dir * it / 4 } + fadeIn(tween(180))) togetherWith (slideOutHorizontally(Springs.medium()) { -dir * it / 5 } + fadeOut(tween(110)))
                },
            ) { s ->
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    if (s == "cardio") {
                        // Cardio is the page's own cards, read off it; until they arrive the part shows nothing but the bar.
                        d.cardio?.let { PgCards(it, go, from = 2) }
                    } else if (s == "sleep") {
                        SleepCard(d.sleep, go, Modifier.mark("rc-sleep").arrive(2))
                        d.sleep.screen?.let { ScreenCard(it, go, Modifier.arrive(3)) }
                        d.sleep.night?.let { NightCard(it, go, Modifier.mark("rc-night").arrive(4)) }
                    } else {
                        // A morning check under way: the breathing orb and the live heart, drawn here every frame.
                        d.am?.let { PgCards(it, go, from = 2) }
                        d.due?.let { DueCardF(it, FoodActs(go, { _, _, _ -> }, { _, _, _ -> }), Modifier.arrive(2)) }
                        HeroCard(d, go, ::goTo, Modifier.arrive(3))
                        TrendCard(d, trend, { trend = it; go(Go.act("htr", "v" to it)) }, go, Modifier.mark("rc-hrv").arrive(4))
                        IllLine(d, go, Modifier.arrive(5))
                    }
                    WatchRow(d.watch, go, Modifier.arrive(6))
                }
            }
        }
    }
}

// ---------- the top: the title, the strap, the sync ----------

@Composable
private fun HeartHeader(d: HeartData, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current
    // The resting and maximum rates on a line of their own; on a narrow phone the strap shows only its icon (or its
    // rate, once on), so the title never has to wrap.
    BoxWithConstraints(modifier.fillMaxWidth().padding(horizontal = 2.dp)) {
        val narrow = maxWidth < 350.dp
        Column {
            Eyebrow(d.eyebrow)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Txt("Heart", 30.sp, P.ink, FontWeight.Bold, spacing = (-0.5).sp, lines = 1, modifier = Modifier.weight(1f))
                StrapPill(d, go, narrow)
                d.sync?.let { Spacer(Modifier.width(8.dp)); SyncPill(it, go) }
                Spacer(Modifier.width(8.dp)); YouButton(go)
            }
        }
    }
}

@Composable
private fun StrapPill(d: HeartData, go: (Go) -> Unit, narrow: Boolean = false) {
    val P = LocalPalette.current; val moving = LocalMotion.current
    // On: the icon beats at the strap's own heart rate.
    val beat = if (d.strapOn && moving) {
        val period = (60000 / (d.bpm ?: 70).coerceIn(35, 200))
        rememberInfiniteTransition(label = "strap").animateFloat(1f, 1f, infiniteRepeatable(keyframes { durationMillis = period; 1f at 0; 1.22f at period / 7; 1f at period / 3; 1.1f at period / 2; 1f at period * 2 / 3 }), label = "b")
    } else remember { mutableFloatStateOf(1f) }
    Row(
        Modifier.squish(if (d.strapOn) "The strap, ${d.bpm ?: "–"} bpm" else "The strap", sink = 0.9f) { go(Go.href("#strap-live")) }
            .background(if (d.strapOn) P.heart.copy(alpha = 0.14f) else P.bg3, RoundedCornerShape(50)).padding(horizontal = 11.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon("strap", if (d.strapOn) P.heart else P.soft, 17.dp, 2f, Modifier.graphicsLayer { scaleX = beat.value; scaleY = beat.value })
        if (d.strapOn || !narrow) Spacer(Modifier.width(5.dp))
        if (d.strapOn || !narrow) Txt(if (d.strapOn) "${d.bpm ?: "–"}" else "Strap", 13.sp, if (d.strapOn) P.heart else P.ink2, FontWeight.Bold, tnum = true, lines = 1)
        if (d.strapRec) { Spacer(Modifier.width(5.dp)); Box(Modifier.size(6.dp).background(P.bad, CircleShape)) }
    }
}

@Composable
private fun SyncPill(s: SyncV, go: (Go) -> Unit) {
    val P = LocalPalette.current; val moving = LocalMotion.current
    val c = when { s.bad -> P.bad; s.lag -> P.mid; else -> P.good }
    val spin = if (s.busy && moving) rememberInfiniteTransition(label = "sync").animateFloat(0f, 360f, infiniteRepeatable(tween(900, easing = LinearEasing)), label = "r")
        else remember { mutableFloatStateOf(0f) }
    Row(
        Modifier.squish("${s.t}: read Health Connect now", sink = 0.9f) { go(Go.act("sync")) }.background(P.bg3, RoundedCornerShape(50)).padding(horizontal = 11.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (s.busy) Icon("sync", P.soft, 15.dp, 2.2f, Modifier.graphicsLayer { rotationZ = spin.value })
        else Box(Modifier.size(7.dp).background(c, CircleShape))
        Spacer(Modifier.width(6.dp))
        Txt(s.t, 12.5.sp, P.ink2, FontWeight.SemiBold, lines = 1)
    }
}

/** A row of choices on a track, with a pill that springs to the one picked. */
@Composable
internal fun Seg(items: List<Pair<String, String>>, cur: String, modifier: Modifier = Modifier, small: Boolean = false, pick: (String) -> Unit) {
    val P = LocalPalette.current
    val i = items.indexOfFirst { it.first == cur }.coerceAtLeast(0)
    val x = remember { Animatable(i.toFloat()) }
    LaunchedEffect(i) { x.animateTo(i.toFloat(), spring(dampingRatio = 0.7f, stiffness = 520f)) }
    val h = if (small) 34.dp else 40.dp
    BoxWithConstraints(modifier.fillMaxWidth().height(h).background(P.bg3, RoundedCornerShape(50)).padding(3.dp)) {
        val w = maxWidth / items.size
        Box(
            Modifier.width(w).fillMaxHeight().graphicsLayer {
                translationX = x.value * w.toPx()
                val st = (abs(x.velocity) * 0.05f).coerceAtMost(0.25f); scaleX = 1f + st; scaleY = 1f - st * 0.3f
                shadowElevation = if (P.dark) 0f else 2f * density; shape = RoundedCornerShape(50); clip = true
            }.background(P.bg2)
        )
        Row(Modifier.fillMaxSize()) {
            items.forEach { (v, l) ->
                Box(Modifier.width(w).fillMaxHeight().squish(l, sink = 0.93f, tilt = 0f, haptic = "tick") { pick(v) }, contentAlignment = Alignment.Center) {
                    Txt(l, if (small) 13.sp else 14.sp, if (v == cur) P.ink else P.soft, FontWeight.SemiBold, lines = 1)
                }
            }
        }
    }
}

// ---------- pull to read the watch ----------

/**
 * Pulled down from the top, a heart fills as it comes; let go past the line and it beats, at your resting rate,
 * until the watch has been read. The page underneath does the reading (app.js refresh), and says what came in.
 */
@Composable
private fun Pull(pulling: Boolean, rest: Int, onPull: () -> Unit, modifier: Modifier, content: @Composable () -> Unit) {
    val P = LocalPalette.current; val feel = LocalFeel.current; val scope = rememberCoroutineScope(); val moving = LocalMotion.current
    val pull = remember { Animatable(0f) }
    var held by remember { mutableStateOf(false) }
    var crossed by remember { mutableStateOf(false) }
    val busy by rememberUpdatedState(pulling)
    val fire by rememberUpdatedState(onPull)
    BoxWithConstraints(modifier) {
        val line = with(androidx.compose.ui.platform.LocalDensity.current) { 84.dp.toPx() }
        val rest_ = with(androidx.compose.ui.platform.LocalDensity.current) { 62.dp.toPx() }
        // Held while the page reads; it springs back once that is done, and not before half a second, so it is seen.
        LaunchedEffect(held) {
            if (!held) return@LaunchedEffect
            delay(600)
            while (busy) delay(120)
            held = false; crossed = false
            pull.animateTo(0f, Springs.medium())
        }
        val conn = remember(line) {
            object : NestedScrollConnection {
                override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
                    if (available.y < 0 && pull.value > 0f && !held) {
                        val take = max(available.y, -pull.value)
                        scope.launch { pull.snapTo(pull.value + take) }
                        return Offset(0f, take)
                    }
                    return Offset.Zero
                }
                override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
                    if (available.y > 0 && source == NestedScrollSource.UserInput && !held) {
                        // Harder to pull the further it goes, as a rubber band.
                        val k = 0.55f * (1f - (pull.value / (line * 2.2f)).coerceIn(0f, 0.8f))
                        scope.launch {
                            pull.snapTo(pull.value + available.y * k)
                            val over = pull.value >= line
                            if (over != crossed) { crossed = over; if (over) feel("detent") }
                        }
                        return Offset(0f, available.y)
                    }
                    return Offset.Zero
                }
                override suspend fun onPreFling(available: Velocity): Velocity {
                    if (held || pull.value <= 0f) return Velocity.Zero
                    if (pull.value >= line) {
                        held = true; fire(); feel("ok")
                        pull.animateTo(rest_, Springs.bouncy())
                    } else { crossed = false; pull.animateTo(0f, Springs.medium()) }
                    return available
                }
            }
        }
        val beat = if (held && moving) {
            val period = 60000 / rest.coerceIn(40, 110)
            rememberInfiniteTransition(label = "pullbeat").animateFloat(1f, 1f, infiniteRepeatable(keyframes { durationMillis = period; 1f at 0; 1.24f at period / 7; 0.96f at period / 3; 1.12f at period / 2; 1f at period * 2 / 3 }), label = "b")
        } else remember { mutableFloatStateOf(1f) }
        Box(Modifier.fillMaxSize().nestedScroll(conn).graphicsLayer { translationY = pull.value * 0.55f }) { content() }
        val f = (pull.value / line).coerceIn(0f, 1.3f)
        if (pull.value > 1f) {
            Canvas(
                Modifier.align(Alignment.TopCenter).offset { IntOffset(0, (pull.value * 0.55f / 2f - 15.dp.toPx()).roundToInt().coerceAtLeast(0)) }.size(30.dp)
                    .graphicsLayer { val s = (0.4f + 0.6f * f.coerceAtMost(1f)) * beat.value; scaleX = s; scaleY = s; alpha = f.coerceAtMost(1f); rotationZ = (1f - f.coerceAtMost(1f)) * -25f }
            ) {
                val p = heartPath(size)
                drawPath(p, P.heart.copy(alpha = 0.18f))
                // It fills from the bottom as it is pulled; full once past the line.
                val lvl = size.height * (1f - f.coerceAtMost(1f))
                drawContext.canvas.save()
                drawContext.canvas.clipRect(0f, lvl, size.width, size.height)
                drawPath(p, P.heart)
                drawContext.canvas.restore()
                drawPath(p, P.heart, style = Stroke(1.6.dp.toPx(), join = StrokeJoin.Round))
            }
        }
    }
}

private fun heartPath(s: Size): Path = Path().apply {
    val w = s.width; val h = s.height
    moveTo(w * 0.5f, h * 0.9f)
    cubicTo(w * 0.12f, h * 0.62f, w * 0.0f, h * 0.38f, w * 0.12f, h * 0.2f)
    cubicTo(w * 0.26f, h * 0.02f, w * 0.46f, h * 0.08f, w * 0.5f, h * 0.27f)
    cubicTo(w * 0.54f, h * 0.08f, w * 0.74f, h * 0.02f, w * 0.88f, h * 0.2f)
    cubicTo(w * 1.0f, h * 0.38f, w * 0.88f, h * 0.62f, w * 0.5f, h * 0.9f)
    close()
}

// ---------- recovery ----------

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun HeroCard(d: HeartData, go: (Go) -> Unit, goTo: (String) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current; val h = d.hero; val moving = LocalMotion.current
    val zc = P.zone(mapOf("go" to "go", "care" to "care", "easy" to "easy")[h.level])
    val known = h.ringF > 0f
    // The ring beats at your resting heart rate: a lub and a smaller dub, then rest.
    val beat = if (moving && known) {
        val period = 60000 / d.rest.coerceIn(40, 110)
        rememberInfiniteTransition(label = "beat").animateFloat(1f, 1f, infiniteRepeatable(keyframes { durationMillis = period; 1f at 0; 1.035f at period / 8; 1f at period / 4; 1.018f at period * 3 / 8; 1f at period / 2 }), label = "b")
    } else remember { mutableFloatStateOf(1f) }
    Column(Modifier.fillMaxWidth().then(modifier).card().clip(RoundedCornerShape(22.dp)).drawBehind {
        // A wash of the zone's colour from the top left, so the card says the day before it is read.
        drawRect(Brush.radialGradient(listOf(zc.copy(alpha = if (P.dark) 0.16f else 0.11f), Color.Transparent), Offset(size.width * 0.18f, size.height * 0.1f), size.width * 0.75f))
    }.padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Ring(h.ringF, zc, 118.dp, 10.dp, Modifier.graphicsLayer { scaleX = beat.value; scaleY = beat.value }, glow = known) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Count(h.ringV, 32.sp, P.ink)
                    Txt(listOf(h.ringU, h.ringL).filter { it.isNotBlank() }.joinToString(" "), 11.5.sp, P.soft, FontWeight.Medium, lines = 1)
                    if (h.pips.isNotEmpty()) {
                        Spacer(Modifier.height(5.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            h.pips.forEachIndexed { j, (l, on) -> Pip(on, zc, j, l) }
                        }
                    }
                }
            }
            Spacer(Modifier.width(16.dp))
            Column(Modifier.weight(1f)) {
                Box(Modifier.background(zc.copy(alpha = 0.15f), RoundedCornerShape(50)).padding(horizontal = 10.dp, vertical = 4.dp)) {
                    Txt(h.zone.uppercase(), 11.sp, zc, FontWeight.Bold, spacing = 0.7.sp, lines = 1)
                }
                Spacer(Modifier.height(8.dp))
                Txt(h.head, 19.sp, P.ink, FontWeight.Bold)
                Spacer(Modifier.height(3.dp))
                Txt(h.sub, 13.5.sp, P.soft)
            }
        }
        if (h.parts.isNotEmpty()) {
            Spacer(Modifier.height(14.dp))
            h.parts.forEachIndexed { j, p -> PartRow(p, j) { goTo(p.to) } }
        }
        if (h.why.isNotEmpty()) {
            Spacer(Modifier.height(10.dp))
            h.why.forEach { w ->
                Row(Modifier.fillMaxWidth().squish(w.t, sink = 0.98f) { go(Go.href(w.href)) }.padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(6.dp).background(zc, CircleShape)); Spacer(Modifier.width(10.dp))
                    Txt(w.t, 13.5.sp, P.ink2, modifier = Modifier.weight(1f)); Icon("fwd", P.faint, 14.dp)
                }
            }
        }
        Spacer(Modifier.height(10.dp))
        NoteWithLink(h.note, h.how, go)
        h.btn?.let { (t, g) -> Spacer(Modifier.height(12.dp)); Solid(t, zc.takeIf { known } ?: P.heart) { go(g) } }
        h.hint?.let { t ->
            Spacer(Modifier.height(10.dp))
            Txt(t, 12.5.sp, P.soft)
            if (h.hintB.isNotBlank()) Txt(h.hintB, 13.sp, P.heart, FontWeight.SemiBold, modifier = Modifier.squish(h.hintB) { go(Go.act("zepp")) }.padding(vertical = 6.dp))
        }
    }
}

/** A number that counts up to itself when it first shows, and rolls to a new value after. Anything not a number is shown as it is. */
@Composable
internal fun Count(v: String, size: androidx.compose.ui.unit.TextUnit, color: Color) {
    val n = v.toIntOrNull(); val moving = LocalMotion.current
    if (n == null) { Txt(v, size, color, FontWeight.Bold, tnum = true, lines = 1); return }
    val a = remember { Animatable(if (moving) 0f else n.toFloat()) }
    LaunchedEffect(n) { if (moving) a.animateTo(n.toFloat(), spring(dampingRatio = 1f, stiffness = 60f)) else a.snapTo(n.toFloat()) }
    Txt(a.value.roundToInt().toString(), size, color, FontWeight.Bold, tnum = true, lines = 1)
}

@Composable
private fun Pip(on: Boolean, c: Color, i: Int, label: String) {
    val P = LocalPalette.current; val moving = LocalMotion.current
    val s = remember { Animatable(if (moving) 0f else 1f) }
    LaunchedEffect(Unit) { delay(500L + 90L * i); s.animateTo(1f, Springs.bouncy()) }
    Box(
        Modifier.size(7.dp).graphicsLayer { scaleX = s.value; scaleY = s.value }.semantics { contentDescription = if (on) label else "$label: none today" }
            .then(if (on) Modifier.background(c, CircleShape) else Modifier.drawBehind { drawCircle(c.copy(alpha = 0.55f), style = Stroke(1.5.dp.toPx())) })
    )
}

/** One part of the number: its value, and a dot on a track that slides out from the middle to where it sits against your usual. */
@Composable
private fun PartRow(p: PartV, i: Int, tap: () -> Unit) {
    val P = LocalPalette.current; val moving = LocalMotion.current
    val z = p.z
    val c = when { z == null -> P.soft; z <= -1f -> P.bad; z <= -0.5f -> P.mid; else -> P.good }
    val pos = remember { Animatable(if (moving) 0.5f else 0.5f + (z ?: 0f) * 0.2f) }
    LaunchedEffect(z) { if (z != null) { delay(if (moving) 260L + 70L * i else 0L); pos.animateTo(0.5f + z * 0.2f, spring(dampingRatio = 0.5f, stiffness = 170f)) } }
    val track = P.named("track")
    Row(
        Modifier.fillMaxWidth().squish("${p.l}, ${p.v}, ${p.note}", sink = 0.98f) { tap() }.padding(vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.width(96.dp)) {
            Txt(p.l, 13.5.sp, if (z == null) P.soft else P.ink, FontWeight.SemiBold, lines = 1)
            Txt(p.note, 11.5.sp, P.faint, lines = 1)
        }
        Canvas(Modifier.weight(1f).height(16.dp).padding(horizontal = 8.dp)) {
            if (z == null) return@Canvas
            val h = 6.dp.toPx(); val y = size.height / 2
            drawRoundRect(Brush.horizontalGradient(listOf(lerp(track, P.bad, 0.45f), track, track, lerp(track, P.good, 0.45f))), Offset(0f, y - h / 2), Size(size.width, h), CornerRadius(h / 2))
            drawLine(P.soft.copy(alpha = 0.6f), Offset(size.width / 2, y - h), Offset(size.width / 2, y + h), 1.5.dp.toPx())
            val x = (pos.value.coerceIn(0f, 1f)) * size.width; val r = 5.5.dp.toPx()
            drawCircle(Color.Black.copy(alpha = 0.18f), r + 1.5.dp.toPx(), Offset(x, y + 1.dp.toPx()))
            drawCircle(P.bg2, r + 2.5.dp.toPx(), Offset(x, y))
            drawCircle(c, r, Offset(x, y))
        }
        Txt(p.v, 13.5.sp, if (z == null) P.faint else P.ink, FontWeight.Bold, tnum = true, lines = 1, modifier = Modifier.width(60.dp).padding(start = 2.dp))
    }
}

@Composable
internal fun NoteWithLink(t: String, how: LinkV?, go: (Go) -> Unit) {
    val P = LocalPalette.current
    if (t.isNotBlank()) Txt(t, 12.5.sp, P.soft)
    how?.let { Txt(it.t, 12.5.sp, P.accent, FontWeight.SemiBold, modifier = Modifier.squish(it.t) { go(Go.href(it.href)) }.padding(vertical = 5.dp)) }
}

@Composable
internal fun Solid(t: String, c: Color, tap: () -> Unit) {
    val P = LocalPalette.current
    Box(Modifier.fillMaxWidth().squish(t, sink = 0.96f) { tap() }.background(c, RoundedCornerShape(16.dp)).padding(vertical = 13.dp), contentAlignment = Alignment.Center) {
        Txt(t, 15.sp, if (P.dark) P.bg else Color.White, FontWeight.Bold, lines = 1)
    }
}

/** Morning HRV and resting heart rate share one card: a switch picks which 30 days are drawn. */
@Composable
private fun TrendCard(d: HeartData, trend: String, pick: (String) -> Unit, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current
    val t = if (trend == "rhr") d.rhr else d.hrv
    Column(modifier.fillMaxWidth().card().padding(16.dp).animateContentSize(Springs.medium())) {
        CardTitle("heart", P.heart, "30 days", t.how, go)
        Spacer(Modifier.height(12.dp))
        Seg(listOf("hrv" to "Morning HRV", "rhr" to "Resting heart rate"), trend, small = true) { if (it != trend) pick(it) }
        Spacer(Modifier.height(14.dp))
        AnimatedContent(targetState = trend, label = "trend", transitionSpec = { fadeIn(tween(200)) togetherWith fadeOut(tween(120)) }) { k ->
            val x = if (k == "rhr") d.rhr else d.hrv
            Column {
                Row(Modifier.fillMaxWidth()) {
                    x.stats.forEachIndexed { j, (v, l) ->
                        Column(Modifier.weight(1f)) {
                            Txt(v, 19.sp, P.ink, FontWeight.Bold, tnum = true, lines = 1)
                            if (j == 2 && x.sureF != null) SureBar(x.sureF, x.sureL)
                            Txt(l, 11.5.sp, P.soft, lines = 2)
                        }
                    }
                }
                x.chart?.let { Spacer(Modifier.height(6.dp)); ScrubChart(it, 150.dp); Legend(x.key, P.named(it.c)) }
                if (x.text.isNotBlank()) { Spacer(Modifier.height(8.dp)); Txt(x.text, 13.sp, if (x.flag) P.bad else P.soft) }
                if (x.hist.isNotEmpty()) History(x.hist, go)
            }
        }
    }
}

@Composable
internal fun CardTitle(icon: String, c: Color, t: String, how: LinkV?, go: (Go) -> Unit) {
    val P = LocalPalette.current
    Row(verticalAlignment = Alignment.CenterVertically) {
        Chip(icon, c, size = 34.dp); Spacer(Modifier.width(10.dp))
        Txt(t, 16.sp, P.ink, FontWeight.SemiBold, modifier = Modifier.weight(1f))
        how?.let { Txt(it.t, 12.5.sp, P.accent, FontWeight.SemiBold, lines = 1, modifier = Modifier.squish(it.t) { go(Go.href(it.href)) }.padding(start = 8.dp, top = 6.dp, bottom = 6.dp)) }
    }
}

/** How sure a figure is, the app's one way: a thin bar whose filled middle is as wide as its interval. */
@Composable
internal fun SureBar(f: Float, label: String) {
    val P = LocalPalette.current
    Canvas(Modifier.padding(vertical = 3.dp).width(54.dp).height(3.dp).semantics { contentDescription = label }) {
        drawRoundRect(P.named("track"), cornerRadius = CornerRadius(size.height))
        val w = size.width * f.coerceIn(0.08f, 1f)
        drawRoundRect(P.soft.copy(alpha = 0.7f), Offset((size.width - w) / 2, 0f), Size(w, size.height), CornerRadius(size.height))
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun Legend(items: List<Pair<String, String>>, c: Color) {
    val P = LocalPalette.current
    FlowRow(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        items.forEach { (k, l) ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Canvas(Modifier.size(14.dp, 10.dp)) {
                    val y = size.height / 2
                    when (k) {
                        "dot" -> drawCircle(P.ink.copy(alpha = 0.55f), 3.dp.toPx(), Offset(size.width / 2, y))
                        "hollow" -> { drawCircle(P.bg2, 3.dp.toPx(), Offset(size.width / 2, y)); drawCircle(P.ink.copy(alpha = 0.7f), 3.dp.toPx(), Offset(size.width / 2, y), style = Stroke(1.3.dp.toPx())) }
                        "line" -> drawLine(c, Offset(0f, y), Offset(size.width, y), 2.4.dp.toPx(), StrokeCap.Round)
                        "band" -> drawRoundRect(P.good.copy(alpha = 0.22f), cornerRadius = CornerRadius(3.dp.toPx()))
                        "goal" -> drawLine(P.soft, Offset(0f, y), Offset(size.width, y), 1.5.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(3.dp.toPx(), 3.dp.toPx())))
                        "off" -> drawRoundRect(P.mid, cornerRadius = CornerRadius(3.dp.toPx()))
                        else -> drawRoundRect(c, cornerRadius = CornerRadius(3.dp.toPx()))
                    }
                }
                Spacer(Modifier.width(5.dp))
                Txt(l, 11.5.sp, P.soft, lines = 1)
            }
        }
    }
}

/** Every morning check, folded away: tap one to open it, drag one left to remove it (with Undo). */
@Composable
internal fun History(rows: List<HistV>, go: (Go) -> Unit, title: String = "Every morning check", stream: String = "hrv") {
    val P = LocalPalette.current
    var open by remember { mutableStateOf(false) }
    val turn by androidx.compose.animation.core.animateFloatAsState(if (open) 90f else 0f, Springs.medium(), label = "chev")
    Column(Modifier.padding(top = 10.dp).fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(P.bg3.copy(alpha = if (P.dark) 0.6f else 0.55f)).animateContentSize(Springs.medium())) {
        Row(Modifier.fillMaxWidth().squish("$title, ${rows.size}", sink = 0.98f) { open = !open }.padding(horizontal = 14.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Txt("$title · ${rows.size}", 13.5.sp, P.ink2, FontWeight.SemiBold, modifier = Modifier.weight(1f))
            Icon("fwd", P.soft, 15.dp, modifier = Modifier.graphicsLayer { rotationZ = turn })
        }
        if (open) {
            Txt("Drag a row left to remove it.", 11.5.sp, P.faint, modifier = Modifier.padding(start = 14.dp, bottom = 4.dp))
            rows.forEach { r -> key(r.k) { HistRow(r, go, stream) } }
        }
    }
}

@Composable
private fun HistRow(r: HistV, go: (Go) -> Unit, stream: String) {
    val P = LocalPalette.current; val feel = LocalFeel.current; val scope = rememberCoroutineScope()
    val x = remember { Animatable(0f) }
    var w by remember { mutableFloatStateOf(1f) }
    var armed by remember { mutableStateOf(false) }
    Box(Modifier.fillMaxWidth().onGloballyPositioned { w = it.size.width.toFloat().coerceAtLeast(1f) }) {
        Row(Modifier.matchParentSize().background(P.bad.copy(alpha = (-x.value / w * 3f).coerceIn(0f, 1f) * 0.9f)).padding(end = 18.dp), horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically) {
            Icon("trash", Color.White, 18.dp, 2f, Modifier.graphicsLayer { val s = if (armed) 1.15f else 0.9f; scaleX = s; scaleY = s })
        }
        Row(
            Modifier.fillMaxWidth().graphicsLayer { translationX = x.value }.background(P.bg3.copy(alpha = 1f).let { lerp(it, P.bg2, 0.35f) })
                .pointerInput(r.k) {
                    detectHorizontalDragGestures(
                        onDragEnd = {
                            scope.launch {
                                if (x.value < -w * 0.36f) { feel("swipe"); x.animateTo(-w, tween(160)); go(Go.act("rmread", "s" to stream, "k" to r.k)); delay(1500); x.snapTo(0f) }
                                else x.animateTo(0f, Springs.bouncy())
                                armed = false
                            }
                        },
                        onDragCancel = { scope.launch { x.animateTo(0f, Springs.bouncy()); armed = false } },
                    ) { ch, dx -> ch.consume(); scope.launch { x.snapTo((x.value + dx).coerceIn(-w, 0f)); val a = x.value < -w * 0.36f; if (a != armed) { armed = a; if (a) feel("detent") } } }
                }
                .squish("${r.d}, ${r.t}", sink = 0.99f, tilt = 0f) { if (stream == "hrv") go(Go.act("hrinfo", "k" to r.k)) }
                .padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Txt(r.d, 13.5.sp, P.ink, FontWeight.SemiBold, lines = 1)
                Txt(r.t, 12.sp, P.soft, lines = 1)
            }
            if (stream == "hrv") Icon("fwd", P.faint, 14.dp)
        }
    }
}

@Composable
private fun IllLine(d: HeartData, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current
    Row(modifier.fillMaxWidth().card().padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
        Chip("spark", if (d.illOn) P.bad else P.soft, waiting = d.illOn, size = 34.dp)
        Column(Modifier.weight(1f).padding(start = 12.dp)) {
            Txt("Early sign of illness", 13.5.sp, P.ink, FontWeight.SemiBold)
            Txt(d.illT, 12.5.sp, if (d.illOn) P.bad else P.soft)
            d.illHow?.let { Txt(it.t, 12.5.sp, P.accent, FontWeight.SemiBold, modifier = Modifier.squish(it.t) { go(Go.href(it.href)) }.padding(top = 4.dp)) }
        }
    }
}

@Composable
private fun WatchRow(t: String, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current
    Row(modifier.fillMaxWidth().squish("Everything the watch recorded", sink = 0.98f) { go(Go.href("#watch")) }.card().padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
        Chip("watch", P.move, size = 34.dp)
        Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
            Txt("Everything the watch recorded", 14.5.sp, P.ink, FontWeight.SemiBold)
            Txt(t, 12.5.sp, P.soft)
        }
        Icon("fwd", P.faint, 16.dp)
    }
}

// ---------- sleep ----------

@Composable
private fun SleepCard(s: SleepV, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current
    Column(modifier.fillMaxWidth().card().padding(16.dp)) {
        CardTitle("moon", P.sleep, "Sleep, 14 nights", s.regular, go)
        s.chart?.let { Spacer(Modifier.height(10.dp)); ScrubChart(it, 160.dp) }
            ?: run { Spacer(Modifier.height(10.dp)); Txt("No nights yet. They show here once the watch syncs.", 13.sp, P.soft) }
        if (s.text.isNotBlank()) { Spacer(Modifier.height(8.dp)); Txt(s.text, 13.sp, P.soft) }
        s.how?.let { Txt(it.t, 12.5.sp, P.accent, FontWeight.SemiBold, modifier = Modifier.squish(it.t) { go(Go.href(it.href)) }.padding(vertical = 5.dp)) }
        s.timing?.let { Spacer(Modifier.height(10.dp)); Txt("When you slept, 30 nights", 12.5.sp, P.soft, FontWeight.SemiBold); TimingChart(it, 170.dp); Legend(listOf("goal" to it.usual, "off" to "over an hour off"), P.sleep) }
        if (s.nights.isNotEmpty()) {
            Spacer(Modifier.height(14.dp))
            Txt("Night by night", 15.sp, P.ink, FontWeight.SemiBold)
            Spacer(Modifier.height(4.dp))
            s.nights.forEachIndexed { j, n -> key(n.k) { NightRow(n, j, go) } }
        }
    }
}

@Composable
private fun NightRow(n: NightRowV, j: Int, go: (Go) -> Unit) {
    val P = LocalPalette.current
    Row(
        Modifier.fillMaxWidth().squish("${n.d}, ${n.h}", sink = 0.98f) { go(Go.act("dayx", "k" to n.k)) }
            .drawBehind { if (j > 0) drawLine(P.line, Offset(0f, 0f), Offset(size.width, 0f), 1f) }.padding(vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Txt("${n.d} · ${n.h}", 14.sp, P.ink, FontWeight.SemiBold, lines = 1)
                if (n.vw.isNotBlank()) {
                    val c = if (n.bad) P.bad else P.good
                    Spacer(Modifier.width(8.dp))
                    Box(Modifier.background(c.copy(alpha = 0.16f), RoundedCornerShape(50)).padding(horizontal = 7.dp, vertical = 1.dp)) { Txt(n.vw.uppercase(), 9.5.sp, c, FontWeight.Bold, spacing = 0.5.sp, lines = 1) }
                }
            }
            if (n.seg.isNotEmpty() || n.tot != null) { Spacer(Modifier.height(5.dp)); Stages(n, j) }
            if (n.t.isNotBlank()) { Spacer(Modifier.height(4.dp)); Txt(n.t, 12.sp, P.soft, lines = 1) }
        }
        Icon("fwd", P.faint, 14.dp)
    }
}

/** The night's stages: a small hypnogram drawn from left to right as it arrives, or the four as one bar. */
@Composable
private fun Stages(n: NightRowV, j: Int) {
    val P = LocalPalette.current; val moving = LocalMotion.current
    val grow = remember { Animatable(if (moving) 0f else 1f) }
    LaunchedEffect(Unit) { delay(120L + 60L * j); grow.animateTo(1f, tween(700, easing = FastOutSlowInEasing)) }
    val col = mapOf(1 to P.bad, 2 to lerp(P.sleep, P.bg3, 0.6f), 3 to P.sleep, 4 to P.pro)
    val row = mapOf(1 to 0, 4 to 1, 2 to 2, 3 to 3)
    Canvas(Modifier.fillMaxWidth(0.82f).height(if (n.seg.isNotEmpty()) 22.dp else 6.dp)) {
        val w = size.width * grow.value
        drawContext.canvas.save(); drawContext.canvas.clipRect(0f, 0f, w, size.height)
        if (n.seg.isNotEmpty()) {
            val end = n.seg.maxOf { it.first + it.second }.coerceAtLeast(1f); val rh = size.height / 4f
            n.seg.forEach { (o, l, c) ->
                drawRoundRect(col[c] ?: P.soft, Offset(o / end * size.width, (row[c] ?: 2) * rh + rh * 0.12f), Size(max(0.5f, l / end * size.width), rh * 0.76f), CornerRadius(1.dp.toPx()))
            }
        } else n.tot?.let { t ->
            val sum = t.sum().coerceAtLeast(1f); var x0 = 0f
            listOf(1, 2, 3, 4).zip(t).forEach { (c, v) -> if (v > 0f) { val ww = v / sum * size.width; drawRect(col[c] ?: P.soft, Offset(x0, 0f), Size(ww - 1f, size.height)); x0 += ww } }
        }
        drawContext.canvas.restore()
    }
}

@Composable
private fun ScreenCard(s: ScreenV, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current
    Column(modifier.fillMaxWidth().card().padding(16.dp)) {
        CardTitle("moon", P.sleep, "Phone after 10 pm", s.how, go)
        Spacer(Modifier.height(8.dp))
        if (s.ask != null) {
            Txt(s.ask, 13.sp, P.soft); Spacer(Modifier.height(12.dp)); Solid("Open Usage access", P.sleep) { go(Go.act("scrallow")) }
        } else {
            s.chart?.let { ScrubChart(it, 130.dp) }
            if (s.text.isNotBlank()) { Spacer(Modifier.height(6.dp)); Txt(s.text, 13.sp, P.soft) }
        }
    }
}

@Composable
private fun NightCard(n: OvernightV, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current
    Column(modifier.fillMaxWidth().card().padding(16.dp)) {
        CardTitle("watch", P.sleep, "Overnight, from the watch", n.how, go)
        n.hv?.let { Spacer(Modifier.height(12.dp)); Txt("Overnight HRV", 14.sp, P.ink, FontWeight.SemiBold); ScrubChart(it, 140.dp); Txt(n.hvText, 13.sp, P.soft) }
        n.br?.let { Spacer(Modifier.height(14.dp)); Txt("Breathing rate in sleep", 14.sp, P.ink, FontWeight.SemiBold); ScrubChart(it, 120.dp); Txt(n.brText, 13.sp, P.soft) }
        if (n.more.isNotBlank()) { Spacer(Modifier.height(10.dp)); Txt(n.more, 13.sp, P.soft) }
    }
}

// ---------- charts you can read with a finger ----------

private fun niceTicks(a: Float, b: Float): List<Float> {
    val raw = (b - a) / 3.5f
    if (!(raw > 0f) || !raw.isFinite()) return emptyList()
    val p = 10.0.pow(floor(log10(raw.toDouble()))).toFloat()
    val step = listOf(1f, 2f, 2.5f, 5f, 10f).map { it * p }.first { it >= raw }
    val out = mutableListOf<Float>(); var v = ceil(a / step) * step
    while (v <= b + 1e-6f && out.size < 12) { out += v; v += step }
    return out
}
private fun fmtV(v: Float, dp: Int): String = if (dp == 0) v.roundToInt().toString() else ((v * 10f).roundToInt() / 10f).let { if (it % 1f == 0f) it.toInt().toString() else it.toString() }
private fun hmOf(m: Float): String { val x = ((m.roundToInt() % 1440) + 1440) % 1440; return "%02d:%02d".format(x / 60, x % 60) }

/** Where the finger is on a chart: the nearest day, as it moves, with a detent as it crosses each one. */
private fun Modifier.scrub(n: Int, left: () -> Float, right: () -> Float, on: (Int) -> Unit): Modifier =
    pointerInput(n) {
        fun at(x: Float) = (((x - left()) / (right() - left()).coerceAtLeast(1f)) * (n - 1)).roundToInt().coerceIn(0, n - 1)
        detectTapGestures { on(at(it.x)) }
    }.pointerInput(n) {
        fun at(x: Float) = (((x - left()) / (right() - left()).coerceAtLeast(1f)) * (n - 1)).roundToInt().coerceIn(0, n - 1)
        detectHorizontalDragGestures(onDragStart = { on(at(it.x)) }) { ch, _ -> ch.consume(); on(at(ch.position.x)) }
    }

@Composable
fun ScrubChart(c: ChartV, h: Dp) {
    val P = LocalPalette.current; val feel = LocalFeel.current; val moving = LocalMotion.current
    val tm = rememberTextMeasurer()
    val col = P.named(c.c)
    var cur by remember(c) { mutableIntStateOf(c.last.coerceIn(-1, c.n - 1)) }
    val cx = remember { Animatable(cur.coerceAtLeast(0).toFloat()) }
    LaunchedEffect(cur) { if (cur >= 0) { if (moving) cx.animateTo(cur.toFloat(), spring(dampingRatio = 0.8f, stiffness = 900f)) else cx.snapTo(cur.toFloat()) } }
    // Drawn in on its first showing: the line traced, the dots and bars rising one after another.
    val draw = remember(c.n, c.c, c.x.firstOrNull()) { Animatable(if (moving) 0f else 1f) }
    LaunchedEffect(draw) { draw.animateTo(1f, tween(950, easing = FastOutSlowInEasing)) }
    val pulse = if (moving && c.now) rememberInfiniteTransition(label = "now").animateFloat(0f, 1f, infiniteRepeatable(tween(1600), RepeatMode.Restart), label = "p") else remember { mutableFloatStateOf(1f) }

    val vals = remember(c) {
        val v = (c.dots.map { it.second } + c.line.map { it.second } + c.bars.map { it.second }).toMutableList()
        c.band?.let { v += it.first; v += it.second }; c.goal?.let { v += it }; c.ci.forEach { v += it.first; v += it.second }; v
    }
    var y0 = vals.minOrNull() ?: 0f; var y1 = vals.maxOrNull() ?: 1f
    val pad = ((y1 - y0) * 0.12f).takeIf { it > 0f } ?: (abs(y1) * 0.05f).takeIf { it > 0f } ?: 1f
    y0 = if (c.zero) 0f else y0 - pad; y1 += pad
    val ticks = remember(y0, y1) { niceTicks(y0, y1) }
    val lab = TextStyle(color = P.faint, fontSize = 10.sp, fontFeatureSettings = "tnum")
    val L = with(androidx.compose.ui.platform.LocalDensity.current) { 32.dp.toPx() }
    val R = with(androidx.compose.ui.platform.LocalDensity.current) { 6.dp.toPx() }
    var wpx by remember { mutableFloatStateOf(1f) }

    Column {
        Txt(c.read.getOrNull(cur) ?: "", 12.5.sp, if (cur >= 0) P.ink2 else P.faint, FontWeight.SemiBold, tnum = true, lines = 1, modifier = Modifier.align(Alignment.End))
        Canvas(
            Modifier.fillMaxWidth().height(h).onGloballyPositioned { wpx = it.size.width.toFloat() }
                .semantics { contentDescription = c.read.getOrNull(cur) ?: "Chart" }
                .scrub(c.n, { L }, { wpx - R }) { i -> if (i != cur) { cur = i; feel("detent") } }
        ) {
            val T = 6.dp.toPx(); val B = 18.dp.toPx(); val W = size.width; val H = size.height
            val n = c.n
            fun X(i: Float) = L + (if (n > 1) i / (n - 1) else 0.5f) * (W - L - R)
            fun Y(v: Float) = T + (1f - (v - y0) / (y1 - y0)) * (H - T - B)
            ticks.forEach { v ->
                val y = Y(v)
                drawLine(P.line, Offset(L, y), Offset(W - R, y), 1f)
                val t = tm.measure(fmtV(v, c.dp), lab); drawText(t, topLeft = Offset(0f, y - t.size.height / 2f))
            }
            c.band?.let { (lo, hi) -> drawRect(P.good.copy(alpha = 0.13f * draw.value.coerceIn(0f, 1f)), Offset(L, Y(hi)), Size(W - L - R, max(1f, Y(lo) - Y(hi)))) }
            c.goal?.let { g -> drawLine(P.soft.copy(alpha = 0.8f), Offset(L, Y(g)), Offset(W - R, Y(g)), 1.2.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(3.dp.toPx(), 4.dp.toPx()))) }
            // How sure the line is on each day: its 95% interval as a band around it.
            if (c.ci.size == n && n > 1) drawPath(Path().apply { c.ci.forEachIndexed { i, (_, hi) -> if (i == 0) moveTo(X(0f), Y(hi)) else lineTo(X(i.toFloat()), Y(hi)) }
                for (i in n - 1 downTo 0) lineTo(X(i.toFloat()), Y(c.ci[i].first)); close() }, col.copy(alpha = 0.22f * draw.value))
            // The finger's day.
            if (cur >= 0) drawLine(P.ink.copy(alpha = 0.22f), Offset(X(cx.value), T - 2f), Offset(X(cx.value), H - B), 1.5.dp.toPx())
            val bw = max(2.dp.toPx(), (W - L - R) / n * 0.62f)
            c.bars.forEach { (i, v, cls) ->
                val g = ((draw.value * 1.5f) - i.toFloat() / n * 0.5f).coerceIn(0f, 1f)
                val bc = when (cls) { "ok" -> P.good; "low" -> P.bad; else -> col }.copy(alpha = if (cls == "dim") (if (i == cur) 0.6f else 0.3f) else if (cur < 0 || i == cur) 1f else 0.78f)
                val top = Y(v); val bot = Y(y0); val hh = max(0.5f, bot - top) * g
                drawRoundRect(bc, Offset(X(i.toFloat()) - bw / 2, bot - hh), Size(bw, hh), CornerRadius(min(bw / 2, 3.dp.toPx())))
            }
            if (c.line.size > 1) {
                val p = Path(); c.line.forEachIndexed { j, (i, v) -> if (j == 0) p.moveTo(X(i.toFloat()), Y(v)) else p.lineTo(X(i.toFloat()), Y(v)) }
                val shown = if (draw.value >= 1f) p else Path().also { out -> val m = PathMeasure(); m.setPath(p, false); m.getSegment(0f, m.length * draw.value, out, true) }
                drawPath(shown, col, style = Stroke(2.4.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
            }
            val r = (if (n > 60) 2f else 2.8f).dp.toPx()
            c.dots.forEach { (i, v, hollow) ->
                val g = ((draw.value * 1.6f) - i.toFloat() / n * 0.6f).coerceIn(0f, 1f); if (g <= 0f) return@forEach
                val o = Offset(X(i.toFloat()), Y(v)); val rr = r * g * (if (i == cur) 1.5f else 1f)
                if (hollow) { drawCircle(P.bg2, rr, o); drawCircle(P.ink.copy(alpha = 0.7f), rr, o, style = Stroke(1.3.dp.toPx())) }
                else drawCircle(if (i == cur) col else P.ink.copy(alpha = 0.55f), rr, o)
            }
            if (c.now && c.line.isNotEmpty() && draw.value >= 0.98f) {
                val (i, v) = c.line.last(); val o = Offset(X(i.toFloat()), Y(v))
                drawCircle(col.copy(alpha = 0.35f * (1f - pulse.value)), 4.5.dp.toPx() + 9.dp.toPx() * pulse.value, o)
                drawCircle(P.bg2, 6.5.dp.toPx(), o); drawCircle(col, 4.5.dp.toPx(), o)
            }
            val xi = listOf(0, (n - 1) / 2, n - 1)
            xi.forEachIndexed { j, i ->
                val t = tm.measure(c.x.getOrNull(j) ?: "", lab); val x = X(i.toFloat())
                drawText(t, topLeft = Offset(when (j) { 0 -> x; 1 -> x - t.size.width / 2f; else -> x - t.size.width }.coerceIn(0f, W - t.size.width), H - t.size.height))
            }
        }
    }
}

/** Each night as a bar from falling asleep to waking, against your usual times; touch or drag to read a night. */
@Composable
private fun TimingChart(t: TimingV, h: Dp) {
    val P = LocalPalette.current; val feel = LocalFeel.current; val moving = LocalMotion.current
    val tm = rememberTextMeasurer()
    var cur by remember(t) { mutableIntStateOf(t.last.coerceIn(-1, t.n - 1)) }
    val cx = remember { Animatable(cur.coerceAtLeast(0).toFloat()) }
    LaunchedEffect(cur) { if (cur >= 0) { if (moving) cx.animateTo(cur.toFloat(), spring(dampingRatio = 0.8f, stiffness = 900f)) else cx.snapTo(cur.toFloat()) } }
    val draw = remember { Animatable(if (moving) 0f else 1f) }
    LaunchedEffect(Unit) { draw.animateTo(1f, tween(900, easing = FastOutSlowInEasing)) }
    val lab = TextStyle(color = P.faint, fontSize = 10.sp, fontFeatureSettings = "tnum")
    val L = with(androidx.compose.ui.platform.LocalDensity.current) { 38.dp.toPx() }
    val R = with(androidx.compose.ui.platform.LocalDensity.current) { 6.dp.toPx() }
    var wpx by remember { mutableFloatStateOf(1f) }
    Column {
        Txt(t.read.getOrNull(cur) ?: "", 12.5.sp, P.ink2, FontWeight.SemiBold, tnum = true, lines = 1, modifier = Modifier.align(Alignment.End))
        Canvas(
            Modifier.fillMaxWidth().height(h).onGloballyPositioned { wpx = it.size.width.toFloat() }.semantics { contentDescription = t.read.getOrNull(cur) ?: "Sleep timing" }
                .scrub(t.n, { L }, { wpx - R }) { i -> if (i != cur) { cur = i; feel("detent") } }
        ) {
            val T = 6.dp.toPx(); val B = 18.dp.toPx(); val W = size.width; val H = size.height; val n = t.n
            fun X(i: Float) = L + i / (n - 1) * (W - L - R)
            fun Y(v: Float) = T + (v - t.y0) / (t.y1 - t.y0) * (H - T - B)
            var v = ceil(t.y0 / t.step) * t.step
            while (v <= t.y1) { val y = Y(v); drawLine(P.line, Offset(L, y), Offset(W - R, y), 1f); val tx = tm.measure(hmOf(v), lab); drawText(tx, topLeft = Offset(0f, y - tx.size.height / 2f)); v += t.step }
            if (cur >= 0) drawLine(P.ink.copy(alpha = 0.22f), Offset(X(cx.value), T - 2f), Offset(X(cx.value), H - B), 1.5.dp.toPx())
            val bw = max(3.dp.toPx(), (W - L - R) / n * 0.6f)
            t.bars.forEach { b ->
                val g = ((draw.value * 1.5f) - b.i.toFloat() / n * 0.5f).coerceIn(0f, 1f); if (g <= 0f) return@forEach
                val a = Y(b.a); val z = Y(b.b); val mid = (a + z) / 2; val hh = (z - a) * g
                drawRoundRect((if (b.off) P.mid else P.sleep).copy(alpha = if (cur < 0 || b.i == cur) 1f else 0.8f), Offset(X(b.i.toFloat()) - bw / 2, mid - hh / 2), Size(bw, hh), CornerRadius(bw / 2))
            }
            listOf(t.on, t.off).forEach { u -> drawLine(P.soft.copy(alpha = 0.8f), Offset(L, Y(u)), Offset(W - R, Y(u)), 1.2.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(3.dp.toPx(), 4.dp.toPx()))) }
            listOf(0, (n - 1) / 2, n - 1).forEachIndexed { j, i ->
                val tx = tm.measure(t.x.getOrNull(j) ?: "", lab); val x = X(i.toFloat())
                drawText(tx, topLeft = Offset(when (j) { 0 -> x; 1 -> x - tx.size.width / 2f; else -> x - tx.size.width }.coerceIn(0f, W - tx.size.width), H - tx.size.height))
            }
        }
    }
}
