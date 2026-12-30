package app.health

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.pow
import kotlin.math.sin

// ---------- Bean, the shape shifter: one soft body that every breathing screen draws, bent by the breath it follows ----------

/** Seconds for motion, within the hour: a float cannot hold a whole clock and still move smoothly. */
private fun secs(now: Long) = (now % 3_600_000L) / 1000f
/** Two colours a breath moves between, close enough to mix cleanly: empty, then full. */
private fun tones(P: Palette, pat: String) = when (pat) { "long" -> P.sleep to P.pro; "sigh" -> P.sleep to P.heart; "box" -> P.pro to P.move; "sit" -> P.move to P.good; else -> P.pro to P.sleep }

/** How Bean is bent: petals ([lobes] of them, [petal] deep), how square, how melted, and a slow turn of its edge. */
class BeanShape(val lobes: Int = 3, val petal: Float = 0.03f, val square: Float = 0f, val melt: Float = 0f, val turn: Float = 0f)

/** The shape of a way of breathing at a point in its breath: a rippling bubble, a puddle that melts as you let go, a
 *  flower that opens, a box that squares off while you hold, or a slow drift between them when you only sit. */
internal fun beanShape(pat: String, b: Breath?, now: Long): BeanShape {
    val t = secs(now); val s = b?.size ?: 0.5f
    return when (pat) {
        "long" -> BeanShape(3, 0.02f + 0.02f * s, melt = 1f - s, turn = t * 0.25f)
        "sigh" -> BeanShape(6, 0.015f + 0.15f * s * s, turn = t * 0.12f)
        "box" -> BeanShape(4, 0.01f, square = when (b?.name) { "in" -> b.p * b.p; "hold" -> 1f; "out" -> 1f - b.p; else -> 0f })
        "sit" -> { val w = 0.5f + 0.5f * sin(t * 0.21f); BeanShape(5, 0.02f + 0.07f * w, square = 0.35f * (1f - w), melt = 0.25f + 0.25f * sin(t * 0.13f), turn = t * 0.1f) }
        else -> BeanShape(3, 0.03f + 0.02f * s, turn = t * 0.4f)
    }
}

internal fun beanPath(c: Offset, r: Float, s: BeanShape, poke: Float = 0f, t: Float = 0f): Path {
    val p = Path()
    for (i in 0 until 96) {
        val a = (2 * PI * i / 96).toFloat(); val ca = cos(a); val sa = sin(a)
        val sq = 0.92f / (abs(ca).pow(5) + abs(sa).pow(5)).pow(0.2f)
        val rr = r * (1f + (sq - 1f) * s.square) * (1f + s.petal * cos(s.lobes * a + s.turn) + poke * 0.07f * sin(5 * a + t * 14f))
        // Melted, it is wider, lower, and flat where it rests.
        val x = c.x + rr * ca * (1f + 0.26f * s.melt)
        val y = c.y + rr * sa * (1f - 0.24f * s.melt) * (if (sa > 0) 1f - 0.18f * s.melt else 1f) + r * 0.16f * s.melt
        if (i == 0) p.moveTo(x, y) else p.lineTo(x, y)
    }
    p.close(); return p
}

/** Bean's body and face. [open] is the eyes (0 is shut, a soft arc), [smile] the mouth, [oh] a mouth letting air go. */
internal fun DrawScope.bean(P: Palette, col: Color, c: Offset, r: Float, s: BeanShape, open: Float, smile: Float, oh: Float = 0f, poke: Float = 0f, t: Float = 0f) {
    val body = beanPath(c, r, s, poke, t)
    drawPath(body, Brush.radialGradient(listOf(lerp(col, Color.White, 0.42f), col, lerp(col, Color.Black, 0.10f)), Offset(c.x - r * 0.35f, c.y - r * 0.45f), r * 1.9f))
    // The two glints that make it a bubble.
    val gy = c.y - r * (0.52f - 0.22f * s.melt)
    drawOval(Color.White.copy(alpha = 0.42f), Offset(c.x - r * 0.62f, gy - r * 0.12f), Size(r * 0.34f, r * 0.2f))
    drawCircle(Color.White.copy(alpha = 0.35f), r * 0.05f, Offset(c.x - r * 0.2f, gy - r * 0.12f))
    val ink = Color(0xFF1E2430); val fy = c.y + r * 0.14f * s.melt
    for (k in listOf(-1f, 1f)) {
        val x = c.x + k * r * 0.32f; val y = fy - r * 0.06f
        if (open > 0.25f) { val h = r * 0.24f * open; drawOval(ink, Offset(x - r * 0.075f, y - h / 2), Size(r * 0.15f, h)); drawCircle(Color.White, r * 0.028f, Offset(x - r * 0.02f, y - h * 0.22f)) }
        else drawPath(Path().apply { moveTo(x - r * 0.12f, y); quadraticBezierTo(x, y + r * 0.1f, x + r * 0.12f, y) }, ink, style = Stroke(r * 0.045f, cap = StrokeCap.Round))
        drawCircle(Color(0xFFFF7A8A).copy(alpha = 0.32f), r * 0.1f, Offset(c.x + k * r * 0.54f, fy + r * 0.13f))
    }
    val my = fy + r * 0.2f
    if (oh > 0.05f) drawOval(ink, Offset(c.x - r * 0.06f * (0.6f + oh), my - r * 0.03f), Size(r * 0.12f * (0.6f + oh), r * 0.15f * oh))
    else drawPath(Path().apply { moveTo(c.x - r * 0.15f, my); quadraticBezierTo(c.x, my + r * 0.18f * smile, c.x + r * 0.15f, my) }, ink, style = Stroke(r * 0.05f, cap = StrokeCap.Round))
}

internal fun DrawScope.bubble(c: Color, r: Float, o: Offset, alpha: Float) {
    if (alpha <= 0f) return
    drawCircle(Brush.radialGradient(listOf(c.copy(alpha = 0.08f * alpha), c.copy(alpha = 0.5f * alpha)), o, r.coerceAtLeast(0.1f)), r, o)
    drawCircle(Color.White.copy(alpha = 0.6f * alpha), r * 0.22f, Offset(o.x - r * 0.35f, o.y - r * 0.38f))
}

/**
 * The breathing guide. Bean fills as you breathe in and empties as you breathe out, taking the shape of the way you
 * chose; its bubbles are drawn in and let go with it. The ring round it is one whole breath, each part as long as it
 * lasts, with a bead where you are, so the next change is never a surprise. Poke Bean and it wobbles.
 */
@Composable
internal fun BeanGuide(o: OrbData) {
    val P = LocalPalette.current; val moving = LocalMotion.current; val feel = LocalFeel.current; val scope = rememberCoroutineScope()
    val now by liveClock()
    val poke = remember { Animatable(0f) }
    val b = breathAt(now, o.ph, o.cyc, o.t0); val sit = o.pat == "sit"
    val size = b?.size ?: 0.5f
    val (cool, warm) = tones(P, o.pat)
    val tint = lerp(cool, warm, size)
    val prog = if (o.run && o.r0 > 0 && o.rs > 0f) ((now - o.r0) / 1000f / o.rs).coerceIn(0f, 1f) else -1f
    val cue = b?.let { o.cue[it.name] } ?: ""
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
        Canvas(Modifier.fillMaxWidth().height(if (o.run) 360.dp else 300.dp).semantics { contentDescription = cue.ifEmpty { "Bean, breathing" } }
            .pointerInput(moving) { detectTapGestures { feel("ok"); if (moving) scope.launch { poke.snapTo(1f); poke.animateTo(0f, tween(1100)) } } }) {
            val c = center; val ring = this.size.minDimension / 2f - 10.dp.toPx(); val R = ring * 0.74f; val t = secs(now)
            // Air: a wash of the breath's colour behind everything.
            drawCircle(Brush.radialGradient(listOf(tint.copy(alpha = 0.30f), tint.copy(alpha = 0.10f), Color.Transparent), c, ring * 1.05f), ring * 1.05f, c)
            if (!sit && o.cyc > 0f) {
                var a0 = -90f; val gap = 5f; var x = (((now - o.t0) / 1000.0) % o.cyc).toFloat().let { if (it < 0) it + o.cyc else it }
                o.ph.forEach { (n, s) ->
                    val sw = 360f * s / o.cyc; val f = (x / s).coerceIn(0f, 1f); x -= s
                    val pc = when (n) { "in", "top" -> warm; "out" -> cool; else -> P.soft }
                    val tl = Offset(c.x - ring, c.y - ring); val sz = Size(ring * 2, ring * 2); val st = Stroke(5.dp.toPx(), cap = StrokeCap.Round)
                    drawArc(pc.copy(alpha = 0.18f), a0 + gap / 2, sw - gap, false, tl, sz, style = st)
                    if (f > 0f && f < 1f) {
                        drawArc(pc, a0 + gap / 2, (sw - gap) * f, false, tl, sz, style = st)
                        val e = (a0 + gap / 2 + (sw - gap) * f) * PI.toFloat() / 180f; val bo = Offset(c.x + cos(e) * ring, c.y + sin(e) * ring)
                        drawCircle(pc.copy(alpha = 0.28f), 11.dp.toPx(), bo); drawCircle(P.bg2, 7.dp.toPx(), bo); drawCircle(pc, 4.5.dp.toPx(), bo)
                    }
                    a0 += sw
                }
            }
            // The same shape a moment ago, larger and fainter: the breath's echo.
            for (k in 3 downTo 1) {
                val e = breathAt(now - 170L * k, o.ph, o.cyc, o.t0); val es = e?.size ?: 0.5f
                drawPath(beanPath(c, R * (0.42f + 0.58f * es) * (1f + 0.09f * k), beanShape(o.pat, e, now - 170L * k)), tint.copy(alpha = 0.15f - 0.035f * k))
            }
            // Bubbles, pulled in as Bean fills and let go as it empties, each a little behind the last.
            for (k in 0 until 16) {
                val e = breathAt(now - 60L * k, o.ph, o.cyc, o.t0)?.size ?: 0.5f
                val a = k * 2.399f + t * (0.05f + 0.012f * (k % 4)); val far = 1.30f - 0.38f * e + 0.09f * sin(t * 0.5f + k)
                bubble(if (k % 3 == 0) warm else cool, (3f + k % 5 * 1.7f).dp.toPx(), Offset(c.x + cos(a) * R * far, c.y + sin(a) * R * far), 0.45f + 0.4f * e)
            }
            val r = R * (0.42f + 0.58f * size); val out = b?.name == "out"
            bean(P, lerp(cool, warm, 0.15f + 0.75f * size), c, r, beanShape(o.pat, b, now), if (sit || out || b?.name == "hold2") 0f else 1f, 0.9f,
                if (out && b != null) sin(PI.toFloat() * b.p) else 0f, poke.value, t)
            // With the strap on, a small heart beats in time with yours.
            if (o.rr > 0f && o.nb > 0) {
                val since = (now - o.nb).let { ((it % o.rr.toLong()) + o.rr.toLong()) % o.rr.toLong() }; val k = 1f + 0.3f * exp(-since / 140f)
                val hs = r * 0.2f * k; translate(c.x - hs / 2, c.y + r * 0.52f - hs / 2) { drawPath(heartPath(Size(hs, hs)), Color.White.copy(alpha = 0.85f)) }
            }
        }
        Txt(if (sit || b == null) cue.ifEmpty { o.idle } else cue, 26.sp, P.ink, FontWeight.Bold, Modifier.padding(top = 6.dp).semantics { if (o.run) liveRegion = LiveRegionMode.Polite })
        if (!sit && b != null) Txt("${ceil(b.left.toDouble()).toInt().coerceAtLeast(1)}", 17.sp, P.soft, FontWeight.SemiBold, tnum = true)
        if (prog >= 0f) Canvas(Modifier.padding(top = 14.dp).width(180.dp).height(5.dp)) {
            val y = this.size.height / 2; val w = this.size.height
            drawLine(P.line, Offset(y, y), Offset(this.size.width - y, y), w, StrokeCap.Round)
            if (prog > 0.01f) drawLine(tint, Offset(y, y), Offset(y + (this.size.width - 2 * y) * prog, y), w, StrokeCap.Round)
        }
    }
}

class PatV(val l: String, val s: String, val k: String, val on: Boolean, val i: Int, val ph: List<Pair<String, Float>>)

/** The ways to breathe, side by side: Bean in the shape of each, breathing it. */
@Composable
internal fun PatRow(o: List<PatV>, tap: (Int) -> Unit) {
    val P = LocalPalette.current; val now by liveClock()
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState(with(androidx.compose.ui.platform.LocalDensity.current) { 142.dp.roundToPx() } * (o.indexOfFirst { it.on } - 1).coerceAtLeast(0))), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        o.forEach { x ->
            val cyc = x.ph.sumOf { it.second.toDouble() }.toFloat(); val sh = RoundedCornerShape(20.dp)
            Column(Modifier.width(132.dp).semantics { selected = x.on }.squish("${x.l}. ${x.s}", sink = 0.94f) { tap(x.i) }.background(P.bg2, sh)
                .then(if (x.on) Modifier.background(P.accent.copy(alpha = 0.10f), sh).border(2.dp, P.accent, sh) else Modifier.border(1.dp, P.line, sh)).padding(12.dp)) {
                Canvas(Modifier.size(58.dp)) {
                    val b = breathAt(now, x.ph, cyc, 0L); val s = b?.size ?: 0.7f
                    val (c0, c1) = tones(P, x.k); bean(P, lerp(c0, c1, 0.15f + 0.75f * s), center, this.size.minDimension * (0.24f + 0.17f * s), beanShape(x.k, b, now), if (b?.name == "out" || x.k == "sit") 0f else 1f, 0.8f)
                }
                Txt(x.l, 14.5.sp, P.ink, FontWeight.SemiBold, Modifier.padding(top = 8.dp).heightIn(min = 38.dp), lines = 2)
                Txt(x.s, 12.sp, P.soft, lines = 1)
            }
        }
    }
}

/** The last seven days as bubbles: a filled one for each day you practised, today's waiting. None is ever taken away. */
@Composable
internal fun WeekBubbles(o: List<Pair<String, Boolean>>) {
    val P = LocalPalette.current; val moving = LocalMotion.current
    val pop = remember(o.count { it.second }) { Animatable(if (moving) 0f else 1f) }
    LaunchedEffect(pop) { pop.animateTo(1f, tween(900, easing = LinearEasing)) }
    Row(Modifier.fillMaxWidth().semantics { contentDescription = "Practised ${o.count { it.second }} of the last 7 days" }, horizontalArrangement = Arrangement.SpaceBetween) {
        o.forEachIndexed { n, (l, on) ->
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Canvas(Modifier.size(34.dp)) {
                    val R = size.minDimension / 2; val f = ((pop.value * 1.8f) - n * 0.12f).coerceIn(0f, 1f); val k = f + 0.28f * sin(f * PI.toFloat())
                    if (on) { drawCircle(Brush.radialGradient(listOf(lerp(P.pro, Color.White, 0.5f), P.pro), Offset(R * 0.7f, R * 0.6f), R * 1.6f), R * 0.88f * k.coerceIn(0.01f, 1.13f)); drawCircle(Color.White.copy(alpha = 0.6f * f), R * 0.16f, Offset(R * 0.66f, R * 0.62f)) }
                    else drawCircle(if (n == o.lastIndex) P.pro.copy(alpha = 0.6f) else P.line, R * 0.84f, style = Stroke(if (n == o.lastIndex) 2.dp.toPx() else 1.5.dp.toPx()))
                }
                Txt(l, 11.sp, if (n == o.lastIndex) P.ink else P.soft, if (n == o.lastIndex) FontWeight.Bold else FontWeight.Medium)
            }
        }
    }
}

/** How you feel after, answered with a face: Bean bristling, as it was, or melted. The one you pick lets its bubbles go. */
@Composable
internal fun FeltRow(o: List<PgOpt>, tap: (Int) -> Unit) {
    val P = LocalPalette.current; val moving = LocalMotion.current; val picked = o.indexOfFirst { it.on }; val was = remember { picked }
    val burst = remember(picked) { Animatable(if (moving && picked >= 0 && picked != was) 0f else 1f) }
    LaunchedEffect(burst) { burst.animateTo(1f, tween(1200, easing = LinearEasing)) }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        o.forEachIndexed { n, x ->
            val sh = RoundedCornerShape(20.dp); val c = listOf(P.heart, P.accent, P.good)[n.coerceIn(0, 2)]
            Column(Modifier.weight(1f).semantics { selected = x.on }.squish(x.l, sink = 0.93f) { tap(x.i) }.background(if (x.on) c.copy(alpha = 0.14f) else P.bg3, sh).padding(vertical = 12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Canvas(Modifier.size(56.dp)) {
                    val R = size.minDimension
                    if (n == picked && burst.value < 1f) for (k in 0 until 12) { val a = k * 0.5236f; val d = R * (0.35f + 0.6f * burst.value); bubble(c, (3f + k % 3 * 2f).dp.toPx(), Offset(center.x + cos(a) * d, center.y + sin(a) * d - R * 0.25f * burst.value), 1f - burst.value) }
                    bean(P, c, center, R * 0.36f, when (n) { 0 -> BeanShape(9, 0.09f); 1 -> BeanShape(3, 0.03f); else -> BeanShape(3, 0.02f, melt = 0.8f) }, if (n == 2) 0f else 1f, listOf(-0.5f, 0.1f, 1f)[n.coerceIn(0, 2)])
                }
                Txt(x.l, 13.5.sp, P.ink, FontWeight.SemiBold, Modifier.padding(top = 6.dp), lines = 1)
            }
        }
    }
}

/** Bean saying something on a page: a petal for each thing logged on most days, bobbing gently; a tap makes it giggle. */
@Composable
internal fun BeanSays(l: String, s: String, n: Int) {
    val P = LocalPalette.current; val moving = LocalMotion.current; val feel = LocalFeel.current; val scope = rememberCoroutineScope()
    val now by liveClock(); val poke = remember { Animatable(0f) }
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Canvas(Modifier.size(96.dp).semantics { contentDescription = "Bean" }.pointerInput(moving) { detectTapGestures { feel("ok"); if (moving) scope.launch { poke.snapTo(1f); poke.animateTo(0f, tween(1100)) } } }) {
            val t = if (moving) secs(now) else 0f
            bean(P, P.accent, center.copy(y = center.y + 2.dp.toPx() * sin(t * 1.6f)), size.minDimension * 0.38f, BeanShape(n.coerceIn(3, 6), 0.02f + 0.02f * n, turn = t * 0.2f), if (moving && t % 4.2f < 0.14f) 0f else 1f, 1f, poke = poke.value, t = t)
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) { Txt(l, 16.sp, P.ink, FontWeight.SemiBold); if (s.isNotBlank()) { Spacer(Modifier.height(4.dp)); Txt(s, 13.5.sp, P.good) } }
    }
}
