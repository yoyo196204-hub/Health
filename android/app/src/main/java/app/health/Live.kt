package app.health

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import org.json.JSONObject
import kotlin.math.PI
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.sin

// ---------- a running session, drawn by the shell every frame: the breathing orb and the live heart (native.js pgOrb, pgHr) ----------

class OrbData(val ph: List<Pair<String, Float>>, val cyc: Float, val t0: Long, val run: Boolean, val cue: Map<String, String>,
              val idle: String, val r0: Long, val rs: Float, val pat: String = "", val pet: Boolean = false, val nb: Long = 0, val rr: Float = 0f)
class HrWave(val p: List<Pair<Long, Float>>, val span: Float, val zl: List<Float>)
/**
 * The strap's newest heart rate as it reaches the phone (Strap.kt), so the big figure moves with the packet. Read off
 * the page alone it was up to half a second behind (native.js re-reads a live page twice a second).
 */
class LiveBeat(val bpm: Int, val at: Long) { companion object { var now by mutableStateOf<LiveBeat?>(null) } }
class HrData(val v: String, val s: String, val nb: Long, val rr: Float, val w: HrWave?)

internal fun orbOf(o: JSONObject): OrbData {
    val ph = o.optJSONArray("ph").let { a -> if (a == null) emptyList() else (0 until a.length()).mapNotNull { j ->
        a.optJSONArray(j)?.let { x -> x.optString(0) to x.optDouble(1, 0.0).toFloat() }?.takeIf { it.second > 0f } } }
    val cue = o.optJSONObject("cue")?.let { c -> c.keys().asSequence().associateWith { c.optString(it) } } ?: emptyMap()
    return OrbData(ph, ph.sumOf { it.second.toDouble() }.toFloat(), o.optLong("t0"), o.optBoolean("run"), cue, o.optString("idle"),
        o.optLong("r0"), o.optDouble("rs", 0.0).toFloat(), o.optString("pat"), o.optBoolean("pet"), o.optLong("nb"), o.optDouble("rr", 0.0).toFloat())
}

internal fun hrOf(o: JSONObject): HrData {
    val w = o.optJSONObject("w")?.let { x ->
        val p = x.optJSONArray("p").let { a -> if (a == null) emptyList() else (0 until a.length()).mapNotNull { j ->
            a.optJSONArray(j)?.let { q -> q.optLong(0) to q.optDouble(1, Double.NaN).toFloat() }?.takeIf { it.second.isFinite() } } }
        val zl = x.optJSONArray("zl").let { a -> if (a == null) emptyList() else (0 until a.length()).map { a.optDouble(it).toFloat() }.filter { it.isFinite() } }
        HrWave(p, x.optDouble("span", 60.0).toFloat().coerceAtLeast(5f), zl)
    }
    return HrData(o.optString("v"), o.optString("s"), o.optLong("nb"), o.optDouble("rr", 0.0).toFloat(), w)
}

/** Where in the breath we are at time t (lab.js breathAt): the phase, how far through it, and the orb's size 0–1. */
class Breath(val name: String, val p: Float, val size: Float, val left: Float)

internal fun breathAt(t: Long, ph: List<Pair<String, Float>>, cyc: Float, t0: Long): Breath? {
    if (ph.isEmpty() || cyc <= 0f) return null
    var x = (((t - t0) / 1000.0) % cyc).toFloat()   // in doubles: a float has no room for a clock
    if (x < 0) x += cyc
    val top = ph.any { it.first == "top" }
    fun after(i: Int) = when (ph[i].first) { "in" -> if (top) 0.82f else 1f; "top" -> 1f; "out" -> 0f; "hold" -> 1f; else -> 0f }
    for (i in ph.indices) {
        val (name, s) = ph[i]
        if (x < s || i == ph.lastIndex) {
            val p = (x / s).coerceIn(0f, 1f); val e = 0.5f - 0.5f * cos(PI.toFloat() * p)
            val size = when (name) { "in" -> e * (if (top) 0.82f else 1f); "top" -> 0.82f + 0.18f * e; "out" -> 1f - e; "rest" -> 0.5f - 0.2f * cos(2 * PI.toFloat() * p); else -> if (i == 0) 0f else after(i - 1) }
            return Breath(name, p, size, s - x)
        }
        x -= s
    }
    return null
}

/** The wall clock, ticking every frame while things move, and four times a second when they do not. */
@Composable
internal fun liveClock(): State<Long> {
    val moving = LocalMotion.current
    return produceState(System.currentTimeMillis(), moving) {
        while (true) {
            if (moving) withFrameMillis { } else delay(250)
            value = System.currentTimeMillis()
        }
    }
}

/** The breathing orb: it swells as you breathe in and sinks as you breathe out, warm going in and cool coming out, with
 *  a ring that fills over the session and three motes that circle it. Before a session it breathes slowly by itself. */
@Composable
fun LiveOrb(o: OrbData) {
    val P = LocalPalette.current
    val moving = LocalMotion.current
    val now by liveClock()
    val b = breathAt(now, o.ph, o.cyc, o.t0)
    val idleSize = if (moving) 0.75f + 0.25f * sin((now % 3_600_000L) / 1900f) else 0.6f
    val size = b?.size ?: idleSize
    val s = 0.42f + 0.58f * size
    val tint = lerp(P.sleep, P.accent, size)
    val prog = if (o.run && o.r0 > 0 && o.rs > 0f) ((now - o.r0) / 1000f / o.rs).coerceIn(0f, 1f) else -1f
    val cue = b?.let { o.cue[it.name] }?.takeIf { it.isNotEmpty() }
    val line = when {
        b?.name == "rest" -> cue ?: ""
        cue != null && b != null -> "$cue · ${ceil(b.left.toDouble()).toInt().coerceAtLeast(1)}"
        b != null && o.cue.isEmpty() -> ""
        else -> o.idle
    }
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Canvas(Modifier.size(232.dp).semantics { contentDescription = cue ?: "Breathing circle" }) {
            val c = center; val R = this.size.minDimension / 2f
            val ring = R - 6.dp.toPx(); val sw = 4.dp.toPx()
            drawCircle(P.line, ring, c, style = Stroke(sw))
            if (prog >= 0f) drawArc(tint, -90f, 360f * prog, false, Offset(c.x - ring, c.y - ring), Size(ring * 2, ring * 2), style = Stroke(sw, cap = StrokeCap.Round))
            val r = (ring - 14.dp.toPx()) * s
            drawCircle(Brush.radialGradient(listOf(tint.copy(alpha = 0.32f), Color.Transparent), c, r * 1.45f), r * 1.45f, c)
            drawCircle(Brush.radialGradient(listOf(lerp(tint, Color.White, 0.35f), tint), Offset(c.x - r * 0.3f, c.y - r * 0.35f), r * 1.4f), r, c)
            drawCircle(Color.White.copy(alpha = 0.18f), r * 0.38f, Offset(c.x - r * 0.32f, c.y - r * 0.34f))
            if (moving) for (k in 0 until 3) {
                val a = (now % 3_600_000L) / 1000f * (0.7f + 0.15f * k) + k * 2.094f
                val rr = r * (1.16f + 0.06f * sin((now % 3_600_000L) / 700f + k))
                drawCircle(tint.copy(alpha = 0.55f), (2.5f + k).dp.toPx(), Offset(c.x + cos(a) * rr, c.y + sin(a) * rr))
            }
        }
        if (line.isNotEmpty()) Txt(line, 17.sp, P.ink, FontWeight.SemiBold, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, tnum = true)
    }
}

private fun heartPath(w: Float, h: Float) = Path().apply {
    moveTo(w / 2, h * 0.92f)
    cubicTo(w * 0.1f, h * 0.62f, -w * 0.02f, h * 0.3f, w * 0.22f, h * 0.12f)
    cubicTo(w * 0.36f, h * 0.02f, w * 0.48f, h * 0.1f, w / 2, h * 0.24f)
    cubicTo(w * 0.52f, h * 0.1f, w * 0.64f, h * 0.02f, w * 0.78f, h * 0.12f)
    cubicTo(w * 1.02f, h * 0.3f, w * 0.9f, h * 0.62f, w / 2, h * 0.92f)
    close()
}

/** The live heart rate: a heart that beats when your heart does, the number beside it, and the last minute of beats (or of
 *  the workout) scrolling past, with the zone edges marked during a workout. */
@Composable
fun LiveHr(h: HrData) {
    val P = LocalPalette.current
    val moving = LocalMotion.current
    val now by liveClock()
    val last = when {
        h.rr <= 0f || h.nb <= 0 -> 0L
        now >= h.nb -> h.nb + (floor((now - h.nb) / h.rr.toDouble()) * h.rr).toLong()
        else -> h.nb - h.rr.toLong()
    }
    val since = (now - last).coerceAtLeast(0L)
    val pulse = if (last > 0 && moving) exp(-since / 140f) else 0f
    val sc = remember { floatArrayOf(Float.NaN, Float.NaN) }
    // Only where the page shows a figure too: it decides whether there is one.
    val beat = LiveBeat.now?.takeIf { h.v.toIntOrNull() != null && now - it.at < 3000 }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Canvas(Modifier.size(46.dp)) {
                val k = 1f + 0.2f * pulse
                if (pulse > 0.02f) drawCircle(P.heart.copy(alpha = 0.22f * pulse), this.size.minDimension / 2f * (1f + 0.5f * (1f - pulse)))
                scale(k, k) { drawPath(heartPath(this.size.width, this.size.height), P.heart) }
            }
            Column {
                Row(verticalAlignment = Alignment.Bottom) {
                    Txt(beat?.bpm?.toString() ?: h.v.ifEmpty { "–" }, 44.sp, P.ink, FontWeight.Bold, tnum = true)
                    Txt(" bpm", 15.sp, P.soft, FontWeight.SemiBold, Modifier.padding(bottom = 8.dp))
                }
                if (h.s.isNotEmpty()) Txt(h.s, 13.sp, P.soft, lines = 2)
            }
        }
        h.w?.let { w ->
            Canvas(Modifier.fillMaxWidth().height(84.dp).semantics { contentDescription = "Heart rate over the last ${w.span.toInt()} seconds" }) {
                val W = this.size.width; val H = this.size.height; val span = w.span * 1000f
                val pts = w.p.filter { now - it.first <= span }.map { (t, v) -> (1f - (now - t) / span) to v }
                if (pts.size < 2) return@Canvas
                var lo = pts.minOf { it.second } - 3f; var hi = pts.maxOf { it.second } + 3f
                if (hi - lo < 16f) { val m = (hi + lo) / 2; lo = m - 8; hi = m + 8 }
                if (sc[0].isNaN()) { sc[0] = lo; sc[1] = hi } else { sc[0] += (lo - sc[0]) * 0.08f; sc[1] += (hi - sc[1]) * 0.08f }
                val a = sc[0]; val bb = sc[1]; val pad = 4.dp.toPx()
                fun y(v: Float) = H - pad - (v - a) / ((bb - a).takeIf { it != 0f } ?: 1f) * (H - 2 * pad)
                w.zl.filter { it > a && it < bb }.forEach { z ->
                    drawLine(P.faint, Offset(0f, y(z)), Offset(W, y(z)), 1.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(6f, 6f)))
                }
                val line = Path(); pts.forEachIndexed { i, (x, v) -> if (i == 0) line.moveTo(x * W, y(v)) else line.lineTo(x * W, y(v)) }
                val fill = Path().apply { addPath(line); lineTo(pts.last().first * W, H); lineTo(pts.first().first * W, H); close() }
                drawPath(fill, Brush.verticalGradient(listOf(P.heart.copy(alpha = 0.22f), Color.Transparent)))
                drawPath(line, P.heart, style = Stroke(2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
                val e = pts.last()
                drawCircle(P.heart.copy(alpha = 0.25f * (1f - pulse)), (5f + 6f * pulse).dp.toPx(), Offset(e.first * W, y(e.second)))
                drawCircle(P.heart, 3.5.dp.toPx(), Offset(e.first * W, y(e.second)))
            }
        }
    }
}
