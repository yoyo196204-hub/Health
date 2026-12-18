package app.health

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.background
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt

/**
 * The beat explorer on a recording (beats.js): every beat of it, drawn and moved here. One finger reads a beat, two
 * pinch and slide the window, the strip underneath moves it, a double tap shows the whole recording, and in Select a
 * finger drags out a stretch. Where it ends up goes back to the page (NEV.act bxset), which works out the numbers.
 */
class BxSpec(val f: FloatArray, val p: FloatArray, val lf: Boolean, val pk: Float, val cap: String)

class BxData(
    val k: String, val dur: Double, val t0: Long, val from: String,
    val T: DoubleArray, val rr: FloatArray, val inc: BooleanArray, val fix: IntArray, val src: IntArray,
    val RT: DoubleArray, val raw: FloatArray, val roll: FloatArray, val runs: List<IntArray>,
    val marks: List<Pair<Double, String>>, val ex: List<Pair<Double, Double>>, val trim: Pair<Double, Double>?, val gaps: List<Pair<Double, Double>>,
    val ov: Map<String, String>, val fw: Map<Int, String>, val bands: List<Triple<String, Pair<Float, Float>, String>>,
    val v: Pair<Double, Double>, val cur: Int, val sel: Pair<Double, Double>?, val mode: String, val unit: String, val rawOn: Boolean, val rev: Int,
    val win: Triple<Float, Float, Float>?, val sp: BxSpec?, val spMsg: String,
) {
    val id get() = k.substringBefore('@')
    val n get() = rr.size
    fun mid(i: Int) = T[i] - rr[i] / 2000.0
    /** Two beats in a row, with no gap between them. */
    fun cont(i: Int) = i > 0 && abs(T[i] - rr[i] / 1000.0 - T[i - 1]) < 0.25
}

private fun JSONArray?.dbl(): DoubleArray = if (this == null) DoubleArray(0) else DoubleArray(length()) { optDouble(it, 0.0) }
private fun JSONArray?.flt(): FloatArray = if (this == null) FloatArray(0) else FloatArray(length()) { optDouble(it, 0.0).toFloat() }
private fun JSONArray?.spans(): List<Pair<Double, Double>> = if (this == null) emptyList() else
    (0 until length()).mapNotNull { j -> optJSONArray(j)?.let { it.optDouble(0) to it.optDouble(1) } }.filter { it.first.isFinite() && it.second.isFinite() }

fun bxOf(b: JSONObject): BxData? = runCatching {
    val T = b.optJSONArray("T").dbl(); val rr = b.optJSONArray("rr").flt()
    val n = rr.size
    if (n < 20 || T.size != n) return null
    val inc = b.optString("inc").let { s -> BooleanArray(n) { s.getOrNull(it) == '1' } }
    val fix = b.optString("fix").let { s -> IntArray(n) { (s.getOrNull(it) ?: '0') - '0' } }
    val src = b.optJSONArray("src").let { a -> IntArray(n) { a?.optInt(it, it) ?: it } }
    val RT = b.optJSONArray("RT").dbl(); val raw = b.optJSONArray("raw").flt()
    val ov = b.optJSONObject("ov")?.let { o -> o.keys().asSequence().associateWith { o.optString(it) } } ?: emptyMap()
    val fw = b.optJSONObject("fw")?.let { o -> o.keys().asSequence().mapNotNull { k -> k.toIntOrNull()?.let { it to o.optString(k) } }.toMap() } ?: emptyMap()
    val v = b.optJSONArray("v")
    val sel = b.optJSONArray("sel")?.let { it.optDouble(0) to it.optDouble(1) }
    val w = b.optJSONObject("win")?.let { Triple(it.optDouble("rr").toFloat(), it.optDouble("sd1").toFloat(), it.optDouble("sd2").toFloat()) }
    val sp = b.optJSONObject("sp")?.let { BxSpec(it.optJSONArray("f").flt(), it.optJSONArray("p").flt(), it.optBoolean("lf"), it.optDouble("pk", 0.0).toFloat(), it.optString("cap")) }
    BxData(
        b.optString("k"), b.optDouble("dur", T.last()), b.optLong("t0"), b.optString("from"), T, rr, inc, fix, src,
        if (RT.size == raw.size) RT else DoubleArray(0), if (RT.size == raw.size) raw else FloatArray(0), b.optJSONArray("roll").flt().let { if (it.size == n) it else FloatArray(n) { -1f } },
        b.optJSONArray("runs").let { a -> if (a == null) emptyList() else (0 until a.length()).mapNotNull { j -> a.optJSONArray(j)?.let { intArrayOf(it.optInt(0).coerceIn(0, n), it.optInt(1).coerceIn(0, n)) } } },
        b.optJSONArray("marks").let { a -> if (a == null) emptyList() else (0 until a.length()).mapNotNull { j -> a.optJSONArray(j)?.let { it.optDouble(0) to it.optString(1) } } },
        b.optJSONArray("ex").spans(), b.optJSONArray("trim")?.let { it.optDouble(0) to it.optDouble(1) }, b.optJSONArray("gaps").spans(),
        ov, fw,
        b.optJSONArray("bands").let { a -> if (a == null) emptyList() else (0 until a.length()).mapNotNull { j -> a.optJSONArray(j)?.let { Triple(it.optString(0), it.optDouble(1).toFloat() to it.optDouble(2).toFloat(), it.optString(3)) } } },
        (v?.optDouble(0) ?: 0.0) to (v?.optDouble(1) ?: T.last()), b.optInt("cur", -1), sel, b.optString("mode", "read"), b.optString("unit", "hr"),
        b.optBoolean("rawOn"), b.optInt("rev"), w, sp, b.optString("spMsg"),
    )
}.getOrNull()

/** Where the window, the beat and the selection stand: the shell's own while a finger moves them. */
class BxView {
    var k by mutableStateOf("")
    var rev = -1
    var v0 by mutableStateOf(0.0)
    var v1 by mutableStateOf(1.0)
    var cur by mutableStateOf(-1)
    var sel by mutableStateOf<Pair<Double, Double>?>(null)
    var lastTap = 0L
    var selAt = 0.0
}

private object BxViews { val m = HashMap<String, BxView>(); fun of(id: String) = m.getOrPut(id) { BxView() } }

private fun lowerBound(a: DoubleArray, v: Double): Int { var lo = 0; var hi = a.size; while (lo < hi) { val m = (lo + hi) ushr 1; if (a[m] < v) lo = m + 1 else hi = m }; return lo }

private fun BxView.set(d: BxData, a0: Double, b0: Double) {
    val w = (b0 - a0).coerceIn(min(5.0, d.dur), d.dur)
    var a = a0; var b = a0 + w
    if (a < 0) { a = 0.0; b = w }
    if (b > d.dur) { b = d.dur; a = d.dur - w }
    v0 = a; v1 = b
}

private fun BxView.near(d: BxData, t: Double): Int {
    val i = lowerBound(d.T, t)
    return listOf(i - 1, i, i + 1).filter { it in 0 until d.n }.minByOrNull { abs(d.mid(it) - t) } ?: -1
}

private fun clockS(s: Double): String { val x = max(0, s.roundToInt()); return "${x / 60}:${(x % 60).toString().padStart(2, '0')}" }
private fun clockMs(s: Double): String { val a = abs(s); val m = floor(a / 60).toInt(); val r = a - m * 60; return "${if (s < 0) "−" else ""}$m:${String.format(java.util.Locale.US, "%06.3f", r)}" }
private fun one(v: Double): String { val r = (v * 10).roundToInt() / 10.0; return if (r == floor(r)) r.toInt().toString() else r.toString() }
private fun ticks(a: Double, b: Double, n: Int): List<Double> {
    val raw = (b - a) / n; if (!(raw > 0)) return emptyList()
    val p = 10.0.pow(floor(log10(raw)))
    val st = listOf(1.0, 2.0, 5.0, 10.0).map { it * p }.firstOrNull { it >= raw } ?: (p * 10)
    val out = mutableListOf<Double>(); var v = kotlin.math.ceil(a / st) * st
    while (v <= b + 1e-9 && out.size < 40) { out.add(v); v += st }
    return out
}

private val GLIDE = CubicBezierEasing(0.215f, 0.61f, 0.355f, 1f)

@Composable
fun BxExplorer(d: BxData, go: (Go) -> Unit) {
    val P = LocalPalette.current
    val motion = LocalMotion.current
    val vw = remember(d.id) { BxViews.of(d.id) }
    val scope = rememberCoroutineScope()
    val haptic = LocalHapticFeedback.current
    val glide = remember(d.id) { Animatable(0f) }
    fun send() = go(Go.act("bxset", "k" to d.k, "a" to "%.3f".format(java.util.Locale.US, vw.v0), "b" to "%.3f".format(java.util.Locale.US, vw.v1), "c" to "${vw.cur}",
        "s" to (vw.sel?.let { "%.3f,%.3f".format(java.util.Locale.US, it.first, it.second) } ?: "")))
    fun glideTo(a: Double, b: Double, after: () -> Unit = {}) {
        if (!motion) { vw.set(d, a, b); after(); return }
        val s0 = vw.v0; val s1 = vw.v1
        scope.launch {
            glide.snapTo(0f)
            glide.animateTo(1f, tween(380, easing = GLIDE)) { val e = value.toDouble(); vw.set(d, s0 + (a - s0) * e, s1 + (b - s1) * e) }
            after()
        }
    }
    // The page moved the window, the beat or the selection (or this is a new version of the recording): follow it.
    if (vw.k != d.k || vw.rev != d.rev) {
        val same = vw.k == d.k
        vw.k = d.k; vw.rev = d.rev; vw.cur = d.cur.takeIf { it in 0 until d.n } ?: -1; vw.sel = d.sel
        if (!same || !motion) vw.set(d, d.v.first, d.v.second)
        else LaunchedEffect(d.rev) { glideTo(d.v.first, d.v.second) }
    }
    val tm = rememberTextMeasurer()
    val lab = TextStyle(fontSize = 10.5.sp, color = P.soft, fontWeight = FontWeight.Medium)
    val tick = { haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove) }

    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        BxReadout(d, vw, go)
        // One finger reads (or selects), two pinch and slide, a double tap shows it all.
        val chart = Modifier.fillMaxWidth().pointerInput(d.k, d.mode) {
            val L = 34.dp.toPx(); val R = 8.dp.toPx()
            awaitEachGesture {
                val down = awaitFirstDown(requireUnconsumed = false); down.consume()
                val w = size.width.toFloat()
                fun tAt(x: Float) = vw.v0 + (x - L) / (w - L - R) * (vw.v1 - vw.v0)
                fun scrub(x: Float) { val i = vw.near(d, tAt(x)); if (i >= 0 && i != vw.cur) { vw.cur = i; if (d.fix[i] != 0) tick() } }
                val sel = d.mode == "select"
                var dbl = false
                if (sel) { val t = tAt(down.position.x).coerceIn(0.0, d.dur); vw.selAt = t; vw.sel = t to t; tick() }
                else {
                    val now = down.uptimeMillis
                    if (now - vw.lastTap < 300) { dbl = true; vw.lastTap = 0; glideTo(0.0, d.dur) { send() } }
                    else { vw.lastTap = now; scrub(down.position.x) }
                }
                var pinch: DoubleArray? = null
                while (true) {
                    val ev = awaitPointerEvent()
                    val on = ev.changes.filter { it.pressed }
                    ev.changes.forEach { it.consume() }
                    if (on.isEmpty()) break
                    if (dbl) continue
                    if (on.size >= 2) {
                        val p = on[0].position.x; val q = on[1].position.x
                        val dd = max(1f, abs(p - q)).toDouble(); val mx = ((p + q) / 2).toDouble()
                        val G = pinch ?: doubleArrayOf(dd, mx, vw.v0, vw.v1).also { pinch = it }
                        val span = (G[3] - G[2]) * G[0] / dd; val frac = (G[1] - L) / (w - L - R)
                        val at = G[2] + frac * (G[3] - G[2]); val shift = (mx - G[1]) / (w - L - R) * span
                        val a = at - frac * span - shift
                        vw.set(d, a, a + span)
                    } else if (pinch == null) {
                        val x = on[0].position.x
                        if (sel) { val t = tAt(x).coerceIn(0.0, d.dur); vw.sel = min(vw.selAt, t) to max(vw.selAt, t) } else scrub(x)
                    }
                }
                if (dbl) return@awaitEachGesture
                if (sel) { val s = vw.sel; if (s == null || s.second - s.first < 1) vw.sel = null else haptic.performHapticFeedback(HapticFeedbackType.LongPress) }
                send()
            }
        }
        Canvas(chart.height(210.dp).semantics { contentDescription = "Heart rate beat by beat. Touch to read a beat; pinch to zoom." }) { drawTach(d, vw, P, tm, lab) }
        Canvas(chart.height(92.dp).semantics { contentDescription = "Change from each beat to the next, with RMSSD over 30 beats" }) { drawDiff(d, vw, P, tm, lab) }
        Canvas(Modifier.fillMaxWidth().height(46.dp).semantics { contentDescription = "The whole recording; drag to move the window" }.pointerInput(d.k) {
            val L = 34.dp.toPx(); val R = 8.dp.toPx()
            awaitEachGesture {
                val down = awaitFirstDown(requireUnconsumed = false); down.consume()
                fun move(x: Float) { val t = (x - L) / (size.width - L - R) * d.dur; val w = vw.v1 - vw.v0; vw.set(d, t - w / 2, t + w / 2) }
                move(down.position.x)
                while (true) { val ev = awaitPointerEvent(); val c = ev.changes.firstOrNull { it.pressed } ?: break; ev.changes.forEach { it.consume() }; move(c.position.x) }
                send()
            }
        }) { drawOver(d, vw, P) }
    }
}

/** The beat under the finger, in full, with what you can do to it. */
@Composable
private fun BxReadout(d: BxData, vw: BxView, go: (Go) -> Unit) {
    val P = LocalPalette.current
    val i = vw.cur
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(P.bg2).padding(horizontal = 12.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        if (i !in 0 until d.n) {
            Txt("${if (d.mode == "select") "Drag across the chart to choose a stretch." else "Touch the chart to read a beat."} ${String.format("%,d", d.n)} beats over ${clockS(d.dur)}, from ${d.from}.", 13.sp, P.soft)
            return@Column
        }
        val r = d.rr[i].toDouble(); val st = d.T[i] - r / 1000
        val dl = if (i > 0 && d.inc[i - 1] && abs(st - d.T[i - 1]) < 0.25) r - d.rr[i - 1] else null
        val f = d.fix[i]; val s = d.src[i]; val raw = d.raw.getOrNull(s)?.toDouble()
        val ov = d.ov["$s"]
        val mark = d.marks.lastOrNull { it.first <= st }
        val wall = java.text.SimpleDateFormat("HH:mm:ss.SSS", java.util.Locale.US).format(java.util.Date(d.t0 + (st * 1000).roundToInt()))
        Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Txt("Beat ${String.format("%,d", i + 1)}", 16.sp, P.ink, FontWeight.Bold, tnum = true)
            Txt(wall, 13.sp, P.ink, tnum = true)
            Txt("${clockMs(st)} in", 12.sp, P.soft, tnum = true)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.Bottom) {
            Txt("${r.roundToInt()} ms", 15.sp, P.ink, FontWeight.SemiBold, tnum = true)
            Txt("${one(60000 / r)} bpm", 15.sp, P.accent, FontWeight.SemiBold, tnum = true)
            Txt("Δ ${if (dl == null) "–" else "${if (dl >= 0) "+" else "−"}${abs(dl).roundToInt()} ms"}", 14.sp, P.soft, tnum = true)
        }
        if (f != 0 || ov == "drop") {
            val sent = if (raw != null && raw.roundToInt() != r.roundToInt()) " · sent ${raw.roundToInt()} ms" else ""
            Txt("${if (ov == "drop") "dropped by you" else d.fw[f] ?: "corrected"}$sent", 13.sp, P.bad, FontWeight.Medium)
        }
        mark?.let { Txt(it.second, 12.sp, P.soft) }
        val acts = when {
            !d.inc[i] && ov != "drop" -> emptyList()
            ov != null -> listOf("Undo your change" to "")
            else -> listOf("Drop this beat" to "drop") + (if (f != 0) listOf("Use as recorded" to "keep") else emptyList())
        }
        if (!d.inc[i] && ov != "drop") Txt("excluded", 12.sp, P.soft)
        if (acts.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 2.dp)) {
            acts.forEach { (l, v) ->
                Txt(l, 13.sp, P.accent, FontWeight.SemiBold, modifier = Modifier.clip(RoundedCornerShape(10.dp)).background(P.accent.copy(alpha = 0.12f))
                    .squish(l, sink = 0.94f, tilt = 0f) { go(Go.act("bxbeat", "s" to "$s", "v" to v)) }.padding(horizontal = 10.dp, vertical = 6.dp))
            }
        }
    }
}

private fun DrawScope.hatch(P: Palette, x0: Float, x1: Float, y0: Float, y1: Float) {
    if (x1 <= x0) return
    clipRect(x0, y0, x1, y1) {
        drawRect(P.bad.copy(alpha = 0.07f), Offset(x0, y0), Size(x1 - x0, y1 - y0))
        val h = y1 - y0; val st = 7.dp.toPx(); var x = x0 - h
        while (x < x1) { drawLine(P.bad.copy(alpha = 0.28f), Offset(x, y1), Offset(x + h, y0), 1.dp.toPx()); x += st }
    }
}

/** Excluded stretches, what a trim leaves out, beats lost in transit, and the selection, behind a chart. */
private fun DrawScope.spans(d: BxData, P: Palette, X: (Double) -> Float, top: Float, bot: Float, sel: Pair<Double, Double>?, v0: Double, v1: Double) {
    val L = 34.dp.toPx(); val R = size.width - 8.dp.toPx()
    val cx = { t: Double -> X(t).coerceIn(L, R) }
    d.trim?.let { (a, b) -> hatch(P, cx(0.0), cx(a), top, bot); hatch(P, cx(b), cx(d.dur), top, bot) }
    d.ex.forEach { (a, b) -> if (b > v0 && a < v1) hatch(P, cx(a), cx(b), top, bot) }
    d.gaps.forEach { (a, b) -> if (b > v0 && a < v1) drawRect(P.sleep.copy(alpha = 0.14f), Offset(cx(a), top), Size(max(2f, cx(b) - cx(a)), bot - top)) }
    sel?.let { (a, b) ->
        drawRect(P.accent.copy(alpha = 0.13f), Offset(cx(a), top), Size(max(2f, cx(b) - cx(a)), bot - top))
        val e = 2.dp.toPx()
        drawRect(P.accent.copy(alpha = 0.9f), Offset(cx(a) - e / 2, top), Size(e, bot - top)); drawRect(P.accent.copy(alpha = 0.9f), Offset(cx(b) - e / 2, top), Size(e, bot - top))
    }
}

private fun DrawScope.label(tm: TextMeasurer, s: String, st: TextStyle, x: Float, y: Float, align: Int) {
    val r = tm.measure(s, st)
    val lx = when (align) { 1 -> x - r.size.width; 0 -> x - r.size.width / 2f; else -> x }
    drawText(r, topLeft = Offset(lx, y - r.size.height / 2f))
}

private fun DrawScope.drawTach(d: BxData, vw: BxView, P: Palette, tm: TextMeasurer, lab: TextStyle) {
    val w = size.width; val h = size.height
    val L = 34.dp.toPx(); val R = 8.dp.toPx(); val Tp = 20.dp.toPx(); val B = 18.dp.toPx()
    val v0 = vw.v0; val v1 = vw.v1
    if (!(v1 > v0)) return
    val X = { t: Double -> (L + (t - v0) / (v1 - v0) * (w - L - R)).toFloat() }
    val hr = d.unit == "hr"
    val value = { r: Float -> if (hr) 60000f / r else r }
    val a = lowerBound(d.T, v0); val b = lowerBound(d.T, v1 + 1e-9)
    val a0 = max(0, a - 1); val b1 = min(d.n, b + 1)
    var lo = Float.POSITIVE_INFINITY; var hi = Float.NEGATIVE_INFINITY
    for (i in a until b) if (d.inc[i]) { val v = value(d.rr[i]); lo = min(lo, v); hi = max(hi, v) }
    if (!lo.isFinite()) for (i in a until b) { val v = value(d.rr[i]); lo = min(lo, v); hi = max(hi, v) }
    if (!lo.isFinite()) { lo = 50f; hi = 100f }
    val pad = max((hi - lo) * 0.12f, if (hr) 2f else 20f); lo -= pad; hi += pad
    val Y = { v: Float -> Tp + (1 - (v - lo) / (hi - lo)) * (h - Tp - B) }
    spans(d, P, X, Tp, h - B, vw.sel, v0, v1)
    val line = 1.dp.toPx()
    ticks(lo.toDouble(), hi.toDouble(), 4).forEach { v -> val y = Y(v.toFloat()); drawLine(P.line, Offset(L, y), Offset(w - R, y), line); label(tm, v.roundToInt().toString(), lab, L - 5.dp.toPx(), y, 1) }
    ticks(v0, v1, max(3, floor(w / 80.dp.toPx() * 1.0).toInt())).forEach { v -> label(tm, if (v >= 60) clockS(v) else "${one(v)} s", lab, X(v), h - 7.dp.toPx(), 0) }
    val shown = d.marks.filter { it.first in v0..v1 }
    val sky = lab.copy(color = P.pro)
    shown.forEachIndexed { j, (s, tag) ->
        val x = X(s)
        drawLine(P.pro, Offset(x, Tp - 4.dp.toPx()), Offset(x, h - B), line, pathEffect = PathEffect.dashPathEffect(floatArrayOf(3.dp.toPx(), 3.dp.toPx())))
        val room = (if (j + 1 < shown.size) X(shown[j + 1].first) else w) - x - 8.dp.toPx()
        listOf(tag, tag.substringBefore(' ')).firstOrNull { tm.measure(it, sky).size.width <= room }?.let { label(tm, it, sky, x + 3.dp.toPx(), 8.dp.toPx(), -1) }
    }
    clipRect(L, 0f, w - R, h) {
        if (d.rawOn && d.RT.isNotEmpty()) {
            val ra = lowerBound(d.RT, v0); val rb = lowerBound(d.RT, v1 + 1e-9)
            for (i in max(0, ra - 1) until min(d.raw.size, rb + 1)) {
                val y = Y(value(d.raw[i])); val x = X(d.RT[i] - d.raw[i] / 2000.0)
                if (y < Tp || y > h - B) { drawRect(P.soft.copy(alpha = 0.5f), Offset(x - 1, if (y < Tp) Tp else h - B - 3.dp.toPx()), Size(2.dp.toPx(), 3.dp.toPx())); continue }
                drawCircle(P.soft.copy(alpha = 0.5f), 1.6.dp.toPx(), Offset(x, y))
            }
        }
        // The corrected beats: a line through each beat's middle, broken at gaps and faint where excluded.
        var path: Path? = null; var on = true
        val stroke = Stroke(1.6.dp.toPx(), join = StrokeJoin.Round)
        fun flush() { path?.let { drawPath(it, if (on) P.ink else P.faint.copy(alpha = 0.6f), style = stroke) }; path = null }
        for (i in a0 until b1) {
            val x = X(d.mid(i)); val y = Y(value(d.rr[i])); val inc = d.inc[i]; val c = i > a0 && d.cont(i)
            if (path == null || !c || inc != on) {
                flush(); on = inc
                path = Path().apply { if (c) { moveTo(X(d.mid(i - 1)), Y(value(d.rr[i - 1]))); lineTo(x, y) } else moveTo(x, y) }
            } else path?.lineTo(x, y)
        }
        flush()
        val room = (w - L) / max(1, b - a) > 5.dp.toPx()
        for (i in a0 until b1) {
            val f = d.fix[i]; if (f == 0 && !room) continue
            val o = Offset(X(d.mid(i)), Y(value(d.rr[i])))
            when {
                f == 6 -> drawCircle(P.pro, 3.6.dp.toPx(), o, style = Stroke(1.6.dp.toPx()))
                f != 0 -> drawCircle(P.bad, 3.6.dp.toPx(), o, style = Stroke(1.6.dp.toPx()))
                else -> drawCircle(if (d.inc[i]) P.ink else P.faint, 2.dp.toPx(), o)
            }
        }
        val i = vw.cur
        if (i in 0 until d.n) {
            val x = X(d.mid(i)); val y = Y(value(d.rr[i]))
            drawLine(P.accent, Offset(x, Tp), Offset(x, h - B), line)
            drawCircle(P.accent.copy(alpha = 0.22f), 11.dp.toPx(), Offset(x, y))
            drawCircle(P.accent, 5.dp.toPx(), Offset(x, y)); drawCircle(P.bg, 5.dp.toPx(), Offset(x, y), style = Stroke(2.dp.toPx()))
        }
    }
    label(tm, if (hr) "bpm" else "ms", lab, 2.dp.toPx(), 8.dp.toPx(), -1)
}

private fun DrawScope.drawDiff(d: BxData, vw: BxView, P: Palette, tm: TextMeasurer, lab: TextStyle) {
    val w = size.width; val h = size.height; val mid = h / 2
    val L = 34.dp.toPx(); val R = 8.dp.toPx()
    val v0 = vw.v0; val v1 = vw.v1
    if (!(v1 > v0)) return
    val X = { t: Double -> (L + (t - v0) / (v1 - v0) * (w - L - R)).toFloat() }
    val a = lowerBound(d.T, v0); val b = lowerBound(d.T, v1 + 1e-9)
    val a0 = max(0, a - 1); val b1 = min(d.n, b + 1)
    var m = 60f; var rm = 10f
    for (i in max(1, a) until b) if (d.inc[i] && d.inc[i - 1]) { m = max(m, abs(d.rr[i] - d.rr[i - 1])); if (d.roll[i] >= 0) rm = max(rm, d.roll[i]) }
    m = min(m * 1.1f, 400f)
    val Y = { v: Float -> mid - v / m * (mid - 6.dp.toPx()) }
    spans(d, P, X, 0f, h, vw.sel, v0, v1)
    val line = 1.dp.toPx()
    listOf(50f, -50f).forEach { v -> val y = Y(v); drawLine(P.line, Offset(L, y), Offset(w - R, y), line, pathEffect = PathEffect.dashPathEffect(floatArrayOf(2.dp.toPx(), 3.dp.toPx()))); label(tm, if (v > 0) "+50" else "−50", lab, L - 5.dp.toPx(), y, 1) }
    drawLine(P.line, Offset(L, mid), Offset(w - R, mid), line)
    clipRect(L, 0f, w - R, h) {
        val bw = (w - L) / max(1, b - a) * 0.7f
        val bwc = bw.coerceIn(1.dp.toPx(), 6.dp.toPx())
        for (i in max(1, a0) until b1) {
            if (!(d.inc[i] && d.inc[i - 1]) || !d.cont(i)) continue
            val dv = d.rr[i] - d.rr[i - 1]; val x = X(d.mid(i)); val y = Y(dv)
            val c = (if (abs(dv) > 50) P.accent else P.soft).copy(alpha = if (i == vw.cur) 1f else 0.8f)
            drawRect(c, Offset(x - bwc / 2, min(y, mid)), Size(bwc, max(1f, abs(y - mid))))
        }
        val p = Path(); var pen = false
        for (i in a0 until b1) {
            val v = d.roll[i]; if (v < 0) { pen = false; continue }
            val x = X(d.mid(i)); val y = h - 4.dp.toPx() - v / rm * (h - 20.dp.toPx())
            if (pen) p.lineTo(x, y) else p.moveTo(x, y); pen = true
        }
        drawPath(p, P.pro, style = Stroke(1.5.dp.toPx()))
    }
    label(tm, "RMSSD up to ${rm.roundToInt()} ms", lab.copy(color = P.pro), w - R, 7.dp.toPx(), 1)
    label(tm, "Δ ms", lab, 2.dp.toPx(), 7.dp.toPx(), -1)
}

private fun DrawScope.drawOver(d: BxData, vw: BxView, P: Palette) {
    val w = size.width; val h = size.height
    val L = 34.dp.toPx(); val R = 8.dp.toPx()
    val X = { t: Double -> (L + t / d.dur * (w - L - R)).toFloat() }
    val hr = d.unit == "hr"
    val value = { r: Float -> if (hr) 60000f / r else r }
    var lo = Float.POSITIVE_INFINITY; var hi = Float.NEGATIVE_INFINITY
    for (i in 0 until d.n) if (d.inc[i]) { val v = value(d.rr[i]); lo = min(lo, v); hi = max(hi, v) }
    if (!lo.isFinite()) { lo = 40f; hi = 120f }
    val e = 4.dp.toPx()
    val Y = { v: Float -> e + (1 - (v - lo) / (if (hi > lo) hi - lo else 1f)) * (h - 2 * e) }
    spans(d, P, X, 0f, h, null, 0.0, d.dur)
    drawRoundRect(P.bg2, Offset(L, 0f), Size(w - L - R, h), androidx.compose.ui.geometry.CornerRadius(8.dp.toPx()), alpha = 0.6f)
    val step = max(1, floor(d.n / (w * 1.5)).toInt())
    val p = Path(); var i = 0
    while (i < d.n) { val x = X(d.T[i]); val y = Y(value(d.rr[i]).coerceIn(lo, hi)); if (i == 0) p.moveTo(x, y) else p.lineTo(x, y); i += step }
    drawPath(p, P.soft, style = Stroke(1.dp.toPx()))
    for (j in 0 until d.n) if (d.fix[j] != 0 && d.fix[j] != 6) drawRect(P.bad, Offset(X(d.T[j]) - 0.5f, h - 3.dp.toPx()), Size(1.5.dp.toPx(), 3.dp.toPx()))
    d.marks.forEach { (s, _) -> drawRect(P.pro, Offset(X(s) - 0.5f, 0f), Size(1.5.dp.toPx(), 5.dp.toPx())) }
    val x0 = X(vw.v0); val x1 = X(vw.v1)
    val r = androidx.compose.ui.geometry.CornerRadius(6.dp.toPx())
    drawRoundRect(P.accent.copy(alpha = 0.16f), Offset(x0, 0f), Size(max(2f, x1 - x0), h), r)
    drawRoundRect(P.accent, Offset(x0 + 0.75f, 0.75f), Size(max(2f, x1 - x0) - 1.5f, h - 1.5f), r, style = Stroke(1.5.dp.toPx()))
}

/** The window's Poincaré plot and spectrum, side by side under the explorer's fold. */
@Composable
fun BxPlots(d: BxData) {
    val P = LocalPalette.current
    val vw = remember(d.id) { BxViews.of(d.id) }
    val tm = rememberTextMeasurer()
    val lab = TextStyle(fontSize = 10.5.sp, color = P.soft, fontWeight = FontWeight.Medium)
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Canvas(Modifier.fillMaxWidth().aspectRatio(1f).clip(RoundedCornerShape(14.dp)).background(P.bg2).semantics { contentDescription = "Poincaré plot of the window" }) { drawPoincare(d, vw, P, tm, lab) }
            Txt("Each beat against the next, on screen. Ellipse: SD1 across, SD2 along", 11.sp, P.soft)
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Canvas(Modifier.fillMaxWidth().aspectRatio(1f).clip(RoundedCornerShape(14.dp)).background(P.bg2).semantics { contentDescription = "Spectrum of the window" }) { drawSpec(d, P, tm, lab) }
            Txt(d.sp?.cap ?: d.spMsg, 11.sp, P.soft)
        }
    }
}

private fun DrawScope.drawPoincare(d: BxData, vw: BxView, P: Palette, tm: TextMeasurer, lab: TextStyle) {
    val w = size.width; val h = size.height; val pad = 14.dp.toPx()
    val a = lowerBound(d.T, vw.v0); val b = lowerBound(d.T, vw.v1 + 1e-9)
    var lo = Float.POSITIVE_INFINITY; var hi = Float.NEGATIVE_INFINITY
    d.runs.forEach { (x, y) -> for (i in x + 1 until y) { lo = min(lo, d.rr[i]); hi = max(hi, d.rr[i]) } }
    if (!lo.isFinite()) return
    val sp = ((hi - lo) * 0.08f).takeIf { it > 0 } ?: 20f; lo -= sp; hi += sp
    val side = min(w, h) - 2 * pad
    val S = { v: Float -> pad + (v - lo) / (hi - lo) * side }
    drawLine(P.line, Offset(S(lo), h - S(lo)), Offset(S(hi), h - S(hi)), 1.dp.toPx())
    val faint = P.soft.copy(alpha = 0.25f); val ink = P.ink.copy(alpha = 0.85f)
    d.runs.forEach { (x, y) ->
        for (i in x + 1 until y) {
            val inWin = i >= a + 1 && i < b
            drawCircle(if (inWin) ink else faint, (if (inWin) 1.8 else 1.3).dp.toPx(), Offset(S(d.rr[i - 1]), h - S(d.rr[i])))
        }
    }
    d.win?.let { (rr, sd1, sd2) ->
        val k = side / (hi - lo); val c = Offset(S(rr), h - S(rr))
        val rx = max(1f, sd2 * k); val ry = max(1f, sd1 * k)
        rotate(-45f, c) { drawOval(P.accent, Offset(c.x - rx, c.y - ry), Size(2 * rx, 2 * ry), style = Stroke(1.6.dp.toPx())) }
    }
    val i = vw.cur
    if (i in 1 until d.n && d.inc[i] && d.inc[i - 1]) drawCircle(P.accent, 4.5.dp.toPx(), Offset(S(d.rr[i - 1]), h - S(d.rr[i])))
    label(tm, "${(lo + sp).roundToInt()}–${(hi - sp).roundToInt()} ms", lab, 4.dp.toPx(), h - 6.dp.toPx(), -1)
}

private fun DrawScope.drawSpec(d: BxData, P: Palette, tm: TextMeasurer, lab: TextStyle) {
    val w = size.width; val h = size.height
    val S = d.sp
    if (S == null || S.f.isEmpty()) { label(tm, "Needs a minute in view", lab, w / 2, h / 2, 0); return }
    val e = 6.dp.toPx()
    val fx = { f: Float -> e + f / 0.45f * (w - 2 * e) }
    val mx = S.p.maxOrNull()?.takeIf { it > 0 } ?: 1f
    val fy = { p: Float -> h - 16.dp.toPx() - p / mx * (h - 26.dp.toPx()) }
    d.bands.forEach { (k, f, c) ->
        if (k == "LF" && !S.lf) return@forEach
        val col = if (c == "track") P.soft else P.named(c)
        drawRect(col.copy(alpha = 0.18f), Offset(fx(f.first), 4.dp.toPx()), Size(fx(f.second) - fx(f.first), h - 20.dp.toPx()))
        label(tm, k, lab, (fx(f.first) + fx(f.second)) / 2, h - 6.dp.toPx(), 0)
    }
    val p = Path()
    S.f.forEachIndexed { i, f -> val x = fx(f); val y = fy(S.p.getOrElse(i) { 0f }); if (i == 0) p.moveTo(x, y) else p.lineTo(x, y) }
    drawPath(p, P.ink, style = Stroke(1.4.dp.toPx(), join = StrokeJoin.Round))
    if (S.pk > 0) drawLine(P.accent, Offset(fx(S.pk), 4.dp.toPx()), Offset(fx(S.pk), h - 16.dp.toPx()), 1.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(3.dp.toPx(), 3.dp.toPx())))
}
