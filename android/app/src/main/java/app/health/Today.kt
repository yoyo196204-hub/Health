package app.health

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.pulltorefresh.PullToRefreshDefaults
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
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
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import java.text.NumberFormat
import java.time.LocalDate
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sign
import kotlin.math.sin

/**
 * Today, drawn natively. Every figure on it comes from the page (native.js shellToday), as plain values: nothing is
 * worked out here, so it says exactly what the page would. What it adds is the feel: cards that rise into place,
 * rings that fill on a spring, water in the food ring that sways with the phone, a deck of findings flung away with the
 * finger, and a press on everything.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TodayScreen(d: TodayData, again: Int, go: (Go) -> Unit) {
    val scroll = rememberScrollState()
    LaunchedEffect(again) { if (again > 0) scroll.animateScrollTo(0, Springs.heavy()) }
    val P = LocalPalette.current
    val pull = rememberPullToRefreshState()
    // Pull down to read Health Connect now: the same act as the pill, and the page's own sync runs it.
    PullToRefreshBox(
        isRefreshing = d.sync?.busy == true, onRefresh = { go(Go.act("sync")) }, state = pull,
        indicator = {
            PullToRefreshDefaults.Indicator(
                state = pull, isRefreshing = d.sync?.busy == true, modifier = Modifier.align(Alignment.TopCenter),
                containerColor = P.bg2, color = P.accent,
            )
        },
    ) {
    Column(
        Modifier.fillMaxSize().verticalScroll(scroll).padding(horizontal = 16.dp).padding(top = 14.dp, bottom = 64.dp + 100.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Header(d, go, Modifier.arrive(0))
        NextCard(d.next, go, Modifier.arrive(1))
        Trio(d, go, Modifier.arrive(2))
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

// ---------- pieces ----------

@Composable
private fun Txt(
    s: String, size: TextUnit, color: Color, weight: FontWeight = FontWeight.Normal, modifier: Modifier = Modifier,
    lines: Int = Int.MAX_VALUE, tnum: Boolean = false, spacing: TextUnit = TextUnit.Unspecified,
) = BasicText(
    s, modifier, maxLines = lines, overflow = TextOverflow.Ellipsis,
    style = TextStyle(color = color, fontSize = size, fontWeight = weight, letterSpacing = spacing, fontFeatureSettings = if (tnum) "tnum" else null),
)

@Composable
private fun Modifier.card(): Modifier {
    val P = LocalPalette.current
    val shape = RoundedCornerShape(22.dp)
    return this.background(P.bg2, shape).then(if (P.dark) Modifier else Modifier.border(1.dp, P.line, shape))
}

@Composable
private fun Eyebrow(s: String) = Txt(s.uppercase(), 11.sp, LocalPalette.current.soft, FontWeight.SemiBold, spacing = 0.8.sp)

/** An icon on a soft disc of its colour; it breathes while it is waiting for you. */
@Composable
private fun Chip(icon: String, c: Color, waiting: Boolean = false, size: Dp = 42.dp) {
    val moving = LocalMotion.current
    val b = if (waiting && moving) rememberInfiniteTransition(label = "breathe")
        .animateFloat(1f, 1.08f, infiniteRepeatable(tween(1400), RepeatMode.Reverse), label = "b") else remember { mutableFloatStateOf(1f) }
    Box(
        Modifier.size(size).graphicsLayer { scaleX = b.value; scaleY = b.value }.background(c.copy(alpha = 0.15f), RoundedCornerShape(size * 0.32f)),
        contentAlignment = Alignment.Center,
    ) { Icon(icon, c, size * 0.52f, 2f) }
}

@Composable
private fun Header(d: TodayData, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current
    Row(modifier.fillMaxWidth().padding(start = 4.dp, top = 6.dp, bottom = 2.dp), verticalAlignment = Alignment.Top) {
        Column(Modifier.weight(1f)) {
            Txt(d.greet, 29.sp, P.ink, FontWeight.Bold, spacing = (-0.4).sp)
            Txt(d.date, 14.sp, P.soft, FontWeight.Medium)
        }
        d.sync?.let { SyncPill(it) { go(Go.act("sync")) } }
    }
}

/** How fresh the watch data is; a tap reads Health Connect now. The dot pulses while it reads. */
@Composable
private fun SyncPill(s: SyncV, tap: () -> Unit) {
    val P = LocalPalette.current
    val c = when (s.cls) { "err" -> P.bad; "lag" -> P.mid; "busy" -> P.accent; else -> P.good }
    val moving = LocalMotion.current
    val a = if (s.busy && moving) rememberInfiniteTransition(label = "sync")
        .animateFloat(0.35f, 1f, infiniteRepeatable(tween(700), RepeatMode.Reverse), label = "a") else remember { mutableFloatStateOf(1f) }
    Row(
        Modifier.padding(top = 8.dp).squish("${s.txt}: read Health Connect now", onClick = tap)
            .background(P.bg2, RoundedCornerShape(50)).padding(horizontal = 11.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Box(Modifier.size(7.dp).graphicsLayer { alpha = a.value }.background(c, CircleShape))
        Txt(s.txt, 12.sp, P.ink2, FontWeight.Medium, lines = 1)
    }
}

/** What to do next: the same card as the page's, one tap to do it. */
@Composable
private fun NextCard(n: NextV, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current
    val c = P.named(n.c); val none = n.id == "none"
    Row(
        modifier.fillMaxWidth().card().squish("${n.t}. ${n.b}") { n.go?.let(go) }.padding(14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Chip(n.icon.ifEmpty { "check" }, c, waiting = !none)
        Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
            Eyebrow("Next")
            Txt(n.t, 16.sp, P.ink, FontWeight.SemiBold, lines = 2)
            if (n.s.isNotBlank()) Txt(n.s, 13.sp, P.soft, lines = 2)
        }
        Box(
            Modifier.background(if (none) P.bg3 else c, RoundedCornerShape(50)).padding(horizontal = 14.dp, vertical = 9.dp),
        ) { Txt(n.b, 13.5.sp, if (none) P.ink else if (P.dark) P.bg else Color.White, FontWeight.Bold, lines = 1) }
    }
}

/** The three numbers the day turns on. Each ring opens its own screen. */
@Composable
private fun Trio(d: TodayData, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current; val scope = rememberCoroutineScope()
    val slosh = remember { Animatable(0f) }
    Column(modifier.fillMaxWidth().card().padding(vertical = 16.dp, horizontal = 8.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
            val rc = P.zone(d.rec.z)
            RingTile("Recovery", d.rec.l, "Recovery ${d.rec.v}, ${d.rec.l}", { go(Go.href("#recovery-rec")) }) {
                Ring(d.rec.f, rc, 92.dp, 8.dp, glow = d.rec.f > 0f) { RingFigure(d.rec.v, if (d.rec.f > 0f) "" else d.rec.u) }
            }
            val fc = if (d.fuel.over) P.bad else P.fuel
            RingTile("kcal", "${fmt(d.eaten)} of ${fmt(d.target)}", "${d.fuel.v} kcal ${d.fuel.u}", {
                scope.launch { slosh.snapTo(7f); slosh.animateTo(0f, spring(dampingRatio = 0.18f, stiffness = 45f)) }
                go(Go("gotoday", emptyMap(), "#food"))
            }) {
                Ring(d.fuel.f, fc, 92.dp, 8.dp) {
                    Liquid(d.fuel.f.coerceIn(0f, 1f), fc, slosh, Modifier.fillMaxSize().padding(10.dp))
                    RingFigure(d.fuel.v, d.fuel.u)
                }
            }
            RingTile("Sleep", d.sleep.l, "Sleep ${d.sleep.v} ${d.sleep.u}, ${d.sleep.l}", { go(Go.href("#recovery-sleep")) }) {
                Ring(d.sleep.f, P.sleep, 92.dp, 8.dp, glow = d.sleep.f > 0f) { RingFigure(d.sleep.v, d.sleep.u) }
            }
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
private fun BoxScope.RingFigure(v: String, u: String) {
    val P = LocalPalette.current
    Column(Modifier.align(Alignment.Center), horizontalAlignment = Alignment.CenterHorizontally) {
        Txt(v, 22.sp, P.ink, FontWeight.Bold, tnum = true, lines = 1)
        if (u.isNotBlank()) Txt(u, 10.5.sp, P.soft, FontWeight.Medium, lines = 1)
    }
}

/** A ring that fills on a slow spring, with a soft glow under the arc; past full, a second, deeper lap. */
@Composable
fun Ring(f: Float, color: Color, size: Dp, stroke: Dp, modifier: Modifier = Modifier, glow: Boolean = true, content: @Composable BoxScope.() -> Unit = {}) {
    val P = LocalPalette.current; val moving = LocalMotion.current
    val target = if (f.isFinite()) f.coerceIn(0f, 2f) else 0f
    val a = remember { Animatable(if (moving) 0f else target) }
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

/**
 * Water in the food ring, as high as the day's food: it rises on a spring as you eat, its surface keeps level as the
 * phone leans, and a tap sets it sloshing. With motion off it is still water, only still.
 */
@Composable
private fun Liquid(level: Float, color: Color, slosh: Animatable<Float, *>, modifier: Modifier) {
    val moving = LocalMotion.current
    val tilt = rememberTilt(moving)
    val phase: State<Float> = if (moving) rememberInfiniteTransition(label = "wave")
        .animateFloat(0f, (2 * PI).toFloat(), infiniteRepeatable(tween(2600, easing = LinearEasing)), label = "phase")
        else remember { mutableFloatStateOf(0f) }
    val lv = remember { Animatable(if (moving) 0f else level) }
    LaunchedEffect(level, moving) { if (moving) lv.animateTo(level, Springs.fill()) else lv.snapTo(level) }
    Canvas(modifier) {
        val r = size.minDimension / 2; val c = center
        if (lv.value <= 0.005f) return@Canvas
        val clip = Path().apply { addOval(Rect(c, r)) }
        clipPath(clip) {
            val top = c.y + r - lv.value * 2 * r
            val amp = (1.4f + slosh.value) * density
            fun wave(ph: Float, a: Float, col: Color) {
                val p = Path(); p.moveTo(0f, size.height)
                var x = 0f
                while (x <= size.width + 4f) {
                    p.lineTo(x, top + a * sin(x / size.width * 2f * PI.toFloat() * 1.3f + ph) - tilt.value * (x - c.x) * 0.7f)
                    x += 3f
                }
                p.lineTo(size.width, size.height); p.close()
                drawPath(p, col)
            }
            wave(phase.value + PI.toFloat(), amp * 0.8f, color.copy(alpha = 0.13f))
            wave(phase.value, amp, color.copy(alpha = 0.22f))
        }
    }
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
 * What your data says, one finding at a time. Drag it aside and let go: past a third of the way, or flung, it flies
 * off and the next rises from behind; short of that it springs back. A tap opens where it is explained.
 */
@Composable
private fun Deck(items: List<InsightV>, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current; val feel = LocalFeel.current; val scope = rememberCoroutineScope()
    val n = items.size
    val start = remember(n) { LocalDate.now().dayOfMonth % n }
    var i by remember(n) { mutableIntStateOf(0) }
    val dx = remember { Animatable(0f) }; val rise = remember { Animatable(1f) }
    BoxWithConstraints(modifier.fillMaxWidth().pointerInput(n) {
        if (n < 2) return@pointerInput
        val vt = VelocityTracker()
        val w = size.width.toFloat()
        detectHorizontalDragGestures(
            onDragStart = { vt.resetTracking() },
            onDragEnd = {
                val v = vt.calculateVelocity().x
                scope.launch {
                    if (abs(dx.value) > w * 0.3f || abs(v) > 900f * density) {
                        feel("swipe")
                        val dir = if (dx.value != 0f) sign(dx.value) else sign(v)
                        dx.animateTo(dir * w * 1.3f, spring(dampingRatio = 1f, stiffness = 260f), initialVelocity = v)
                        i += 1; dx.snapTo(0f); rise.snapTo(0.9f); rise.animateTo(1f, Springs.bouncy())
                    } else dx.animateTo(0f, spring(dampingRatio = 0.5f, stiffness = 380f), initialVelocity = v)
                }
            },
            onDragCancel = { scope.launch { dx.animateTo(0f, Springs.bouncy()) } },
        ) { change, amount ->
            change.consume(); vt.addPosition(change.uptimeMillis, change.position)
            scope.launch { dx.snapTo(dx.value + amount) }
        }
    }) {
        val w = constraints.maxWidth.toFloat().coerceAtLeast(1f)
        val cur = items[(start + i) % n]
        if (n > 1) InsightCard(items[(start + i + 1) % n], "", Modifier.graphicsLayer {
            val p = (abs(dx.value) / w).coerceIn(0f, 1f)
            scaleX = 0.93f + 0.07f * p; scaleY = scaleX; alpha = 0.45f + 0.55f * p; translationY = (1f - p) * 10f * density
        }, null)
        InsightCard(cur, if (n > 1) "${i % n + 1} of $n" else "", Modifier.graphicsLayer {
            translationX = dx.value; rotationZ = dx.value / w * 9f; scaleX = rise.value; scaleY = rise.value
        }) { go(Go.href(cur.href)) }
    }
}

@Composable
private fun InsightCard(x: InsightV, count: String, modifier: Modifier, open: (() -> Unit)?) {
    val P = LocalPalette.current
    Row(
        modifier.fillMaxWidth().card().then(if (open != null) Modifier.squish(x.t, sink = 0.97f) { open() } else Modifier).padding(14.dp),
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
    Column(modifier.card().squish("Weigh in", sink = 0.96f) { go(Go.act("weigh", "s" to "weights")) }.padding(14.dp)) {
        Eyebrow(if (d.weightToday != null) "Weight · today" else "Weight · trend")
        Row(verticalAlignment = Alignment.Bottom) {
            Txt(d.weightToday?.let { "%.1f".format(it) } ?: d.weightTrend, 22.sp, P.ink, FontWeight.Bold, tnum = true, lines = 1)
            Txt(" kg", 13.sp, P.soft, FontWeight.Medium, Modifier.padding(bottom = 3.dp))
        }
        Txt(d.weightRate ?: "trend after a week", 12.sp, P.soft, lines = 1)
        if (d.weightToday != null) Txt("trend ${d.weightTrend} kg", 12.sp, P.soft, lines = 1)
        Spacer(Modifier.height(8.dp))
        Spark(d.spark, d.span, P.body, Modifier.fillMaxWidth().height(34.dp))
    }
}

/** The weigh-ins of the last 30 days, each at its own day, so a gap between weigh-ins shows as one. */
@Composable
private fun Spark(pts: List<Pair<Float, Float>>, span: Int, color: Color, modifier: Modifier) {
    if (pts.size < 2) { Spacer(modifier); return }
    val moving = LocalMotion.current
    val reveal = remember { Animatable(if (moving) 0f else 1f) }
    LaunchedEffect(pts.size) { if (moving) reveal.animateTo(1f, Springs.heavy()) }
    Canvas(modifier) {
        val lo = pts.minOf { it.second }; val hi = pts.maxOf { it.second }; val rng = (hi - lo).takeIf { it > 0f } ?: 1f
        val pad = 3.dp.toPx()
        val xy = pts.map { (dd, v) -> Offset(dd / span * size.width, size.height - pad - (v - lo) / rng * (size.height - 2 * pad)) }
        val line = Path().apply { moveTo(xy[0].x, xy[0].y); xy.drop(1).forEach { lineTo(it.x, it.y) } }
        val fill = Path().apply { addPath(line); lineTo(xy.last().x, size.height); lineTo(xy[0].x, size.height); close() }
        clipRect(right = size.width * reveal.value) {
            drawPath(fill, Brush.verticalGradient(listOf(color.copy(alpha = 0.22f), color.copy(alpha = 0f))))
            drawPath(line, color, style = Stroke(2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
        }
        if (reveal.value > 0.97f) drawCircle(color, 3.dp.toPx(), xy.last())
    }
}

/** Steps so far against the goal, and the week's active minutes from heart rate. No steps read is a dash, not zero. */
@Composable
private fun MoveCard(d: TodayData, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current
    val st = d.steps; val goal = d.stepGoal.coerceAtLeast(1)
    Column(modifier.card().squish("Steps: ${st?.let { fmt(it) } ?: "none read yet"}", sink = 0.96f) { go(Go.href("#review-long")) }.padding(14.dp)) {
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

private fun fmt(n: Int): String = NumberFormat.getIntegerInstance().format(n)
