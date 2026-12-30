package app.health

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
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
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlinx.coroutines.delay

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
internal fun Modifier.scrub(n: Int, left: () -> Float, right: () -> Float, held: (Boolean) -> Unit = {}, on: (Int) -> Unit): Modifier =
    pointerInput(n) {
        fun at(x: Float) = (((x - left()) / (right() - left()).coerceAtLeast(1f)) * (n - 1)).roundToInt().coerceIn(0, n - 1)
        detectTapGestures { held(true); on(at(it.x)); held(false) }
    }.pointerInput(n) {
        fun at(x: Float) = (((x - left()) / (right() - left()).coerceAtLeast(1f)) * (n - 1)).roundToInt().coerceIn(0, n - 1)
        detectHorizontalDragGestures(onDragStart = { held(true); on(at(it.x)) }, onDragEnd = { held(false) }, onDragCancel = { held(false) }) { ch, _ -> ch.consume(); on(at(ch.position.x)) }
    }

/** A chart drawing itself in, the one movement here with a set length: a line is traced at an even pace. */
internal val DRAW = tween<Float>(900, easing = FastOutSlowInEasing)
/** How many heights a line is kept as while it turns into another. */
private const val STEPS = 72

/** A chart's line, in pieces where more than a week is missing. */
private fun lines(pts: List<Pair<Int, Float>>): List<Curve> {
    val out = mutableListOf<MutableList<Pair<Int, Float>>>()
    pts.forEach { p -> if (out.isEmpty() || p.first - out.last().last().first > 7) out += mutableListOf(p) else out.last() += p }
    return out.map { l -> Curve(FloatArray(l.size) { l[it].first.toFloat() }, FloatArray(l.size) { l[it].second }) }
}
/** The height of a chart at a day: its line, else that day's bar or dot. Null where nothing was measured. */
private fun ChartV.at(i: Float, c: List<Curve>): Float? {
    c.firstOrNull { it.x.isNotEmpty() && i >= it.x.first() - 0.01f && i <= it.x.last() + 0.01f }?.let { return it.at(i) }
    val j = i.roundToInt(); return bars.firstOrNull { it.first == j }?.second ?: dots.firstOrNull { it.first == j }?.second
}
/** The lowest and highest a chart shows, with a little air. */
private fun ChartV.span(): Pair<Float, Float> {
    val v = (dots.map { it.second } + line.map { it.second } + bars.map { it.second }).toMutableList()
    band?.let { v += it.first; v += it.second }; goal?.let { v += it }; ci.forEach { v += it.first; v += it.second }
    val lo = v.minOrNull() ?: 0f; val hi = v.maxOrNull() ?: 1f
    val pad = ((hi - lo) * 0.12f).takeIf { it > 0f } ?: (abs(hi) * 0.05f).takeIf { it > 0f } ?: 1f
    return (if (zero) 0f else lo - pad) to hi + pad
}
private fun Path.trace(c: Curve, X: (Float) -> Float, Y: (Float) -> Float) {
    if (c.x.isEmpty()) return
    moveTo(X(c.x[0]), Y(c.y[0])); c.pieces { ax, ay, bx, by, px, py -> cubicTo(X(ax), Y(ay), X(bx), Y(by), X(px), Y(py)) }
}
/** Where you usually are, as a soft band: strongest in its middle and gone just past its limits. */
private fun DrawScope.haze(lo: Float, hi: Float, x0: Float, x1: Float, c: Color, a: Float) {
    val soft = minOf(9.dp.toPx(), (lo - hi) * 0.45f + 2f); val top = hi - soft; val tall = lo - hi + 2 * soft; val e = soft * 1.7f / tall
    drawRect(Brush.verticalGradient(0f to c.copy(alpha = 0f), e to c.copy(alpha = a), 1f - e to c.copy(alpha = a), 1f to c.copy(alpha = 0f), startY = top, endY = top + tall), Offset(x0, top), Size(x1 - x0, tall))
}

/**
 * A chart read with a finger. Its line is smooth and never passes a reading (Curve.kt); your usual is a soft band; the
 * finger's day has a droplet on the line with its figure over it. Given other figures it turns into them, line, height
 * and colour, rather than being swapped. [grow]: the one graph that grows out of its card's small one (Story.kt).
 */
@Composable
fun ScrubChart(c: ChartV, h: Dp, grow: Boolean = false) {
    val P = LocalPalette.current; val feel = LocalFeel.current; val moving = LocalMotion.current; val fresh = LocalFresh.current
    val tm = rememberTextMeasurer()
    val col by animateColorAsState(P.named(c.c), Springs.morph(), label = "line")
    var cur by remember(c) { mutableIntStateOf(c.last.coerceIn(-1, c.n - 1)) }
    val cx = remember { Animatable(cur.coerceAtLeast(0).toFloat()) }
    LaunchedEffect(cur) { if (cur >= 0) { if (moving) cx.animateTo(cur.toFloat(), Springs.track()) else cx.snapTo(cur.toFloat()) } }
    var held by remember { mutableStateOf(false) }; var touched by remember(c) { mutableStateOf(false) }
    // The droplet stays a moment after the finger has gone, so the figure can be read.
    val drop = remember { Animatable(0f) }
    LaunchedEffect(held, cur, touched) { if (touched && cur >= 0) { if (moving) drop.animateTo(1f, Springs.bouncy()) else drop.snapTo(1f); if (!held) { delay(1500); if (moving) drop.animateTo(0f, Springs.gone()) else drop.snapTo(0f) } } else drop.snapTo(0f) }
    // Drawn in on its first showing: the line traced, the dots and bars rising one after another.
    val draw = remember { Animatable(if (moving && fresh) 0f else 1f) }
    LaunchedEffect(Unit) { draw.animateTo(1f, DRAW) }
    val pulse = if (moving && c.now) rememberInfiniteTransition(label = "now").animateFloat(0f, 1f, infiniteRepeatable(tween(1600), RepeatMode.Restart), label = "p") else remember { mutableFloatStateOf(1f) }

    val (y0, y1) = remember(c) { c.span() }
    val curves = remember(c) { lines(c.line) }
    val ticks = remember(y0, y1) { niceTicks(y0, y1) }
    // The line as heights from 0 to 1 across the chart, kept so the next one can start from it.
    val shape = remember(c) { if (c.line.size < 2 || c.n < 2) null else FloatArray(STEPS) { k ->
        val i = k / (STEPS - 1f) * (c.n - 1); val near = curves.minBy { v -> maxOf(v.x.first() - i, i - v.x.last(), 0f) }
        (near.at(i) - y0) / (y1 - y0)
    } }
    val held0 = remember { arrayOfNulls<FloatArray>(1) }
    val from = remember(c) { held0[0]?.takeIf { moving && shape != null } }
    val turn = remember(c) { Animatable(if (from == null) 1f else 0f) }
    LaunchedEffect(turn) { turn.animateTo(1f, Springs.morph()) }
    SideEffect { held0[0] = shape }

    val lab = TextStyle(color = P.faint, fontSize = 10.sp, fontFeatureSettings = "tnum")
    val L = with(LocalDensity.current) { 32.dp.toPx() }
    val R = with(LocalDensity.current) { 6.dp.toPx() }
    var wpx by remember { mutableFloatStateOf(1f) }

    Column {
        Txt(c.read.getOrNull(cur) ?: "", 12.5.sp, if (cur >= 0) P.ink2 else P.faint, FontWeight.SemiBold, tnum = true, lines = 1, modifier = Modifier.align(Alignment.End))
        Canvas(
            Modifier.then(if (grow) Modifier.grown() else Modifier).fillMaxWidth().height(h).onGloballyPositioned { wpx = it.size.width.toFloat() }
                .semantics { contentDescription = c.read.getOrNull(cur) ?: "Chart" }
                .scrub(c.n, { L }, { wpx - R }, { held = it; if (it) touched = true }) { i -> if (i != cur) { cur = i; feel("detent") } }
        ) {
            val T = 6.dp.toPx(); val B = 18.dp.toPx(); val W = size.width; val H = size.height
            val n = c.n; val m = turn.value.coerceIn(0f, 1f)
            fun X(i: Float) = L + (if (n > 1) i / (n - 1) else 0.5f) * (W - L - R)
            fun Y(v: Float) = T + (1f - (v - y0) / (y1 - y0)) * (H - T - B)
            ticks.forEach { v ->
                val y = Y(v)
                drawLine(P.line, Offset(L, y), Offset(W - R, y), 1f)
                val t = tm.measure(fmtV(v, c.dp), lab); drawText(t, topLeft = Offset(0f, y - t.size.height / 2f), alpha = m)
            }
            c.band?.let { (lo, hi) -> haze(Y(lo), Y(hi), L, W - R, P.good, (if (P.dark) 0.20f else 0.17f) * draw.value.coerceIn(0f, 1f) * m) }
            c.goal?.let { g -> drawLine(P.soft.copy(alpha = 0.8f), Offset(L, Y(g)), Offset(W - R, Y(g)), 1.2.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(3.dp.toPx(), 4.dp.toPx()))) }
            // How sure the line is on each day: its 95% interval as a band around it.
            if (c.ci.size == n && n > 1) drawPath(Path().apply { c.ci.forEachIndexed { i, (_, hi) -> if (i == 0) moveTo(X(0f), Y(hi)) else lineTo(X(i.toFloat()), Y(hi)) }
                for (i in n - 1 downTo 0) lineTo(X(i.toFloat()), Y(c.ci[i].first)); close() }, col.copy(alpha = 0.22f * draw.value * m))
            // The finger's day.
            if (cur >= 0) drawLine(P.ink.copy(alpha = 0.10f + 0.14f * drop.value.coerceIn(0f, 1f)), Offset(X(cx.value), T - 2f), Offset(X(cx.value), H - B), 1.5.dp.toPx())
            val bw = max(2.dp.toPx(), (W - L - R) / n * 0.62f)
            c.bars.forEach { (i, v, cls) ->
                val g = ((draw.value * 1.5f) - i.toFloat() / n * 0.5f).coerceIn(0f, 1f) * m
                val bc = when (cls) { "ok" -> P.good; "low" -> P.bad; else -> col }.copy(alpha = if (cls == "dim") (if (i == cur) 0.6f else 0.3f) else if (cur < 0 || i == cur) 1f else 0.78f)
                val top = Y(v); val bot = Y(y0); val hh = max(0.5f, bot - top) * g
                drawRoundRect(bc, Offset(X(i.toFloat()) - bw / 2, bot - hh), Size(bw, hh), CornerRadius(min(bw / 2, 5.dp.toPx())))
            }
            if (c.line.size > 1) {
                val p = Path()
                if (from != null && shape != null && m < 1f) for (k in 0 until STEPS) {
                    val x = X(k / (STEPS - 1f) * (n - 1)); val y = T + (1f - (from[k] + (shape[k] - from[k]) * turn.value)) * (H - T - B)
                    if (k == 0) p.moveTo(x, y) else p.lineTo(x, y)
                } else curves.forEach { p.trace(it, ::X, ::Y) }
                val shown = if (draw.value >= 1f) p else Path().also { out -> val pm = PathMeasure(); pm.setPath(p, false); pm.getSegment(0f, pm.length * draw.value, out, true) }
                // One soft wash under a line on its own; a chart with bars or an interval has enough to read.
                if (c.bars.isEmpty() && c.ci.isEmpty() && curves.size == 1 && draw.value >= 1f) {
                    val under = Path().apply { addPath(p); lineTo(X(if (m < 1f) n - 1f else curves[0].x.last()), H - B); lineTo(X(if (m < 1f) 0f else curves[0].x.first()), H - B); close() }
                    drawPath(under, Brush.verticalGradient(listOf(col.copy(alpha = 0.13f), col.copy(alpha = 0f)), T, H - B))
                }
                drawPath(shown, col, style = Stroke(2.6.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
            }
            val r = (if (n > 60) 2f else 2.8f).dp.toPx()
            c.dots.forEach { (i, v, hollow) ->
                val g = ((draw.value * 1.6f) - i.toFloat() / n * 0.6f).coerceIn(0f, 1f) * m; if (g <= 0f) return@forEach
                val o = Offset(X(i.toFloat()), Y(v)); val rr = r * g * (if (i == cur) 1.5f else 1f)
                if (hollow) { drawCircle(P.bg2, rr, o); drawCircle(P.ink.copy(alpha = 0.7f), rr, o, style = Stroke(1.3.dp.toPx())) }
                else drawCircle(if (i == cur) col else P.ink.copy(alpha = if (c.line.isEmpty()) 0.55f else 0.4f), rr, o)
            }
            if (c.now && c.line.isNotEmpty() && draw.value >= 0.98f) {
                val (i, v) = c.line.last(); val o = Offset(X(i.toFloat()), Y(v))
                drawCircle(col.copy(alpha = 0.35f * (1f - pulse.value) * m), 4.5.dp.toPx() + 9.dp.toPx() * pulse.value, o)
                if (m >= 0.98f) { drawCircle(P.bg2, 6.5.dp.toPx(), o); drawCircle(col, 4.5.dp.toPx(), o) }
            }
            val xi = listOf(0, (n - 1) / 2, n - 1)
            xi.forEachIndexed { j, i ->
                val t = tm.measure(c.x.getOrNull(j) ?: "", lab); val x = X(i.toFloat())
                drawText(t, topLeft = Offset(when (j) { 0 -> x; 1 -> x - t.size.width / 2f; else -> x - t.size.width }.coerceIn(0f, W - t.size.width), H - t.size.height))
            }
            // The droplet, and over it the day's figure in the words of the line above the chart.
            val on = drop.value; val v = if (on > 0.01f) c.at(cx.value, curves) ?: c.at(cur.toFloat(), curves) else null
            if (v != null) {
                val o = Offset(X(cx.value), Y(v)); val rr = 7.dp.toPx() * on
                val t = tm.measure((c.read.getOrNull(cur) ?: "").let { it.substringAfter(" · ", it) }, TextStyle(color = if (P.dark) P.bg else Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold, fontFeatureSettings = "tnum"), maxLines = 1)
                val bwid = t.size.width + 18.dp.toPx(); val bh = t.size.height + 9.dp.toPx(); val bx = (o.x - bwid / 2).coerceIn(0f, max(0f, W - bwid))
                // It floats clear of the line beneath it.
                var high = o.y; for (k in 0..8) { val i = (bx + bwid * k / 8f - L) / (W - L - R) * (n - 1); c.at(i, curves)?.let { high = min(high, Y(it)) } }
                val by = (high - 14.dp.toPx() - bh).coerceAtLeast(-20.dp.toPx())
                val a = on.coerceIn(0f, 1f)
                scale(0.6f + 0.4f * on, o) {
                    val neck = 5.dp.toPx(); val nx = o.x.coerceIn(bx + bh / 2, bx + bwid - bh / 2)
                    drawPath(Path().apply {
                        moveTo(nx - neck, by + bh - 2f); quadraticTo(o.x - 1.dp.toPx(), by + bh + (o.y - by - bh) * 0.35f, o.x - 0.8.dp.toPx(), o.y - rr)
                        lineTo(o.x + 0.8.dp.toPx(), o.y - rr); quadraticTo(o.x + 1.dp.toPx(), by + bh + (o.y - by - bh) * 0.35f, nx + neck, by + bh - 2f); close()
                    }, col.copy(alpha = a))
                    drawRoundRect(col.copy(alpha = a), Offset(bx, by), Size(bwid, bh), CornerRadius(bh / 2)); drawText(t, topLeft = Offset(bx + 9.dp.toPx(), by + 4.5.dp.toPx()), alpha = a)
                }
                drawCircle(P.bg2, rr + 2.5.dp.toPx() * a, o); drawCircle(col, rr, o); drawCircle(Color.White.copy(alpha = 0.55f * a), rr * 0.28f, o - Offset(rr * 0.3f, rr * 0.35f))
            }
        }
    }
}

/** A chart in small, for a card: its band, its line or bars, and where it stands now. No axes; the card's words carry the figure. */
@Composable
internal fun MiniChart(c: ChartV, h: Dp, modifier: Modifier = Modifier) {
    val P = LocalPalette.current; val moving = LocalMotion.current; val fresh = LocalFresh.current; val col = P.named(c.c)
    val draw = remember { Animatable(if (moving && fresh) 0f else 1f) }
    LaunchedEffect(Unit) { draw.animateTo(1f, DRAW) }
    val curves = remember(c) { lines(c.line) }; val (y0, y1) = remember(c) { c.span() }
    Canvas(modifier.fillMaxWidth().height(h).seed()) {
        val e = 4.dp.toPx(); val n = c.n
        fun X(i: Float) = e + (if (n > 1) i / (n - 1) else 0.5f) * (size.width - 2 * e)
        fun Y(v: Float) = e + (1f - (v - y0) / (y1 - y0)) * (size.height - 2 * e)
        c.band?.let { (lo, hi) -> haze(Y(lo), Y(hi), 0f, size.width, P.good, if (P.dark) 0.20f else 0.17f) }
        val bw = max(2.dp.toPx(), size.width / n * 0.6f)
        c.bars.forEach { (i, v, cls) ->
            val hh = max(1f, size.height - Y(v)) * ((draw.value * 1.5f) - i.toFloat() / n * 0.5f).coerceIn(0f, 1f)
            drawRoundRect(when (cls) { "ok" -> P.good; "low" -> P.bad; else -> col }.copy(alpha = if (cls == "dim") 0.3f else 0.82f), Offset(bw * 0.1f + i.toFloat() / max(1, n - 1) * (size.width - bw * 1.2f), size.height - hh), Size(bw, hh), CornerRadius(min(bw / 2, 4.dp.toPx())))
        }
        c.goal?.let { g -> drawLine(P.soft.copy(alpha = 0.6f), Offset(0f, Y(g)), Offset(size.width, Y(g)), 1.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(3.dp.toPx(), 4.dp.toPx()))) }
        clipRect(right = size.width * draw.value) {
            if (c.line.size > 1) drawPath(Path().apply { curves.forEach { trace(it, ::X, ::Y) } }, col, style = Stroke(2.2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
            else c.dots.forEach { (i, v, _) -> drawCircle(col.copy(alpha = 0.7f), 2.dp.toPx(), Offset(X(i.toFloat()), Y(v))) }
        }
        if (draw.value > 0.98f && c.line.size > 1) c.line.last().let { (i, v) -> drawCircle(P.bg2, 4.5.dp.toPx(), Offset(X(i.toFloat()), Y(v))); drawCircle(col, 3.dp.toPx(), Offset(X(i.toFloat()), Y(v))) }
    }
}

/** A small line on its own (the weight on Today, a measure in the watch's list), each reading at its own place; [wash] fills under it. */
@Composable
internal fun Spark(pts: List<Pair<Float, Float>>, color: Color, modifier: Modifier, wash: Boolean = true) {
    if (pts.size < 2) { Spacer(modifier); return }
    val moving = LocalMotion.current; val fresh = LocalFresh.current
    val draw = remember { Animatable(if (moving && fresh) 0f else 1f) }
    LaunchedEffect(Unit) { draw.animateTo(1f, DRAW) }
    Canvas(modifier) {
        val lo = pts.minOf { it.second }; val hi = pts.maxOf { it.second }; val rng = (hi - lo).takeIf { it > 0f } ?: 1f; val e = 3.dp.toPx()
        val c = Curve(FloatArray(pts.size) { e + pts[it].first * (size.width - 2 * e) }, FloatArray(pts.size) { size.height - e - (pts[it].second - lo) / rng * (size.height - 2 * e) })
        val line = Path().apply { trace(c, { it }, { it }) }
        clipRect(right = size.width * draw.value) {
            if (wash) drawPath(Path().apply { addPath(line); lineTo(c.x.last(), size.height); lineTo(c.x.first(), size.height); close() }, Brush.verticalGradient(listOf(color.copy(alpha = 0.22f), color.copy(alpha = 0f))))
            drawPath(line, color, style = Stroke(2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
        }
        if (draw.value > 0.97f) drawCircle(color, 2.8.dp.toPx(), Offset(c.x.last(), c.y.last()))
    }
}

/** Each night as a bar from falling asleep to waking, against your usual times; touch or drag to read a night. */
@Composable
internal fun TimingChart(t: TimingV, h: Dp) {
    val P = LocalPalette.current; val feel = LocalFeel.current; val moving = LocalMotion.current; val fresh = LocalFresh.current
    val tm = rememberTextMeasurer()
    var cur by remember(t) { mutableIntStateOf(t.last.coerceIn(-1, t.n - 1)) }
    val cx = remember { Animatable(cur.coerceAtLeast(0).toFloat()) }
    LaunchedEffect(cur) { if (cur >= 0) { if (moving) cx.animateTo(cur.toFloat(), Springs.track()) else cx.snapTo(cur.toFloat()) } }
    val draw = remember { Animatable(if (moving && fresh) 0f else 1f) }
    LaunchedEffect(Unit) { draw.animateTo(1f, DRAW) }
    val lab = TextStyle(color = P.faint, fontSize = 10.sp, fontFeatureSettings = "tnum")
    val L = with(LocalDensity.current) { 38.dp.toPx() }
    val R = with(LocalDensity.current) { 6.dp.toPx() }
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
