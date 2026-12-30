package app.health

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.roundToInt

// ---------- charts for pages the shell reads: a session's heart rate, and the long run's measures ----------

/** A session's heart rate: a value every [step] seconds (0 where the strap lost you), the zone edges and their names. */
class TraceV(val v: List<Float>, val step: Int, val z: List<Float>, val n: List<String>, val vt: Float)

private fun zoneOf(t: TraceV, v: Float) = t.z.count { v >= it }

/** Heart rate through a session over its zones, coloured by the zone it is in. A finger on it reads that moment. */
@Composable
internal fun TraceChart(t: TraceV) {
    val P = LocalPalette.current; val feel = LocalFeel.current; val moving = LocalMotion.current; val tm = rememberTextMeasurer()
    val ok = remember(t) { t.v.filter { it > 0f }.sorted() }; if (ok.size < 4) return
    val cols = listOf(P.move, P.mid, P.heart)
    // The scale leaves out a stray reading or two at the bottom, so they cannot squash the session.
    val lo = ok[(ok.size * 0.02f).toInt()] - 6f; val hi = ok.last() + 6f; val top = t.v.indexOf(ok.last())
    var cur by remember(t) { mutableIntStateOf(top) }
    val draw = remember(t) { Animatable(if (moving) 0f else 1f) }
    LaunchedEffect(draw) { draw.animateTo(1f, tween(1100, easing = FastOutSlowInEasing)) }
    var w by remember { mutableFloatStateOf(1f) }
    val at = cur.coerceIn(0, t.v.lastIndex); val s = at * t.step; val v = t.v[at]
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.Bottom) {
            Txt(if (v > 0f) "${v.roundToInt()}" else "–", 30.sp, if (v > 0f && t.z.isNotEmpty()) cols[zoneOf(t, v).coerceAtMost(2)] else P.ink, FontWeight.Bold, tnum = true)
            Txt(" bpm", 14.sp, P.soft, FontWeight.SemiBold, Modifier.padding(bottom = 5.dp).weight(1f))
            Txt("${if (cur == top) "Highest 5 s, at" else "At"} ${s / 60}:${"%02d".format(s % 60)}${if (v > 0f && t.z.isNotEmpty()) " · ${t.n.getOrElse(zoneOf(t, v)) { "" }}" else ""}", 13.sp, P.soft, FontWeight.Medium, Modifier.padding(bottom = 5.dp), tnum = true)
        }
        Canvas(Modifier.fillMaxWidth().height(170.dp).semantics { contentDescription = "Heart rate through the session, peak ${ok.last().roundToInt()}" }
            .scrub(t.v.size, { 0f }, { w }) { i -> if (i != cur) { cur = i; feel("detent") } }) {
            w = size.width; val H = size.height - 18.dp.toPx(); val n = t.v.size
            fun X(i: Int) = i / (n - 1f) * size.width
            fun Y(x: Float) = H - (x.coerceIn(lo, hi) - lo) / (hi - lo) * H
            val edges = listOf(lo) + t.z.filter { it > lo && it < hi } + hi; val base = t.z.count { it <= lo }
            val line = Path(); val fill = Path(); var pen = false; var x0 = 0f; var xl = 0f
            t.v.forEachIndexed { i, q ->
                if (q <= 0f) { if (pen) { fill.lineTo(xl, H); fill.lineTo(x0, H); fill.close() }; pen = false; return@forEachIndexed }
                xl = X(i); if (!pen) { line.moveTo(xl, Y(q)); fill.moveTo(xl, Y(q)); x0 = xl } else { line.lineTo(xl, Y(q)); fill.lineTo(xl, Y(q)) }; pen = true
            }
            if (pen) { fill.lineTo(xl, H); fill.lineTo(x0, H); fill.close() }
            // One line, cut at each zone's edge and drawn in that zone's colour.
            for (k in 0 until edges.size - 1) {
                val c = if (t.z.isEmpty()) P.heart else cols[(base + k).coerceAtMost(2)]
                val yt = Y(edges[k + 1]) - (if (k == edges.size - 2) 6f else 0f); val yb = Y(edges[k]) + (if (k == 0) 6f else 0f)
                clipRect(0f, yt, size.width * draw.value, yb) {
                    drawPath(fill, Brush.verticalGradient(listOf(c.copy(alpha = 0.30f), c.copy(alpha = 0.10f)), yt, yb))
                    drawPath(line, c, style = Stroke(2.6.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
                }
                if (k > 0) {
                    drawLine(P.line, Offset(0f, yb), Offset(size.width, yb), 1.dp.toPx())
                    val l = tm.measure("${edges[k].roundToInt()}", TextStyle(color = P.soft, fontSize = 10.sp)); drawText(l, topLeft = Offset(size.width - l.size.width, yb - l.size.height))
                }
            }
            if (t.vt > lo && t.vt < hi) drawLine(P.ink2, Offset(0f, Y(t.vt)), Offset(size.width, Y(t.vt)), 1.5.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(4.dp.toPx(), 4.dp.toPx())))
            drawLine(P.ink.copy(alpha = 0.25f), Offset(X(at), 0f), Offset(X(at), H), 1.5.dp.toPx())
            if (v > 0f) { drawCircle(P.bg2, 7.dp.toPx(), Offset(X(at), Y(v))); drawCircle(if (t.z.isEmpty()) P.heart else cols[zoneOf(t, v).coerceAtMost(2)], 5.dp.toPx(), Offset(X(at), Y(v))) }
            val st = TextStyle(color = P.soft, fontSize = 10.5.sp); val e = tm.measure("${(n * t.step / 60f).roundToInt()} min", st)
            drawText(tm.measure("Start", st), topLeft = Offset(0f, H + 4.dp.toPx())); drawText(e, topLeft = Offset(size.width - e.size.width, H + 4.dp.toPx()))
        }
    }
}

class MarkV(val l: String, val v: String, val u: String, val ic: String, val c: String, val st: Int, val s: String, val at: Float?, val sc: List<Pair<Float, String>>, val i: Int)

/** The long run's measures: each on its own scale, worst to best, with a bead where you are. A tap opens what it means. */
@Composable
internal fun Marks(o: List<MarkV>, tap: (Int) -> Unit) {
    var open by rememberSaveable { mutableIntStateOf(-1) }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) { o.forEachIndexed { n, m -> MarkRow(m, n, open == n, { open = if (open == n) -1 else n }) { tap(m.i) } } }
}

@Composable
private fun MarkRow(m: MarkV, n: Int, open: Boolean, toggle: () -> Unit, why: () -> Unit) {
    val P = LocalPalette.current; val moving = LocalMotion.current
    val tone = when (m.st) { 2 -> P.good; 1 -> P.mid; 0 -> P.bad; else -> P.faint }
    val slide = remember(m.at) { Animatable(if (moving) 0f else 1f) }
    LaunchedEffect(slide) { slide.animateTo(1f, tween(700 + 70 * n, easing = FastOutSlowInEasing)) }
    val spin by animateFloatAsState(if (open) 90f else 0f, label = "open")
    Column(Modifier.fillMaxWidth()) {
        Column(Modifier.fillMaxWidth().squish("${m.l}, ${m.v} ${m.u}", sink = 0.98f, tilt = 0f, onClick = toggle).padding(vertical = 8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Chip(m.ic, P.named(m.c), size = 34.dp)
                Txt(m.l, 15.sp, P.ink, FontWeight.SemiBold, Modifier.weight(1f).padding(horizontal = 10.dp), lines = 2)
                Column(horizontalAlignment = Alignment.End) {
                    Txt(m.v.ifEmpty { "–" }, 19.sp, P.ink, FontWeight.Bold, tnum = true)
                    if (m.u.isNotEmpty()) Txt(m.u, 11.sp, P.soft, lines = 1)
                }
                Icon("fwd", P.faint, 14.dp, modifier = Modifier.padding(start = 8.dp).rotate(spin))
            }
            if (m.at != null && m.sc.size > 1) Canvas(Modifier.fillMaxWidth().padding(top = 9.dp).height(14.dp)) {
                // Every band the same width, from the worst on the left (sleep can also be too long, past the best).
                val k = m.sc.size - 1; val gap = 3.dp.toPx(); val bw = (size.width - gap * (k - 1)) / k; val h = 6.dp.toPx(); val y = (size.height - h) / 2
                var x = 0f
                for (j in 0 until k) {
                    val a = m.sc[j].first; val b = m.sc[j + 1].first
                    drawRoundRect(P.named(m.sc[j].second).copy(alpha = 0.30f), Offset(j * (bw + gap), y), Size(bw, h), CornerRadius(h / 2))
                    val f = (m.at - a) / (b - a); if (f >= 0f && (f < 1f || j == k - 1)) x = j * (bw + gap) + bw * f.coerceIn(0f, 1f)
                }
                x = (x * slide.value).coerceIn(size.height / 2, size.width - size.height / 2)
                drawCircle(P.bg2, size.height / 2, Offset(x, size.height / 2)); drawCircle(tone, size.height / 2 - 2.5.dp.toPx(), Offset(x, size.height / 2))
            }
        }
        AnimatedVisibility(open || m.v.isEmpty()) {
            Column(Modifier.padding(bottom = 8.dp)) {
                Txt(m.s, 13.5.sp, P.ink2)
                Txt("Why it matters", 13.sp, P.accent, FontWeight.SemiBold, Modifier.squish("Why ${m.l} matters", onClick = why).padding(vertical = 10.dp))
            }
        }
    }
}
