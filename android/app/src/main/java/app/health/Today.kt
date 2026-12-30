package app.health

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import java.text.NumberFormat
import java.time.LocalDate
import kotlin.math.abs
import kotlin.math.sign

/**
 * Today, drawn natively. Every figure on it comes from the page (native.js shellToday), as plain values: nothing is
 * worked out here, so it says exactly what the page would. What it adds is the feel: cards that rise into place,
 * rings that fill on a spring, water in the food ring that sways with the phone, a deck of findings flung away with the
 * finger, and a press on everything.
 */
@Composable
fun TodayScreen(d: TodayData, again: Int, go: (Go) -> Unit, heart: HeartData? = null) {
    val topics = LocalTopics.current
    val rec = remember(d, heart) { RecV.of(d, heart) }
    val orbs = listOf(remember(rec) { Orb("rec", rec.v) { RecRing(rec, topics.today, it) } }) + todayRings(d)
    Headed(d.greet, again = again, under = d.date, orbs = orbs, trail = {
        if (d.pet) Pet(d.rec.z, d.sleep.f, d.meals.count { it.n > 0 } + (if (d.weightToday != null) 1 else 0) + (if (d.rec.z in listOf("go", "care", "easy")) 1 else 0), go)
        YouButton(go)
    }) { head ->
        Cards(Modifier.padding(horizontal = 16.dp).padding(bottom = 64.dp + 100.dp), head = 1) {
            // A signal opens what it comes from, on Heart.
            Recovery(topics.today, rec, head, orbs[0], go, { id -> topics.want = id; go(Go.href("#recovery-rec")) }, Modifier.arrive(1))
            FoodAndSleep(d, orbs[1], orbs[2], head, go, Modifier.arrive(2))
            Meals(d.meals, go, Modifier.arrive(3))
            when {
                d.startLeft != null -> StartCard(d.startLeft, d.startStrap, Modifier.arrive(4))
                d.insights.isNotEmpty() -> Deck(d.insights, go, Modifier.arrive(4))
            }
            Row(Modifier.arrive(5), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                WeightCard(d, go, Modifier.weight(1f))
                MoveCard(d, go, Modifier.weight(1f))
            }
        }
    }
}

/** The day's other two rings, each with its own liquid: food fizzes, sleep drifts. */
@Composable
private fun todayRings(d: TodayData): List<Orb> {
    val P = LocalPalette.current
    return listOf(
        DayRing("fuel", d.fuel, if (d.fuel.over) P.bad else P.fuel, Mood.Fizz, d.fuel.u),
        DayRing("sleep", d.sleep, P.sleep, Mood.Tide, d.sleep.u),
    ).map { r -> Orb(r.id, r.v.v) { flown -> r.Draw(flown) } }
}
private class DayRing(val id: String, val v: RingV, val c: Color, val mood: Mood, val unit: String) {
    @Composable
    fun Draw(flown: () -> Float) = Ring(v.f, c, 92.dp, 8.dp, glow = v.f > 0f) {
        Liquid(v.f.coerceIn(0f, 1f), c, mood, Modifier.fillMaxSize().padding(11.dp))
        RingFigure(v.v, unit, Modifier.graphicsLayer { alpha = (1f - 2f * flown()).coerceAtLeast(0f) })
    }
}

// ---------- pieces ----------

@Composable
internal fun Txt(
    s: String, size: TextUnit, color: Color, weight: FontWeight = FontWeight.Normal, modifier: Modifier = Modifier,
    lines: Int = Int.MAX_VALUE, tnum: Boolean = false, spacing: TextUnit = TextUnit.Unspecified, align: TextAlign = TextAlign.Unspecified,
) = BasicText(
    s, modifier, maxLines = lines, overflow = TextOverflow.Ellipsis,
    style = TextStyle(color = color, fontSize = size, fontWeight = weight, letterSpacing = spacing, textAlign = align, fontFeatureSettings = if (tnum) "tnum" else null),
)

@Composable
internal fun Modifier.card(): Modifier {
    val P = LocalPalette.current
    val shape = RoundedCornerShape(22.dp)
    return this.background(P.bg2, shape).then(if (P.dark) Modifier else Modifier.border(1.dp, P.line, shape))
}

@Composable
internal fun Eyebrow(s: String) = Txt(s.uppercase(), 11.sp, LocalPalette.current.soft, FontWeight.SemiBold, spacing = 0.8.sp)

/** An icon on a soft disc of its colour; it breathes while it is waiting for you. */
@Composable
internal fun Chip(icon: String, c: Color, waiting: Boolean = false, size: Dp = 42.dp) {
    val moving = LocalMotion.current
    val b = if (waiting && moving) rememberInfiniteTransition(label = "breathe")
        .animateFloat(1f, 1.08f, infiniteRepeatable(tween(1400), RepeatMode.Reverse), label = "b") else remember { mutableFloatStateOf(1f) }
    Box(
        Modifier.size(size).graphicsLayer { scaleX = b.value; scaleY = b.value }.background(c.copy(alpha = 0.15f), RoundedCornerShape(size * 0.32f)),
        contentAlignment = Alignment.Center,
    ) { Icon(icon, c, size * 0.52f, 2f) }
}

/** Food and sleep, side by side. Each ring opens its own screen. */
@Composable
private fun FoodAndSleep(d: TodayData, fuel: Orb, sleep: Orb, head: HeadState, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current
    Column(modifier.fillMaxWidth().card().padding(vertical = 16.dp, horizontal = 8.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
            RingTile("kcal", "${fmt(d.eaten)} of ${fmt(d.target)}", "${d.fuel.v} kcal ${d.fuel.u}", { go(Go("gotoday", emptyMap(), "#food")) }) { OrbHome(head, fuel) }
            RingTile("Sleep", d.sleep.l, "Sleep ${d.sleep.v} ${d.sleep.u}, ${d.sleep.l}", { go(Go.href("#recovery-sleep")) }) { OrbHome(head, sleep) }
        }
        if (d.line2.isNotBlank()) {
            Spacer(Modifier.height(12.dp))
            Txt(d.line2, 12.5.sp, P.soft, FontWeight.Medium, Modifier.fillMaxWidth().padding(horizontal = 10.dp), lines = 2)
        }
    }
}

@Composable
private fun RingTile(label: String, sub: String, says: String, tap: () -> Unit, ring: @Composable () -> Unit) {
    val P = LocalPalette.current
    Column(Modifier.width(104.dp).squish(says, sink = 0.92f) { tap() }.padding(vertical = 2.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        ring()
        Spacer(Modifier.height(8.dp))
        Txt(label, 13.sp, P.ink, FontWeight.SemiBold)
        Txt(sub, 12.sp, P.soft, lines = 1)
    }
}

@Composable
private fun BoxScope.RingFigure(v: String, u: String, modifier: Modifier) {
    val P = LocalPalette.current
    Column(modifier.align(Alignment.Center), horizontalAlignment = Alignment.CenterHorizontally) {
        Txt(v, 22.sp, P.ink, FontWeight.Bold, tnum = true, lines = 1)
        if (u.isNotBlank()) Txt(u, 10.5.sp, P.soft, FontWeight.Medium, lines = 1)
    }
}

/** A ring that fills on a slow spring, with a soft glow under the arc; past full, a second, deeper lap. */
@Composable
fun Ring(f: Float, color: Color, size: Dp, stroke: Dp, modifier: Modifier = Modifier, glow: Boolean = true, content: @Composable BoxScope.() -> Unit = {}) {
    val P = LocalPalette.current; val moving = LocalMotion.current; val fresh = LocalFresh.current
    val target = if (f.isFinite()) f.coerceIn(0f, 2f) else 0f
    val a = remember { Animatable(if (moving && fresh) 0f else target) }
    LaunchedEffect(target, moving) { if (moving) a.animateTo(target, Springs.fill()) else a.snapTo(target) }
    Box(
        modifier.size(size).drawBehind {
            val sw = stroke.toPx(); val dm = this.size.minDimension - sw; val tl = Offset(sw / 2, sw / 2); val sz = Size(dm, dm)
            drawArc(color.copy(alpha = if (P.dark) 0.17f else 0.13f), 0f, 360f, false, tl, sz, style = Stroke(sw))
            val v = a.value.coerceAtLeast(0f)
            val lap = v.coerceAtMost(1f) * 360f
            if (lap > 0.5f) {
                if (glow) drawArc(color.copy(alpha = 0.16f), -90f, lap, false, tl, sz, style = Stroke(sw * 1.9f, cap = StrokeCap.Round))
                drawArc(color, -90f, lap, false, tl, sz, style = Stroke(sw, cap = StrokeCap.Round))
            }
            if (v > 1f) drawArc(lerp(color, Color.Black, 0.28f), -90f, (v - 1f).coerceAtMost(1f) * 360f, false, tl, sz, style = Stroke(sw, cap = StrokeCap.Round))
        },
        contentAlignment = Alignment.Center, content = content,
    )
}

/** Today's meals, each one tap from adding; the one due now breathes. */
@Composable
private fun Meals(meals: List<MealV>, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current
    Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        for (m in meals) {
            val has = m.n > 0
            Column(
                Modifier.weight(1f).card().then(if (m.due && !has) Modifier.border(1.5.dp, P.fuel.copy(alpha = 0.55f), RoundedCornerShape(22.dp)) else Modifier)
                    .squish(if (has) "${m.l}: ${m.k} kcal, add more" else "${m.l}: add", sink = 0.9f) { go(Go.act("addto", "m" to m.m)) }
                    .padding(vertical = 12.dp, horizontal = 6.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Chip(m.icon, if (has) P.fuel else P.soft, waiting = m.due && !has, size = 34.dp)
                Spacer(Modifier.height(6.dp))
                Txt(m.l, 12.sp, P.ink2, FontWeight.SemiBold, lines = 1)
                if (has) {
                    Txt(fmt(m.k), 16.sp, P.ink, FontWeight.Bold, tnum = true, lines = 1)
                    Txt("${m.p} g protein", 10.5.sp, P.soft, lines = 1)
                } else {
                    Icon("plus", if (m.due) P.fuel else P.faint, 18.dp, 2.4f, Modifier.padding(vertical = 1.dp))
                    Txt(if (m.due) "due now" else "empty", 10.5.sp, if (m.due) P.fuel else P.soft, lines = 1)
                }
            }
        }
    }
}

/**
 * What your data says, as a ring of cards with no last one. Slide a card left and the next comes up, right and the one
 * before does; past a quarter of the way, or flung, it flies off. The card behind is already the one that comes
 * forward, so nothing is swapped, and the next slide can start before the last card has left.
 */
@Composable
private fun Deck(items: List<InsightV>, go: (Go) -> Unit, modifier: Modifier) {
    val feel = LocalFeel.current; val scope = rememberCoroutineScope()
    val n = items.size
    // Counted without end, either way; the card is the count around the ring.
    var top by remember { mutableIntStateOf(LocalDate.now().dayOfMonth) }
    fun card(k: Int) = items[Math.floorMod(k, n)]
    val dx = remember { Animatable(0f) }
    // How far the front card has come forward from behind the last one: 1 at rest.
    val rise = remember { Animatable(1f) }
    var gone by remember { mutableStateOf<Pair<InsightV, Float>?>(null) }
    val away = remember { Animatable(0f) }
    Box(modifier.fillMaxWidth().pointerInput(n) {
        if (n < 2) return@pointerInput
        val vt = VelocityTracker(); val w = size.width.toFloat()
        var x = 0f
        detectHorizontalDragGestures(
            onDragStart = { vt.resetTracking(); x = dx.value },
            onDragEnd = {
                val v = vt.calculateVelocity().x
                val flung = abs(v) > 700f * density && (x == 0f || sign(v) == sign(x))
                if (x != 0f && (abs(x) > w * 0.25f || flung)) {
                    feel("swipe")
                    val dir = sign(x); val at = x; val p = (abs(x) / w).coerceIn(0f, 1f)
                    val leaving = card(top); x = 0f
                    scope.launch(start = kotlinx.coroutines.CoroutineStart.UNDISPATCHED) {
                        away.snapTo(at); rise.snapTo(p); dx.snapTo(0f)
                        gone = leaving to dir; top += if (dir < 0) 1 else -1
                        launch { rise.animateTo(1f, Springs.medium()) }
                        away.animateTo(dir * w * 1.25f, Springs.gone(), initialVelocity = v)
                        gone = null
                    }
                } else scope.launch { dx.animateTo(0f, Springs.bouncy(), initialVelocity = v) }
            },
            onDragCancel = { scope.launch { dx.animateTo(0f, Springs.medium()) } },
        ) { change, amount ->
            change.consume(); vt.addPosition(change.uptimeMillis, change.position); x += amount
            scope.launch { dx.snapTo(x) }
        }
    }) {
        // As tall as the tallest card, always, so nothing below moves as they turn.
        items.forEach { InsightCard(it, "", Modifier.graphicsLayer { alpha = 0f }.clearAndSetSemantics { }, null) }
        // Behind: the one a slide this way brings.
        if (n > 1) {
            val next by remember { derivedStateOf { if (dx.value > 0f) -1 else 1 } }
            InsightCard(card(top + next), "", Modifier.matchParentSize().graphicsLayer {
                val p = (abs(dx.value) / size.width.coerceAtLeast(1f)).coerceIn(0f, 1f)
                scaleX = 0.93f + 0.07f * p; scaleY = scaleX; alpha = (0.45f + 0.55f * p) * rise.value.coerceIn(0f, 1f); translationY = (1f - p) * 10f * density
            }.clearAndSetSemantics { }, null)
        }
        val cur = card(top)
        InsightCard(cur, if (n > 1) "${Math.floorMod(top, n) + 1} of $n" else "", Modifier.matchParentSize().graphicsLayer {
            val r = rise.value
            translationX = dx.value; rotationZ = dx.value / size.width.coerceAtLeast(1f) * 7f
            scaleX = 0.93f + 0.07f * r; scaleY = scaleX; alpha = (0.45f + 0.55f * r).coerceIn(0f, 1f); translationY = (1f - r) * 10f * density
        }) { go(Go.href(cur.href)) }
        gone?.let { (x, _) ->
            InsightCard(x, "", Modifier.matchParentSize().graphicsLayer {
                translationX = away.value; rotationZ = away.value / size.width.coerceAtLeast(1f) * 7f
            }.clearAndSetSemantics { }, null)
        }
    }
}

@Composable
private fun InsightCard(x: InsightV, count: String, modifier: Modifier, open: (() -> Unit)?) {
    val P = LocalPalette.current
    Row(
        modifier.fillMaxWidth().then(if (open != null) Modifier.squish(x.t, sink = 0.97f) { open() } else Modifier).card().padding(14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Chip("spark", P.named(x.c))
        Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
            Eyebrow(if (count.isEmpty()) "From your data" else "From your data · $count")
            Txt(x.t, 15.sp, P.ink, FontWeight.SemiBold, lines = 3)
        }
        Icon("fwd", P.faint, 18.dp)
    }
}

/** The first week: what to do first, in place of claims there is no data for yet. */
@Composable
private fun StartCard(left: Int, strap: Boolean, modifier: Modifier) {
    val P = LocalPalette.current
    Row(modifier.fillMaxWidth().card().padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
        Chip("spark", P.accent, waiting = true)
        Column(Modifier.weight(1f).padding(start = 12.dp)) {
            Eyebrow("Getting started · $left ${if (left == 1) "day" else "days"} to go")
            Txt("Weigh in, log each meal${if (strap) ", do the morning check" else ", wear the watch to bed"}", 15.sp, P.ink, FontWeight.SemiBold)
            Txt("Your own figures start after a week of data.", 12.5.sp, P.soft)
        }
    }
}

/** The weight: today's weigh-in or the trend, its rate, and the last 30 days drawn in as the card arrives. */
@Composable
private fun WeightCard(d: TodayData, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current
    Column(modifier.squish("Weigh in", sink = 0.96f) { go(Go.act("weigh", "s" to "weights")) }.card().padding(14.dp)) {
        Eyebrow(if (d.weightToday != null) "Weight · today" else "Weight · trend")
        Row(verticalAlignment = Alignment.Bottom) {
            Txt(d.weightToday?.let { "%.1f".format(it) } ?: d.weightTrend, 22.sp, P.ink, FontWeight.Bold, tnum = true, lines = 1)
            Txt(" kg", 13.sp, P.soft, FontWeight.Medium, Modifier.padding(bottom = 3.dp))
        }
        Txt(d.weightRate ?: "weigh in for the rate", 12.sp, P.soft, lines = 1)
        if (d.weightToday != null) Txt("trend ${d.weightTrend} kg", 12.sp, P.soft, lines = 1)
        Spacer(Modifier.height(8.dp))
        Spark(remember(d.spark, d.span) { d.spark.map { (day, v) -> day / d.span to v } }, P.body, Modifier.fillMaxWidth().height(34.dp))
    }
}

/** Steps so far against the goal, and the week's active minutes from heart rate. No steps read is a dash, not zero. */
@Composable
private fun MoveCard(d: TodayData, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current
    val st = d.steps; val goal = d.stepGoal.coerceAtLeast(1)
    Column(modifier.squish("Steps: ${st?.let { fmt(it) } ?: "none read yet"}", sink = 0.96f) { go(Go.href("#review-long")) }.card().padding(14.dp)) {
        Eyebrow("Move")
        Row(verticalAlignment = Alignment.CenterVertically) {
            Ring((st ?: 0).toFloat() / goal, P.move, 46.dp, 7.dp, glow = false) {
                Txt(if (st == null) "–" else "${minOf(999, st * 100 / goal)}%", 11.sp, P.ink, FontWeight.Bold, tnum = true)
            }
            Spacer(Modifier.width(10.dp))
            Column {
                Txt(st?.let { fmt(it) } ?: "–", 20.sp, P.ink, FontWeight.Bold, tnum = true, lines = 1)
                Txt("of ${fmt(goal)} steps", 12.sp, P.soft, lines = 1)
            }
        }
        if (d.active != null) { Spacer(Modifier.height(6.dp)); Txt("${d.active}/150 active min, from heart rate", 11.5.sp, P.soft, lines = 2) }
    }
}

internal fun fmt(n: Int): String = NumberFormat.getIntegerInstance().format(n)
