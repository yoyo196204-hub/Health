package app.health

import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalViewConfiguration
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.roundToInt
import kotlin.math.sign

// ---------- the figures, as the page hands them over (native.js shellFood) ----------

data class WeekDayV(val k: String, val w: String, val n: Int, val f: Float, val c: String, val on: Boolean, val today: Boolean, val fut: Boolean, val full: Boolean)
data class MacV(val l: String, val c: String, val v: Int, val of: Int?, val f: Float)
data class SumV(
    val left: Int, val over: Boolean, val eaten: Int, val target: Int, val f: Float, val targetTxt: String, val targetSure: String,
    val burn: String, val burnSure: String, val macs: List<MacV>, val known: String, val coach: String, val open: Boolean,
)
data class BlocksV(val slots: Int, val full: Int, val part: Float, val at: Float, val crossed: Boolean, val p: Int, val target: Int)
data class PickV(val t: String, val s: String, val icon: String, val on: Boolean, val go: Go?)
data class DueV(val done: Boolean, val id: String, val c: String, val icon: String, val t: String, val s: String, val b: String, val go: Go?, val picks: List<PickV>, val undo: Boolean)
data class RowV(val i: Int, val id: String, val n: String, val s: String, val kc: Int, val k1: Double, val p1: Double, val q: Double)
data class FMealV(val m: String, val l: String, val icon: String, val k: Int, val p: Int, val per: Int, val pOk: Boolean, val n: Int, val rows: List<RowV>, val chips: List<PickV>, val plate: Boolean)
data class BarV(val l: String, val v: Int, val f: Float)
data class LineV(val t: String, val s: String, val href: String, val icon: String, val c: String)

class FoodData(
    val k: String, val isToday: Boolean, val title: String, val sub: String, val tl: String, val prev: String, val next: String?,
    val week: List<WeekDayV>, val sum: SumV, val blocks: BlocksV, val due: DueV?, val findM: String?, val findL: String, val copy: Int?,
    val meals: List<FMealV>, val again: String, val fullDone: Boolean?, val fullT: String, val per: Int, val pbars: List<BarV>,
    val kcalSplit: List<BarV>, val lines: List<LineV>,
) {
    companion object {
        private fun <T> JSONArray?.list(f: (JSONObject) -> T): List<T> = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it)?.let(f) }
        private fun JSONObject.f(k: String) = optDouble(k, 0.0).toFloat().takeIf { it.isFinite() } ?: 0f
        private fun pick(o: JSONObject) = PickV(o.optString("t"), o.optString("s"), o.optString("icon"), o.optBoolean("on"), Go.of(o.optJSONObject("go")))

        fun of(o: JSONObject): FoodData {
            val s = o.getJSONObject("sum"); val b = o.optJSONObject("blocks") ?: JSONObject(); val du = o.optJSONObject("due")
            val find = o.optJSONObject("find"); val full = o.optJSONObject("full"); val sp = o.optJSONObject("split")
            return FoodData(
                k = o.optString("k"), isToday = o.optBoolean("isToday"), title = o.optString("title"), sub = o.optString("sub"),
                tl = o.optString("tl"), prev = o.optString("prev"), next = o.optString("next").takeIf { !o.isNull("next") && it.isNotEmpty() },
                week = o.optJSONArray("week").list { WeekDayV(it.optString("k"), it.optString("w"), it.optInt("n"), it.f("f"), it.optString("c"), it.optBoolean("on"), it.optBoolean("today"), it.optBoolean("fut"), it.optBoolean("full")) },
                sum = SumV(
                    s.optInt("left"), s.optBoolean("over"), s.optInt("eaten"), s.optInt("target"), s.f("f"), s.optString("targetTxt"), s.optString("targetSure"),
                    s.optString("burn"), s.optString("burnSure"),
                    s.optJSONArray("macs").list { MacV(it.optString("l"), it.optString("c"), it.optInt("v"), if (it.isNull("of")) null else it.optInt("of"), it.f("f")) },
                    s.optString("known"), s.optString("coach"), s.optBoolean("open", true),
                ),
                blocks = BlocksV(b.optInt("slots", 1).coerceIn(1, 60), b.optInt("full"), b.f("part"), b.f("at"), b.optBoolean("crossed"), b.optInt("p"), b.optInt("target")),
                due = du?.let { DueV(it.optBoolean("done"), it.optString("id"), it.optString("c"), it.optString("icon"), it.optString("t"), it.optString("s"), it.optString("b"), Go.of(it.optJSONObject("go")), it.optJSONArray("picks").list(::pick), it.optBoolean("undo")) },
                findM = find?.optString("m"), findL = find?.optString("l") ?: "", copy = if (o.isNull("copy") || !o.has("copy")) null else o.optInt("copy"),
                meals = o.optJSONArray("meals").list { m ->
                    FMealV(m.optString("m"), m.optString("l"), m.optString("icon"), m.optInt("k"), m.optInt("p"), m.optInt("per"), m.optBoolean("pOk"), m.optInt("n"),
                        m.optJSONArray("rows").list { RowV(it.optInt("i"), it.optString("id"), it.optString("n"), it.optString("s"), it.optInt("kc"), it.optDouble("k1", 0.0), it.optDouble("p1", 0.0), it.optDouble("q", 1.0)) },
                        m.optJSONArray("chips").list(::pick), m.optBoolean("plate"))
                },
                again = o.optString("again", "Again"), fullDone = full?.optBoolean("done"), fullT = full?.optString("t") ?: "",
                per = sp?.optInt("per") ?: 0,
                pbars = sp?.optJSONArray("pbars").list { BarV(it.optString("l"), it.optInt("p"), it.f("f")) },
                kcalSplit = sp?.optJSONArray("kcal").list { BarV(it.optString("l"), it.optInt("k"), it.optInt("pct") / 100f) },
                lines = o.optJSONArray("lines").list { LineV(it.optString("t"), it.optString("s"), it.optString("href"), it.optString("icon"), it.optString("c")) },
            )
        }
    }
}

/** What the native Food asks the page to do: its own acts and links, a row's swipe, and a row's pinched portion. */
class FoodActs(val go: (Go) -> Unit, val swipe: (kind: String, i: Int, id: String) -> Unit, val portion: (i: Int, id: String, q: Double) -> Unit)

/**
 * What the screen remembers between drawings, for as long as the app runs: the figures it last showed (so a number
 * rolls from where it was, not from nothing, when you come back to the tab), the protein blocks already laid, the rows
 * already seen (a new one arrives with a flash), and whether the protein line has glowed today.
 */
private object FoodMemory {
    val nums = HashMap<String, Float>()
    val blocks = HashMap<String, Int>()
    val seen = HashSet<String>()
    val seenDays = HashSet<String>()
    val glowed = HashSet<String>()
}

private val PORTIONS = doubleArrayOf(0.5, 1.0, 1.5, 2.0)
private fun snapPortion(raw: Double): Double = PORTIONS.minByOrNull { abs(it - raw) } ?: 1.0
private fun qText(q: Double) = when (q) { 0.5 -> "½"; 1.5 -> "1½"; else -> if (q % 1.0 == 0.0) q.toInt().toString() else q.toString() }

// ---------- the screen ----------

/**
 * Food, drawn natively. Every figure on it comes from the page, as plain values; what this adds is the feel. The day
 * band (the title and the week) carries the day: drag it sideways and the diary goes with your finger, to the day
 * before or after. Sideways on the diary belongs to its rows: drag a food right to log it again, left to remove it
 * (each with Undo), and pinch one to change its portion. Numbers roll to their new value, the kcal ring holds water,
 * and protein is laid as blocks that drop in.
 */
@Composable
fun FoodScreen(d: FoodData, again: Int, acts: FoodActs) {
    val scroll = rememberScrollState()
    val scope = rememberCoroutineScope()
    val moving = LocalMotion.current
    LaunchedEffect(again) { if (again > 0) scroll.animateScrollTo(0, Springs.heavy()) }

    // The day pager: the diary slides with the finger on the band; a new day comes in from the side it was asked for.
    val shift = remember { Animatable(0f) }
    var asked by remember { mutableIntStateOf(0) }
    val dayNow by rememberUpdatedState(d)
    LaunchedEffect(d.k) {
        if (asked != 0 && moving) { shift.snapTo(asked * 0.4f); shift.animateTo(0f, Springs.medium()) } else shift.snapTo(0f)
        asked = 0
    }
    fun goToday() {
        asked = 1
        scope.launch { if (moving) shift.animateTo(-0.4f, spring(dampingRatio = 1f, stiffness = 900f)) }
        acts.go(Go.act("today"))
    }
    fun goDay(k: String, dir: Int) {
        if (k.isEmpty() || k == dayNow.k) { scope.launch { shift.animateTo(0f, Springs.bouncy()) }; return }
        asked = dir
        scope.launch { if (moving) shift.animateTo(-dir * 0.4f, spring(dampingRatio = 1f, stiffness = 900f)) }
        acts.go(Go.act("gday", "k" to k))
    }

    BoxWithConstraints(Modifier.fillMaxSize()) {
        val w = constraints.maxWidth.toFloat().coerceAtLeast(1f)
        Column(
            Modifier.fillMaxSize().verticalScroll(scroll).padding(horizontal = 16.dp).padding(top = 14.dp, bottom = 64.dp + 100.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            DayBand(d, shift, w, onDay = ::goDay, toToday = ::goToday, acts = acts, modifier = Modifier.arrive(0))
            Column(
                Modifier.graphicsLayer {
                    translationX = shift.value * w
                    alpha = 1f - (abs(shift.value) * 1.6f).coerceAtMost(0.85f)
                },
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                d.due?.let { DueCardF(it, acts, Modifier.arrive(1)) }
                FindBar(d, acts, Modifier.arrive(2))
                SummaryCard(d, acts, Modifier.arrive(3))
                d.meals.forEachIndexed { j, m -> key(m.m) { MealCardF(d, m, acts, Modifier.arrive(4 + j)) } }
                if (d.fullDone != null) FullLine(d.fullDone, d.fullT, acts)
                if (d.pbars.isNotEmpty()) SplitCard(d)
                if (d.lines.isNotEmpty()) LinesCard(d.lines, acts)
            }
        }
    }
}

// ---------- the day band: the title and the week ----------

@Composable
private fun DayBand(d: FoodData, shift: Animatable<Float, *>, w: Float, onDay: (String, Int) -> Unit, toToday: () -> Unit, acts: FoodActs, modifier: Modifier) {
    val P = LocalPalette.current; val feel = LocalFeel.current; val scope = rememberCoroutineScope()
    val cur by rememberUpdatedState(d)
    val slop = LocalViewConfiguration.current.touchSlop
    Column(
        modifier.fillMaxWidth().pointerInput(Unit) {
            // Sideways on the band turns the day. Up and down is left to the page's scroll.
            awaitEachGesture {
                val down = awaitFirstDown(requireUnconsumed = false)
                val vt = VelocityTracker(); vt.addPosition(down.uptimeMillis, down.position)
                var dx = 0f; var dy = 0f; var dragging = false; var crossed = false
                while (true) {
                    val ev = awaitPointerEvent(PointerEventPass.Initial)
                    val c = ev.changes.firstOrNull { it.id == down.id } ?: break
                    if (!c.pressed) break
                    val dd = c.positionChange(); dx += dd.x; dy += dd.y
                    vt.addPosition(c.uptimeMillis, c.position)
                    if (!dragging) {
                        if (abs(dy) > slop && abs(dy) > abs(dx)) return@awaitEachGesture
                        if (abs(dx) > slop && abs(dx) > abs(dy) * 1.2f) dragging = true else continue
                    }
                    c.consume()
                    // No day after today: the band gives a little and comes back.
                    val raw = dx / w
                    val v = if (raw < 0 && cur.next == null) raw * 0.25f else raw
                    val past = abs(v) > 0.22f
                    if (past != crossed) { crossed = past; if (past) feel("detent") }
                    scope.launch { shift.snapTo(v.coerceIn(-0.9f, 0.9f)) }
                }
                if (!dragging) return@awaitEachGesture
                val vx = vt.calculateVelocity().x / w
                val v = shift.value
                val dir = when { v > 0.22f || vx > 1.6f -> -1; v < -0.22f || vx < -1.6f -> 1; else -> 0 }
                val to = if (dir < 0) cur.prev else if (dir > 0) cur.next else null
                if (to != null) { feel("swipe"); onDay(to, dir) } else scope.launch { shift.animateTo(0f, Springs.bouncy(), initialVelocity = vx) }
            }
        },
    ) {
        Row(Modifier.fillMaxWidth().padding(start = 4.dp, top = 6.dp, bottom = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Txt(d.title, 29.sp, P.ink, FontWeight.Bold, spacing = (-0.4).sp, lines = 1)
                Txt(d.sub, 14.sp, P.soft, FontWeight.Medium, lines = 1)
            }
            if (!d.isToday) {
                Box(
                    Modifier.squish("Back to today", sink = 0.9f) { toToday() }
                        .background(P.accent.copy(alpha = 0.14f), RoundedCornerShape(50)).padding(horizontal = 13.dp, vertical = 8.dp),
                ) { Txt("Today ›", 13.5.sp, P.accent, FontWeight.Bold) }
                Spacer(Modifier.width(8.dp))
            }
            Box(
                Modifier.size(40.dp).squish("The day as a timeline", sink = 0.88f) { acts.go(Go.href(d.tl)) }.background(P.bg3, RoundedCornerShape(14.dp)),
                contentAlignment = Alignment.Center,
            ) { Icon("wave", P.ink2, 21.dp, 1.9f) }
            Spacer(Modifier.width(8.dp))
            YouButton(acts.go)
        }
        WeekStrip(d.week, onDay)
    }
}

/**
 * The week the day sits in, Monday first: each day a ring of its calories against the target, coloured as the page
 * colours it. The day shown sits on a pill that springs from day to day.
 */
@Composable
private fun WeekStrip(week: List<WeekDayV>, onDay: (String, Int) -> Unit) {
    val P = LocalPalette.current
    if (week.isEmpty()) return
    val i = week.indexOfFirst { it.on }.coerceAtLeast(0)
    val x = remember { Animatable(i.toFloat()) }
    LaunchedEffect(i) { x.animateTo(i.toFloat(), spring(dampingRatio = 0.62f, stiffness = 420f)) }
    BoxWithConstraints(Modifier.fillMaxWidth().card().padding(vertical = 8.dp, horizontal = 4.dp)) {
        val cw = maxWidth / week.size
        Box(
            Modifier.width(cw).height(74.dp).graphicsLayer {
                translationX = x.value * cw.toPx()
                val st = (abs(x.velocity) * 0.08f).coerceAtMost(0.4f); scaleX = 1f + st; scaleY = 1f - st * 0.25f
            }.padding(horizontal = 3.dp).background(P.accent.copy(alpha = if (P.dark) 0.16f else 0.12f), RoundedCornerShape(16.dp)),
        )
        Row(Modifier.fillMaxWidth()) {
            week.forEachIndexed { j, wd ->
                val ring = P.named(wd.c)
                Column(
                    Modifier.width(cw).height(74.dp).graphicsLayer { alpha = if (wd.fut) 0.35f else 1f }
                        .then(if (wd.fut) Modifier else Modifier.squish(wd.k, sink = 0.88f, tilt = 0f) { onDay(wd.k, (j - i).sign) }),
                    horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
                ) {
                    Txt(wd.w, 11.sp, if (wd.on) P.accent else P.soft, FontWeight.Bold, spacing = 0.4.sp)
                    Spacer(Modifier.height(4.dp))
                    Ring(wd.f, if (wd.c == "track") P.faint else ring, 36.dp, 3.5.dp, glow = false) {
                        Txt(wd.n.toString(), 13.sp, if (wd.on) P.ink else P.ink2, if (wd.on || wd.today) FontWeight.Bold else FontWeight.Medium, tnum = true)
                    }
                    Spacer(Modifier.height(3.dp))
                    Box(Modifier.size(5.dp).background(if (wd.full) P.good else if (wd.today) P.accent else Color.Transparent, CircleShape))
                }
            }
        }
    }
}

// ---------- what is due ----------

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun DueCardF(due: DueV, acts: FoodActs, modifier: Modifier) {
    val P = LocalPalette.current; val c = P.named(due.c); val moving = LocalMotion.current
    // Done: squashed once, as something soft is pressed, and settled.
    val sq = remember { Animatable(1f) }
    LaunchedEffect(due.done) { if (due.done && moving) { sq.snapTo(0.9f); sq.animateTo(1f, spring(dampingRatio = 0.32f, stiffness = 380f)) } }
    Column(modifier.fillMaxWidth().graphicsLayer { scaleX = 2f - sq.value; scaleY = sq.value }.card().animateContentSize(Springs.medium())) {
        Row(
            Modifier.fillMaxWidth().then(if (!due.done && due.go != null) Modifier.squish("${due.t}. ${due.b}", sink = 0.97f) { acts.go(due.go) } else Modifier).padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Chip(if (due.done) "check" else due.icon.ifEmpty { "spark" }, c, waiting = !due.done)
            Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                Eyebrow(if (due.done) "Done" else "Due")
                Txt(due.t, 16.sp, P.ink, FontWeight.SemiBold, lines = 2)
                if (due.s.isNotBlank()) Txt(due.s, 13.sp, P.soft, lines = 2)
            }
            if (due.done) {
                if (due.undo) Box(Modifier.squish("Undo", sink = 0.9f) { acts.go(Go.act("undolast")) }.background(P.bg3, RoundedCornerShape(50)).padding(horizontal = 14.dp, vertical = 9.dp)) {
                    Txt("Undo", 13.5.sp, P.ink, FontWeight.Bold)
                }
            } else if (due.b.isNotBlank()) {
                Box(Modifier.background(c, RoundedCornerShape(50)).padding(horizontal = 14.dp, vertical = 9.dp)) {
                    Txt(due.b, 13.5.sp, if (P.dark) P.bg else Color.White, FontWeight.Bold, lines = 1)
                }
            }
        }
        if (!due.done && due.picks.isNotEmpty()) {
            FlowRow(Modifier.padding(start = 14.dp, end = 14.dp, bottom = 14.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                due.picks.forEach { FoodChip(it, acts) }
            }
        }
    }
}

@Composable
private fun FoodChip(p: PickV, acts: FoodActs) {
    val P = LocalPalette.current
    Row(
        Modifier.squish(p.t, sink = 0.9f) { p.go?.let(acts.go) }
            .background(if (p.on) P.accent.copy(alpha = 0.16f) else P.bg3, RoundedCornerShape(50))
            .then(if (p.on) Modifier.border(1.dp, P.accent.copy(alpha = 0.5f), RoundedCornerShape(50)) else Modifier)
            .padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (p.icon.isNotEmpty()) { Icon(p.icon, P.ink2, 15.dp, 2f); Spacer(Modifier.width(6.dp)) }
        Txt(p.t, 13.5.sp, if (p.on) P.accent else P.ink, FontWeight.SemiBold, lines = 1)
        if (p.s.isNotEmpty()) { Spacer(Modifier.width(5.dp)); Txt(p.s, 13.sp, P.soft, tnum = true, lines = 1) }
    }
}

// ---------- finding a food ----------

@Composable
private fun FindBar(d: FoodData, acts: FoodActs, modifier: Modifier) {
    val P = LocalPalette.current
    if (d.findM == null && d.copy == null) return
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (d.findM != null) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
                Modifier.weight(1f).height(52.dp).squish(d.findL, sink = 0.97f) { acts.go(Go.act("addto", "m" to d.findM, "k" to d.k, "c" to "find")) }
                    .card().padding(horizontal = 16.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon("search", P.soft, 20.dp, 2f); Spacer(Modifier.width(10.dp))
                Txt(d.findL, 15.5.sp, P.soft, FontWeight.Medium, lines = 1)
            }
            Box(
                Modifier.size(52.dp).squish("Quick add: just the calories and protein", sink = 0.88f) { acts.go(Go.act("addto", "m" to d.findM, "k" to d.k, "c" to "quick")) }
                    .background(P.fuel.copy(alpha = 0.15f), RoundedCornerShape(18.dp)),
                contentAlignment = Alignment.Center,
            ) { Icon("plus", P.fuel, 24.dp, 2.4f) }
        }
        if (d.copy != null) Row { FoodChip(PickV("Same as yesterday", "· ${fmt(d.copy)} kcal", "copy", false, Go.act("copyday")), acts) }
    }
}

// ---------- the day at a glance ----------

/** A number that rolls to its new value on a spring, from the value it last showed under the same key. */
@Composable
private fun Roll(key: String, v: Int, size: androidx.compose.ui.unit.TextUnit, color: Color, weight: FontWeight = FontWeight.Bold) {
    val moving = LocalMotion.current
    val a = remember(key) { Animatable(FoodMemory.nums[key] ?: v.toFloat()) }
    LaunchedEffect(key, v, moving) { FoodMemory.nums[key] = v.toFloat(); if (moving) a.animateTo(v.toFloat(), Springs.heavy()) else a.snapTo(v.toFloat()) }
    Txt(fmt(a.value.roundToInt()), size, color, weight, tnum = true, lines = 1)
}

@Composable
private fun SummaryCard(d: FoodData, acts: FoodActs, modifier: Modifier) {
    val P = LocalPalette.current; val s = d.sum
    // Folding answers at once; the page is told, and keeps the choice.
    var open by remember(s.open) { mutableStateOf(s.open) }
    val toggle = { open = !open; acts.go(Go.act("fsumtog")) }
    val fc = if (s.over) P.mid else P.fuel
    val slosh = remember { Animatable(0f) }; val scope = rememberCoroutineScope()
    Column(modifier.fillMaxWidth().card().animateContentSize(Springs.medium()).padding(14.dp)) {
        if (!open) {
            Row(Modifier.fillMaxWidth().squish("${fmt(s.left)} kcal ${if (s.over) "over" else "left"}. Show the whole day", sink = 0.98f) { toggle() }, verticalAlignment = Alignment.CenterVertically) {
                Ring(s.f, fc, 46.dp, 6.dp, glow = false)
                Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                    Row(verticalAlignment = Alignment.Bottom) {
                        Roll("left${d.k}", s.left, 22.sp, P.ink)
                        Txt(" kcal ${if (s.over) "over" else "left"}", 13.sp, P.soft, FontWeight.Medium, Modifier.padding(bottom = 3.dp))
                    }
                    Txt("${fmt(s.eaten)} of ${s.targetTxt}", 12.5.sp, P.soft, lines = 1)
                }
                val pr = s.macs.firstOrNull()
                if (pr != null) Column(horizontalAlignment = Alignment.End) {
                    Txt("${pr.v} / ${pr.of ?: 0} g", 13.sp, P.ink, FontWeight.Bold, tnum = true)
                    Spacer(Modifier.height(4.dp)); Meter(pr.f, P.pro, Modifier.width(64.dp).height(5.dp))
                }
                Spacer(Modifier.width(8.dp)); Icon("fwd", P.faint, 16.dp)
            }
        } else {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Ring(s.f, fc, 118.dp, 9.dp, modifier = Modifier.squish("Slosh", sink = 0.94f) {
                    scope.launch { slosh.snapTo(7f); slosh.animateTo(0f, spring(dampingRatio = 0.18f, stiffness = 45f)) }
                }) {
                    Liquid(s.f.coerceIn(0f, 1f), fc, slosh, Modifier.fillMaxSize().padding(13.dp))
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Roll("left${d.k}", s.left, 25.sp, P.ink)
                        Txt("kcal ${if (s.over) "over" else "left"}", 11.sp, P.soft, FontWeight.Medium)
                    }
                }
                Spacer(Modifier.width(16.dp))
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Kv("Eaten", fmt(s.eaten), "")
                    Kv("Target", s.targetTxt, s.targetSure)
                    Kv("You burn", s.burn, s.burnSure)
                }
            }
            Spacer(Modifier.height(14.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                s.macs.forEach { m ->
                    Column(Modifier.weight(1f)) {
                        Txt(m.l, 11.5.sp, P.soft, FontWeight.SemiBold, lines = 1)
                        Row(verticalAlignment = Alignment.Bottom) {
                            Roll("mac${d.k}${m.l}", m.v, 16.sp, P.ink)
                            Txt(if (m.of != null) " / ${m.of} g" else " g", 11.sp, P.soft, lines = 1, modifier = Modifier.padding(bottom = 2.dp))
                        }
                        Spacer(Modifier.height(5.dp)); Meter(m.f, P.named(m.c), Modifier.fillMaxWidth().height(5.dp))
                    }
                }
            }
            Spacer(Modifier.height(14.dp))
            ProteinBlocks(d.k, d.blocks)
            if (s.known.isNotEmpty()) { Spacer(Modifier.height(6.dp)); Txt(s.known, 12.sp, P.soft) }
        }
        if (s.coach.isNotBlank()) {
            Spacer(Modifier.height(10.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Txt(s.coach, 13.5.sp, P.ink2, modifier = Modifier.weight(1f))
                if (open) Box(Modifier.size(34.dp).squish("Fold the day to one row", sink = 0.86f) { toggle() }.background(P.bg3, CircleShape), contentAlignment = Alignment.Center) {
                    Icon("fwd", P.soft, 15.dp, 2f, Modifier.graphicsLayer { rotationZ = -90f })
                }
            }
        }
    }
}

@Composable
private fun Kv(k: String, v: String, sure: String) {
    val P = LocalPalette.current
    Column {
        Txt(k, 11.5.sp, P.soft, FontWeight.SemiBold, lines = 1)
        Txt(v, 15.sp, P.ink, FontWeight.Bold, tnum = true, lines = 1)
        if (sure.isNotBlank()) Txt(sure, 11.sp, P.faint, lines = 1)
    }
}

/** A bar that fills on a spring; past full it stays full, a shade deeper. */
@Composable
private fun Meter(f: Float, c: Color, modifier: Modifier) {
    val P = LocalPalette.current; val moving = LocalMotion.current
    val t = if (f.isFinite()) f.coerceIn(0f, 1f) else 0f
    val a = remember { Animatable(if (moving) 0f else t) }
    LaunchedEffect(t, moving) { if (moving) a.animateTo(t, Springs.fill()) else a.snapTo(t) }
    Canvas(modifier.clip(RoundedCornerShape(50))) {
        drawRect(c.copy(alpha = if (P.dark) 0.16f else 0.13f))
        if (a.value > 0.003f) drawRoundRect(c, size = Size(size.width * a.value, size.height), cornerRadius = CornerRadius(size.height / 2))
    }
}

/**
 * The day's protein as blocks of ten grams, the target a line across them. Blocks new since the row was last drawn
 * drop in from above and land with a bounce, one after another; the line glows once, the first time it is crossed in
 * a day.
 */
@Composable
private fun ProteinBlocks(day: String, b: BlocksV) {
    val P = LocalPalette.current; val moving = LocalMotion.current
    val now = b.full + if (b.part > 0f) 1 else 0
    val was = remember(day) { FoodMemory.blocks[day] }
    val fresh = if (was == null || !moving) 0 else (now - was).coerceAtLeast(0)
    LaunchedEffect(day, now) { FoodMemory.blocks[day] = now }
    val glow = remember { Animatable(0f) }
    LaunchedEffect(day, b.crossed) {
        if (b.crossed && moving && day !in FoodMemory.glowed && was != null) {
            FoodMemory.glowed += day; delay(120L + 60L * fresh); glow.snapTo(1f); glow.animateTo(0f, tween(2000))
        } else if (b.crossed) FoodMemory.glowed += day
    }
    Column(Modifier.semantics { contentDescription = "Protein ${b.p} of ${b.target} g" }) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Txt("Protein in tens of grams", 11.5.sp, P.soft, FontWeight.SemiBold, modifier = Modifier.weight(1f))
            Txt("${b.p} / ${b.target} g", 12.sp, if (b.crossed) P.good else P.ink2, FontWeight.Bold, tnum = true)
        }
        Spacer(Modifier.height(6.dp))
        BoxWithConstraints(Modifier.fillMaxWidth().height(22.dp)) {
            val gap = 3.dp
            val bw = (maxWidth - gap * (b.slots - 1)) / b.slots
            Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(gap)) {
                for (n in 0 until b.slots) {
                    val on = n < b.full; val part = n == b.full && b.part > 0f
                    val isNew = (on || part) && n >= now - fresh
                    val drop = remember(day, n, isNew) { Animatable(if (isNew) 0f else 1f) }
                    LaunchedEffect(day, n, isNew) { if (isNew) { delay(45L * (n - (now - fresh)).coerceAtLeast(0)); drop.animateTo(1f, spring(dampingRatio = 0.42f, stiffness = 520f)) } }
                    val past = n >= kotlin.math.ceil(b.at.toDouble()).toInt()
                    val col = if (past) P.pro.copy(alpha = 0.6f) else P.pro
                    Box(
                        Modifier.width(bw).fillMaxSize().graphicsLayer {
                            translationY = (1f - drop.value) * -26f * density
                            alpha = (0.2f + drop.value).coerceAtMost(1f)
                            // It lands soft: squashed for a moment as it overshoots, then round again.
                            val over = (drop.value - 1f).coerceAtLeast(0f); scaleY = 1f - over * 1.4f; scaleX = 1f + over * 0.9f
                            transformOrigin = androidx.compose.ui.graphics.TransformOrigin(0.5f, 1f)
                        }.drawBehind {
                            val r = CornerRadius(5.dp.toPx())
                            drawRoundRect(P.pro.copy(alpha = if (P.dark) 0.14f else 0.11f), cornerRadius = r)
                            if (on) drawRoundRect(col, cornerRadius = r)
                            else if (part) drawRoundRect(col, size = Size(size.width * b.part, size.height), cornerRadius = r)
                        },
                    )
                }
            }
            // The target line.
            val at = (b.at / b.slots).coerceIn(0f, 1f)
            Box(
                Modifier.offset(x = maxWidth * at - 1.5.dp, y = (-4).dp).width(3.dp).height(30.dp).graphicsLayer {
                    scaleX = 1f + glow.value * 1.6f; shadowElevation = glow.value * 14f * density
                }.background(if (b.crossed) P.good else P.ink2, RoundedCornerShape(2.dp)),
            )
        }
    }
}

// ---------- a meal ----------

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun MealCardF(d: FoodData, m: FMealV, acts: FoodActs, modifier: Modifier) {
    val P = LocalPalette.current
    val empty = m.n == 0
    Column(modifier.fillMaxWidth().card().animateContentSize(Springs.medium())) {
        Row(Modifier.fillMaxWidth().padding(start = 14.dp, end = 10.dp, top = 12.dp, bottom = if (m.rows.isEmpty() && m.chips.isEmpty()) 12.dp else 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Chip(m.icon, if (empty) P.soft else P.fuel, size = 36.dp)
            Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                Txt(m.l, 16.sp, P.ink, FontWeight.SemiBold, lines = 1)
                if (!empty) Row(verticalAlignment = Alignment.Bottom) { Roll("meal${d.k}${m.m}", m.k, 13.sp, P.soft, FontWeight.Medium); Txt(" kcal", 13.sp, P.soft, FontWeight.Medium) }
                else if (m.chips.size <= 1) Txt("Nothing yet", 13.sp, P.soft, lines = 1)
            }
            if (m.per > 0 && !empty) {
                Column(horizontalAlignment = Alignment.End, modifier = Modifier.padding(end = 8.dp)) {
                    Txt("${m.p} / ${m.per} g", 12.sp, if (m.pOk) P.good else P.ink2, FontWeight.Bold, tnum = true)
                    Spacer(Modifier.height(3.dp)); Meter(m.p.toFloat() / m.per, if (m.pOk) P.good else P.pro, Modifier.width(56.dp).height(4.dp))
                }
            }
            Box(
                Modifier.size(42.dp).squish("Add to ${m.l}", sink = 0.85f) { acts.go(Go.act("addto", "m" to m.m, "k" to d.k)) }
                    .background(P.fuel.copy(alpha = 0.14f), CircleShape),
                contentAlignment = Alignment.Center,
            ) { Icon("plus", P.fuel, 21.dp, 2.4f) }
        }
        if (m.rows.isNotEmpty()) Column(Modifier.padding(bottom = if (m.chips.isEmpty() && !m.plate) 6.dp else 0.dp)) {
            m.rows.forEach { r -> key("${r.id}@${r.i}") { FoodRow(d, m, r, acts) } }
        }
        if (m.chips.isNotEmpty()) FlowRow(Modifier.padding(start = 14.dp, end = 14.dp, top = 4.dp, bottom = 14.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            m.chips.forEach { FoodChip(it, acts) }
        }
        if (m.plate) Box(Modifier.padding(start = 6.dp, bottom = 6.dp).squish("Save as a plate", sink = 0.94f) { acts.go(Go.act("psaveopen", "m" to m.m)) }.padding(horizontal = 10.dp, vertical = 10.dp)) {
            Txt("Save as a plate", 13.5.sp, P.accent, FontWeight.SemiBold)
        }
    }
}

/**
 * One logged food. Drag it right to log it again (on a past day, for today), left to remove it: the row follows the
 * finger and shows what letting go will do; past the line, or flung, it goes, and short of it springs back. Pinch it
 * with two fingers and its portion follows them, snapping to ½, 1, 1½ and 2 with the kcal and protein changing as
 * you go; letting go keeps it, with Undo. A tap opens everything about it.
 */
@Composable
private fun FoodRow(d: FoodData, m: FMealV, r: RowV, acts: FoodActs) {
    val P = LocalPalette.current; val feel = LocalFeel.current; val moving = LocalMotion.current
    val scope = rememberCoroutineScope()
    val slop = LocalViewConfiguration.current.touchSlop
    val dx = remember { Animatable(0f) }
    val press = remember { Animatable(1f) }
    val gone = remember { Animatable(1f) }   // 1: here; 0: collapsed away
    var pinchQ by remember(r.q) { mutableStateOf<Double?>(null) }
    val pinchScale = remember { mutableFloatStateOf(1f) }
    val row by rememberUpdatedState(r)

    // A row not seen before on a day already shown: it arrives with a flash of the meal's colour.
    val seenKey = "${d.k}|${m.m}|${r.id}"
    val flash = remember { Animatable(0f) }
    LaunchedEffect(seenKey) {
        val fresh = seenKey !in FoodMemory.seen && d.k in FoodMemory.seenDays
        FoodMemory.seen += seenKey; FoodMemory.seenDays += d.k
        if (fresh && moving) { flash.snapTo(1f); flash.animateTo(0f, tween(1100)) }
    }

    BoxWithConstraints(
        Modifier.fillMaxWidth().layout { mm, c ->
            val p = mm.measure(c)
            val h = (p.height * gone.value.coerceIn(0f, 1f)).roundToInt()
            layout(p.width, h) { p.place(0, 0) }
        }.clip(RoundedCornerShape(0.dp)),
    ) {
        val w = constraints.maxWidth.toFloat().coerceAtLeast(1f)
        val line = w * 0.36f
        // What letting go will do, under the row.
        val v = dx.value
        if (abs(v) > 1f) {
            val right = v > 0; val c = if (right) P.fuel else P.bad
            val p = (abs(v) / line).coerceIn(0f, 1.4f)
            Row(
                Modifier.matchParentSize().background(c.copy(alpha = (0.18f + 0.6f * p.coerceAtMost(1f)))).padding(horizontal = 22.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = if (right) Arrangement.Start else Arrangement.End,
            ) {
                val ink = if (p >= 1f) Color.White else c
                if (right) {
                    Icon("again", ink, 22.dp, 2.2f, Modifier.graphicsLayer { val s = 0.6f + 0.4f * p.coerceAtMost(1f) + if (p >= 1f) 0.15f else 0f; scaleX = s; scaleY = s; rotationZ = -p * 120f })
                    Spacer(Modifier.width(8.dp)); Txt(d.again, 14.sp, ink, FontWeight.Bold)
                } else {
                    Txt("Remove", 14.sp, ink, FontWeight.Bold); Spacer(Modifier.width(8.dp))
                    Icon("trash", ink, 22.dp, 2.2f, Modifier.graphicsLayer { val s = 0.6f + 0.4f * p.coerceAtMost(1f) + if (p >= 1f) 0.15f else 0f; scaleX = s; scaleY = s; rotationZ = if (p >= 1f) -12f else 0f })
                }
            }
        }
        val q = pinchQ ?: r.q
        val kc = if (pinchQ != null) (r.k1 * q).roundToInt() else r.kc
        val sub = if (pinchQ != null) "×${qText(q)} · ${"%.1f".format(r.p1 * q).removeSuffix(".0")} g protein" else r.s
        Row(
            Modifier.fillMaxWidth().graphicsLayer {
                translationX = dx.value
                val ps = pinchScale.floatValue
                scaleX = press.value * ps; scaleY = press.value * ps
                rotationZ = dx.value / w * 2.5f
            }.background(lerpC(P.bg2, P.fuel.copy(alpha = 1f), flash.value * 0.16f + if (pinchQ != null) 0.08f else 0f))
                .pointerInput(Unit) {
                    awaitEachGesture {
                        val down = awaitFirstDown(requireUnconsumed = false)
                        val vt = VelocityTracker(); vt.addPosition(down.uptimeMillis, down.position)
                        var tx = 0f; var ty = 0f; var mode = 0 // 0 undecided, 1 sideways, 2 pinch, -1 scroll
                        var d0 = 0f; var q0 = row.q; var qNow = row.q; var crossed = false
                        scope.launch { press.animateTo(0.985f, Springs.light()) }
                        try {
                            while (true) {
                                val ev = awaitPointerEvent(PointerEventPass.Initial)
                                val downs = ev.changes.filter { it.pressed }
                                if (downs.isEmpty()) break
                                if (downs.size >= 2 && mode != 1) {
                                    // Two fingers: the portion.
                                    val a = downs[0].position; val b = downs[1].position
                                    val dist = hypot(a.x - b.x, a.y - b.y).coerceAtLeast(24f)
                                    if (mode != 2) { mode = 2; d0 = dist; q0 = row.q; qNow = q0; pinchQ = q0 }
                                    ev.changes.forEach { it.consume() }
                                    val ratio = dist / d0
                                    pinchScale.floatValue = (1f + (ratio - 1f) * 0.08f).coerceIn(0.95f, 1.06f)
                                    val nq = snapPortion(q0 * ratio)
                                    if (nq != qNow && row.k1 * nq <= 5000.0) { qNow = nq; pinchQ = nq; feel("notch") }
                                    continue
                                }
                                if (mode == 2) continue
                                val c = ev.changes.firstOrNull { it.id == down.id } ?: break
                                val dd = c.positionChange(); tx += dd.x; ty += dd.y
                                vt.addPosition(c.uptimeMillis, c.position)
                                if (mode == 0) {
                                    if (abs(ty) > slop && abs(ty) > abs(tx)) { mode = -1; scope.launch { press.animateTo(1f, Springs.bouncy()) }; return@awaitEachGesture }
                                    if (abs(tx) > slop && abs(tx) > abs(ty) * 1.2f) mode = 1 else continue
                                }
                                c.consume()
                                val past = abs(tx) > line
                                if (past != crossed) { crossed = past; if (past) feel("detent") }
                                // Past the line it still follows, but more slowly: it is going anyway.
                                val shown = if (abs(tx) > line) sign(tx) * (line + (abs(tx) - line) * 0.55f) else tx
                                scope.launch { dx.snapTo(shown) }
                            }
                        } finally {
                            scope.launch { press.animateTo(1f, Springs.bouncy()) }
                        }
                        when (mode) {
                            2 -> {
                                pinchScale.floatValue = 1f
                                if (qNow != q0) acts.portion(row.i, row.id, qNow) else pinchQ = null
                            }
                            1 -> {
                                val vx = vt.calculateVelocity().x
                                val fling = abs(vx) > 1100f * density && sign(vx) == sign(tx)
                                if (abs(tx) > line || fling) {
                                    val right = tx > 0
                                    feel("swipe")
                                    scope.launch {
                                        if (right) {
                                            // Again: it goes most of the way, and comes back as the copy is made.
                                            dx.animateTo(w * 0.55f, spring(dampingRatio = 1f, stiffness = 700f), initialVelocity = vx)
                                            acts.swipe("fagain", row.i, row.id)
                                            dx.animateTo(0f, spring(dampingRatio = 0.5f, stiffness = 300f))
                                        } else {
                                            dx.animateTo(-w * 1.1f, spring(dampingRatio = 1f, stiffness = 500f), initialVelocity = vx)
                                            gone.animateTo(0f, Springs.heavy())
                                            acts.swipe("fdelrow", row.i, row.id)
                                            // Gone from the page, the row is gone from here too and this never runs.
                                            // If the page kept it (it had changed under the finger), it comes back.
                                            delay(1500)
                                            dx.snapTo(0f); gone.animateTo(1f, Springs.medium())
                                        }
                                    }
                                } else scope.launch { dx.animateTo(0f, spring(dampingRatio = 0.5f, stiffness = 420f), initialVelocity = vx) }
                            }
                            // A tap (or a long press): everything about the entry.
                            0 -> acts.go(Go.act("fedit", "i" to row.i.toString()))
                        }
                    }
                }
                .semantics { contentDescription = "${r.n}, ${r.s}, ${fmt(kc)} kcal" }
                .padding(horizontal = 16.dp, vertical = 11.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Txt(r.n, 15.sp, P.ink, FontWeight.SemiBold, lines = 2)
                Txt(sub, 12.5.sp, if (pinchQ != null) P.fuel else P.soft, if (pinchQ != null) FontWeight.SemiBold else FontWeight.Normal, lines = 2)
            }
            Spacer(Modifier.width(10.dp))
            Row(verticalAlignment = Alignment.Bottom) {
                Txt(fmt(kc), 16.sp, P.ink, FontWeight.Bold, tnum = true, lines = 1)
                Txt(" kcal", 11.sp, P.soft, modifier = Modifier.padding(bottom = 2.dp))
            }
        }
    }
}

private fun lerpC(a: Color, b: Color, t: Float): Color = androidx.compose.ui.graphics.lerp(a, b, t.coerceIn(0f, 1f))

// ---------- the day as a whole ----------

@Composable
private fun FullLine(done: Boolean, t: String, acts: FoodActs) {
    val P = LocalPalette.current
    Row(Modifier.fillMaxWidth().padding(horizontal = 2.dp), verticalAlignment = Alignment.CenterVertically) {
        FoodChip(PickV(if (done) "✓ Complete day" else "Complete day", "", "", done, Go.act("full")), acts)
        Spacer(Modifier.width(10.dp))
        Txt(t, 12.5.sp, P.soft, modifier = Modifier.weight(1f))
    }
}

/** Where the day's protein and energy went, meal by meal. */
@Composable
private fun SplitCard(d: FoodData) {
    val P = LocalPalette.current
    Column(Modifier.fillMaxWidth().card().padding(14.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Chip("bowl", P.pro, size = 34.dp); Spacer(Modifier.width(10.dp))
            Txt("Where it went", 16.sp, P.ink, FontWeight.SemiBold)
        }
        Spacer(Modifier.height(12.dp))
        Txt("Protein at each meal · ${d.per} g each", 12.5.sp, P.soft, FontWeight.SemiBold)
        Spacer(Modifier.height(8.dp))
        d.pbars.forEach { b ->
            Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Txt(b.l, 13.sp, P.ink2, modifier = Modifier.width(76.dp), lines = 1)
                Meter(b.f, P.pro, Modifier.weight(1f).height(8.dp))
                Txt("${b.v} g", 13.sp, P.ink, FontWeight.Bold, tnum = true, modifier = Modifier.width(48.dp).padding(start = 8.dp), lines = 1)
            }
        }
        if (d.kcalSplit.isNotEmpty()) {
            Spacer(Modifier.height(12.dp))
            Txt("Energy by meal", 12.5.sp, P.soft, FontWeight.SemiBold)
            Spacer(Modifier.height(8.dp))
            val moving = LocalMotion.current
            val grow = remember { Animatable(if (moving) 0f else 1f) }
            LaunchedEffect(Unit) { grow.animateTo(1f, Springs.heavy()) }
            Row(Modifier.fillMaxWidth().height(12.dp).clip(RoundedCornerShape(50)).graphicsLayer { scaleX = grow.value; transformOrigin = androidx.compose.ui.graphics.TransformOrigin(0f, 0.5f) }) {
                d.kcalSplit.forEachIndexed { j, b ->
                    Box(Modifier.weight(b.v.coerceAtLeast(1).toFloat()).fillMaxSize().padding(end = if (j < d.kcalSplit.lastIndex) 2.dp else 0.dp)
                        .background(lerpC(P.fuel, P.bg3, j * 0.22f)))
                }
            }
            Spacer(Modifier.height(6.dp))
            Txt(d.kcalSplit.joinToString(" · ") { "${it.l} ${(it.f * 100).roundToInt()}%" }, 12.5.sp, P.soft)
        }
    }
}

@Composable
private fun LinesCard(lines: List<LineV>, acts: FoodActs) {
    val P = LocalPalette.current
    Column(Modifier.fillMaxWidth().card()) {
        lines.forEachIndexed { j, l ->
            Row(
                Modifier.fillMaxWidth().then(if (l.href.isNotEmpty()) Modifier.squish(l.t, sink = 0.98f) { acts.go(Go.href(l.href)) } else Modifier)
                    .drawBehind { if (j > 0) drawLine(P.line, Offset(16.dp.toPx(), 0f), Offset(size.width - 16.dp.toPx(), 0f), 1f) }
                    .padding(14.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Chip(l.icon, P.named(l.c), size = 34.dp)
                Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                    Txt(l.t, 14.5.sp, P.ink, FontWeight.SemiBold)
                    Txt(l.s, 12.5.sp, P.soft)
                }
                if (l.href.isNotEmpty()) Icon("fwd", P.faint, 16.dp)
            }
        }
    }
}
