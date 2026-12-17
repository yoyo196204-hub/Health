package app.health

import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalViewConfiguration
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

// ---------- one day as a timeline, as the page hands it over (native.js shellDay, worked out by timeline.js) ----------

class DayEv(val kind: String, val t: Long, val end: Long?, val approx: Boolean, val kcal: Double, val p: Double, val l: String)
class DayChip(val l: String, val c: String, val icon: String?)
class DayIns(val kind: String, val t: Long, val end: Long, val text: String, val usual: String, val how: String)

class DayData(
    val k: String, val title: String, val eyebrow: String, val prev: String, val next: String?, val none: Boolean,
    val a: Long, val b: Long, val wake: Long?, val bed: Long?, val sum: List<Pair<String, String>>, val chips: List<DayChip>,
    val ev: List<DayEv>, val hrT: LongArray, val hrV: FloatArray, val steps: List<Pair<Long, Float>>, val ins: DayIns?,
) {
    val hasHr get() = hrT.isNotEmpty()
    val hasSteps get() = steps.isNotEmpty()

    companion object {
        private fun JSONObject.long(k: String): Long? = if (isNull(k) || !has(k)) null else optLong(k)
        fun of(o: JSONObject): DayData {
            val hr = o.optJSONObject("hr"); val ht = hr?.optJSONArray("t"); val hv = hr?.optJSONArray("v")
            val n = min(ht?.length() ?: 0, hv?.length() ?: 0)
            val st = o.optJSONArray("steps"); val sm = o.optJSONArray("sum"); val ch = o.optJSONArray("chips"); val ev = o.optJSONArray("ev")
            val ins = o.optJSONObject("ins")
            fun <T> JSONArray?.list(f: (Int) -> T?): List<T> = if (this == null) emptyList() else (0 until length()).mapNotNull(f)
            return DayData(
                o.optString("k"), o.optString("title"), o.optString("eyebrow"), o.optString("prev"), o.optString("next").ifEmpty { null },
                o.optBoolean("none"), o.optLong("a"), o.optLong("b"), o.long("wake"), o.long("bed"),
                sm.list { i -> sm!!.optJSONArray(i)?.let { it.optString(0) to it.optString(1) } },
                ch.list { i -> ch!!.optJSONObject(i)?.let { DayChip(it.optString("l"), it.optString("c"), it.optString("i").ifEmpty { null }) } },
                ev.list { i ->
                    ev!!.optJSONObject(i)?.let {
                        DayEv(it.optString("kind"), it.optLong("t"), it.long("end"), it.optBoolean("approx"), it.optDouble("kcal", 0.0), it.optDouble("p", 0.0), it.optString("l"))
                    }
                },
                LongArray(n) { ht!!.optLong(it) }, FloatArray(n) { hv!!.optDouble(it).toFloat() },
                st.list { i -> st!!.optJSONArray(i)?.let { it.optLong(0) to it.optDouble(1).toFloat() } },
                ins?.let { DayIns(it.optString("kind"), it.optLong("t"), it.optLong("end"), it.optString("text"), it.optString("usual"), it.optString("how")) },
            )
        }

        private const val ZOOM = 2 * 3_600_000L        // the near view: two hours
        private const val GAP = 20 * 60_000L           // the heart-rate line breaks over a longer gap
        private const val HOUR = 3_600_000L
        private val zone: ZoneId get() = ZoneId.systemDefault()
        fun clock(t: Long): String = Instant.ofEpochMilli(t).atZone(zone).let { "%02d:%02d".format(it.hour, it.minute) }
        fun fmt(n: Double): String = "%,d".format(n.roundToInt())
    }

    /** The visible window for zoom z (0 the whole day, 1 two hours) around c, eased in log space so the zoom feels even. */
    fun window(z: Float, c: Long): Pair<Double, Double> {
        val whole = (b - a).toDouble().coerceAtLeast(HOUR.toDouble())
        val near = min(whole, ZOOM.toDouble())
        val span = exp(ln(whole) + (ln(near) - ln(whole)) * z.coerceIn(-0.15f, 1.15f))
        val cc = c.toDouble().coerceIn(a + span / 2, max(a + span / 2, b - span / 2))
        val va = if (span >= whole) a - (span - whole) / 2 else cc - span / 2
        return va to va + span
    }

    /** The heart rate nearest t, within ten minutes. */
    fun hrAt(t: Long): Pair<Long, Float>? {
        if (hrT.isEmpty()) return null
        var lo = 0; var hi = hrT.size - 1
        while (lo < hi) { val m = (lo + hi) / 2; if (hrT[m] < t) lo = m + 1 else hi = m }
        val j = listOf(lo - 1, lo).filter { it in hrT.indices }.minBy { abs(hrT[it] - t) }
        return if (abs(hrT[j] - t) <= 10 * 60_000L) hrT[j] to hrV[j] else null
    }

    /** The event a cursor at t is drawn to: the nearest start or end within tol ms. */
    fun snap(t: Long, tol: Long): Pair<Long, DayEv>? {
        var best: Pair<Long, DayEv>? = null; var bd = tol
        for (e in ev) {
            val ats = if (e.end != null && e.kind != "night") listOf(e.t, e.end) else listOf(if (e.kind == "night") e.end ?: e.t else e.t)
            for (at in ats) { val d = abs(at - t); if (d <= bd && at in a..b) { bd = d; best = at to e } }
        }
        return best
    }

    /** What the readout says: at the cursor, or with none the day as a whole. */
    fun read(t: Long?, on: DayEv?): List<Pair<String, String>> {
        if (t == null) return sum
        val going = on ?: ev.lastOrNull { it.end != null && t >= it.t && t <= it.end }
        val eaten = ev.filter { it.kind == "meal" && it.t <= t }
        val out = mutableListOf(clock(t) to (going?.l ?: "–"))
        if (hasHr) out += (hrAt(t)?.second?.roundToInt()?.toString() ?: "–") to "bpm"
        if (hasSteps) out += fmt((steps.firstOrNull { t >= it.first && t < it.first + HOUR }?.second ?: 0f).toDouble()) to "steps this hour"
        out += fmt(eaten.sumOf { it.kcal }) to "kcal · ${eaten.sumOf { it.p }.roundToInt()} g protein so far"
        return out
    }

    fun hourStep(span: Double): Long = when {
        span <= 3 * HOUR -> 15 * 60_000L; span <= 8 * HOUR -> HOUR; span <= 16 * HOUR -> 2 * HOUR; else -> 3 * HOUR
    }
    fun firstHour(va: Double): Long = Instant.ofEpochMilli(va.toLong()).atZone(zone).truncatedTo(ChronoUnit.HOURS).toInstant().toEpochMilli()
    fun gap() = GAP
}

/** The lanes, top down, in dp: what was eaten, sessions, heart rate, steps, the clock. Only the ones with something in them. */
private class Lanes(val ev: Pair<Float, Float>?, val blk: Pair<Float, Float>?, val hr: Pair<Float, Float>?, val st: Pair<Float, Float>?, val ax: Float, val h: Float) {
    companion object {
        fun of(d: DayData): Lanes {
            var y = 6f
            fun has(k: String) = d.ev.any { it.kind == k }
            val ev = if (has("meal") || has("check")) (y to 46f).also { y += 46f } else null
            val blk = if (listOf("lift", "workout", "cardio", "lab").any { has(it) }) (y + 4 to 16f).also { y += 26f } else null
            val hr = if (d.hasHr) (y + 6 to 104f).also { y += 104f + 12f } else null
            val st = if (d.hasSteps) (y + 4 to 46f).also { y += 46f + 8f } else null
            val ax = y + 2; y += 22f
            return Lanes(ev, blk, hr, st, ax, y)
        }
    }
}

/**
 * One day on one axis of time. A finger on the chart puts a cursor there and the readout says what was so at that
 * moment, drawn onto an event with a detent when it is close. Two fingers spread it from the whole day to two hours
 * and it springs to whichever is nearer when they let go; a double tap does the same around the tap. The arrows turn
 * the days; the page works each one out.
 */
@Composable
fun DayScreen(d: DayData, go: (Go) -> Unit) {
    val P = LocalPalette.current; val feel = LocalFeel.current; val moving = LocalMotion.current
    val scope = rememberCoroutineScope()
    val z = remember(d.k) { Animatable(0f) }
    var zc by remember(d.k) { mutableStateOf((d.a + d.b) / 2) }
    var cur by remember(d.k) { mutableStateOf<Long?>(null) }
    var on by remember(d.k) { mutableStateOf<DayEv?>(null) }

    fun zoomTo(to: Float, at: Long?) {
        if (at != null) zc = at
        feel("tick")
        scope.launch { if (moving) z.animateTo(to, Springs.medium()) else z.snapTo(to) }
    }

    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(start = 8.dp, end = 8.dp, top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(44.dp).squish("Back", sink = 0.9f, tilt = 0f) { go(Go.act("close")) }, contentAlignment = Alignment.Center) { Icon("back", P.ink, 22.dp) }
            Column(Modifier.weight(1f)) {
                Txt(d.eyebrow, 12.sp, P.soft, lines = 1)
                Txt(d.title, 22.sp, P.ink, FontWeight.Bold, lines = 1)
            }
            Box(Modifier.size(44.dp).squish("Previous day", sink = 0.9f, tilt = 0f, haptic = "tick") { go(Go.act("tlday", "v" to d.prev)) }, contentAlignment = Alignment.Center) { Icon("back", P.ink2, 20.dp) }
            val nx = d.next
            Box(
                Modifier.size(44.dp).then(if (nx != null) Modifier.squish("Next day", sink = 0.9f, tilt = 0f, haptic = "tick") { go(Go.act("tlday", "v" to nx)) } else Modifier),
                contentAlignment = Alignment.Center,
            ) { Icon("fwd", if (nx != null) P.ink2 else P.faint, 20.dp) }
            if (!d.none) {
                val near = z.value > 0.5f
                Box(
                    Modifier.size(44.dp).squish(if (near) "The whole day" else "Zoom to two hours", sink = 0.9f, tilt = 0f) { zoomTo(if (near) 0f else 1f, cur) }
                        .background(if (near) P.accent.copy(alpha = 0.14f) else Color.Transparent, RoundedCornerShape(14.dp)),
                    contentAlignment = Alignment.Center,
                ) { Icon("search", if (near) P.accent else P.ink2, 20.dp) }
            }
        }
        if (d.none) {
            Box(Modifier.padding(16.dp).fillMaxWidth().card().padding(18.dp)) { Txt("Nothing timed this day.", 15.sp, P.soft) }
            return@Column
        }
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp)) {
            Spacer(Modifier.height(10.dp))
            // The readout: four figures, each with its unit. A tap with the cursor showing puts the whole day back.
            val cells = d.read(cur, on)
            Row(
                Modifier.fillMaxWidth().then(if (cur != null) Modifier.squish("Show the whole day", sink = 0.98f, tilt = 0f) { cur = null; on = null } else Modifier).card()
                    .semantics { contentDescription = cells.joinToString(", ") { "${it.first} ${it.second}" } }
                    .padding(horizontal = 14.dp, vertical = 12.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                cells.forEach { (v, u) ->
                    Column(Modifier.weight(1f)) {
                        Txt(v, 18.sp, P.ink, FontWeight.Bold, lines = 1, tnum = true)
                        Txt(u, 11.sp, P.soft, lines = 2)
                    }
                }
            }
            Spacer(Modifier.height(12.dp))
            Chart(d, z.value, zc, cur, on != null,
                onCursor = { t, e ->
                    if (e != on && e != null) feel("detent")
                    cur = t; on = e
                },
                onZoom = { nz, nc -> zc = nc; scope.launch { z.snapTo(nz) } },
                onZoomEnd = { scope.launch { val to = if (z.value > 0.45f) 1f else 0f; feel("tick"); if (moving) z.animateTo(to, Springs.medium()) else z.snapTo(to) } },
                onDouble = { t -> zoomTo(if (z.value > 0.5f) 0f else 1f, t) },
            )
            Txt(if (z.value > 0.5f) "Two hours · pinch out or double tap for the whole day" else "Slide along for any moment · pinch or double tap to zoom", 11.5.sp, P.soft, lines = 2)
            if (d.chips.isNotEmpty()) {
                Spacer(Modifier.height(12.dp))
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    d.chips.forEach { c ->
                        val col = P.named(c.c)
                        Row(Modifier.background(col.copy(alpha = 0.12f), RoundedCornerShape(50)).padding(horizontal = 12.dp, vertical = 7.dp), verticalAlignment = Alignment.CenterVertically) {
                            c.icon?.let { Icon(it, col, 15.dp); Spacer(Modifier.width(5.dp)) }
                            Txt(c.l, 13.sp, col, FontWeight.SemiBold, lines = 1)
                        }
                    }
                }
            }
            d.ins?.let { I ->
                Spacer(Modifier.height(12.dp))
                Column(
                    Modifier.fillMaxWidth().squish(I.text, sink = 0.98f, tilt = 0f) { zoomTo(1f, (I.t + I.end) / 2) }.card().padding(16.dp),
                ) {
                    Txt(I.text, 15.sp, P.ink)
                    Row(Modifier.padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                        if (I.usual.isNotEmpty()) Txt(I.usual, 12.sp, P.soft, modifier = Modifier.weight(1f, fill = false))
                        if (I.how.isNotEmpty()) {
                            Spacer(Modifier.width(8.dp))
                            Txt("How", 12.sp, P.accent, FontWeight.SemiBold, modifier = Modifier.squish("How this is worked out", sink = 0.92f, tilt = 0f) { go(Go.href(I.how)) }.padding(vertical = 6.dp))
                        }
                    }
                }
            }
            Spacer(Modifier.height(32.dp))
        }
    }
}

@Composable
private fun Chart(
    d: DayData, z: Float, zc: Long, cur: Long?, snapped: Boolean,
    onCursor: (Long?, DayEv?) -> Unit, onZoom: (Float, Long) -> Unit, onZoomEnd: () -> Unit, onDouble: (Long) -> Unit,
) {
    val P = LocalPalette.current
    val L = remember(d) { Lanes.of(d) }
    val tm = rememberTextMeasurer()
    val dens = LocalDensity.current
    val slop = LocalViewConfiguration.current.touchSlop
    val snapPx = with(dens) { 14.dp.toPx() }
    val win = d.window(z, zc)
    val st by rememberUpdatedState(Triple(d, z, zc))
    val curCb by rememberUpdatedState(onCursor)
    val zoomCb by rememberUpdatedState(onZoom)
    val endCb by rememberUpdatedState(onZoomEnd)
    val dblCb by rememberUpdatedState(onDouble)

    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val wPx = with(dens) { maxWidth.toPx() }
        Canvas(
            Modifier.fillMaxWidth().height(L.h.dp)
                .semantics { contentDescription = "The day as a timeline. Slide a finger along it to read any moment." }
                .pointerInput(d.k, wPx) {
                    var lastTap = 0L; var lastX = 0f
                    awaitEachGesture {
                        val down = awaitFirstDown(requireUnconsumed = false)
                        val (d0, z0, c0) = st
                        fun tAt(x: Float, dd: DayData, zz: Float, cc: Long): Long { val (va, vb) = dd.window(zz, cc); return (va + x / wPx * (vb - va)).toLong() }
                        fun place(x: Float) {
                            val (dd, zz, cc) = st
                            val (va, vb) = dd.window(zz, cc)
                            val t = tAt(x, dd, zz, cc).coerceIn(dd.a, dd.b)
                            val s = dd.snap(t, (snapPx / wPx * (vb - va)).toLong())
                            curCb(s?.first ?: t, s?.second)
                        }
                        var dx = 0f; var dy = 0f; var scrub = false; var pinch = false; var moved = false
                        var span0 = 0f; var zStart = z0; var cStart = c0
                        while (true) {
                            val ev = awaitPointerEvent(PointerEventPass.Initial)
                            val ps = ev.changes.filter { it.pressed }
                            if (ps.isEmpty()) break
                            if (ps.size >= 2) {
                                val a = ps[0].position; val b = ps[1].position
                                val span = abs(a.x - b.x).coerceAtLeast(1f)
                                val mid = (a.x + b.x) / 2
                                if (!pinch) {
                                    pinch = true; scrub = false; span0 = span
                                    val (dd, zz, cc) = st; zStart = zz; cStart = tAt(mid, dd, zz, cc); curCb(null, null)
                                }
                                val whole = (d0.b - d0.a).toDouble().coerceAtLeast(3_600_000.0)
                                val range = ln(whole) - ln(min(whole, 7_200_000.0))
                                val nz = if (range > 0) (zStart + (ln((span / span0).toDouble()) / range).toFloat()).coerceIn(-0.15f, 1.15f) else 0f
                                zoomCb(nz, cStart)
                                ev.changes.forEach { it.consume() }
                                continue
                            }
                            if (pinch) continue
                            val c = ps.first()
                            val dd = c.positionChange(); dx += dd.x; dy += dd.y
                            if (!scrub) {
                                if (abs(dy) > slop && abs(dy) > abs(dx)) return@awaitEachGesture
                                if (abs(dx) > slop) { scrub = true; moved = true } else continue
                            }
                            c.consume()
                            place(c.position.x)
                        }
                        if (pinch) { endCb(); return@awaitEachGesture }
                        if (!moved) {
                            val now = down.uptimeMillis
                            val (dd, zz, cc) = st
                            if (now - lastTap < 300 && abs(down.position.x - lastX) < 60f) { lastTap = 0L; dblCb(tAt(down.position.x, dd, zz, cc).coerceIn(dd.a, dd.b)) }
                            else { lastTap = now; lastX = down.position.x; place(down.position.x) }
                        }
                    }
                },
        ) {
            val (va, vb) = win
            fun X(t: Number) = ((t.toDouble() - va) / (vb - va) * size.width).toFloat()
            fun inView(a: Long, b: Long) = b >= va && a <= vb
            val dp = density
            val axY = L.ax * dp
            // The night at either end, and the sentence's stretch, as washes behind everything.
            for (e in d.ev) if (e.kind == "night" && e.end != null && inView(e.t, e.end)) drawRect(P.sleep.copy(alpha = 0.12f), Offset(X(e.t), 0f), Size(X(e.end) - X(e.t), axY))
            d.bed?.let { drawRect(P.sleep.copy(alpha = 0.12f), Offset(X(it), 0f), Size(size.width - X(it) + 1, axY)) }
            d.ins?.let { I -> if (inView(I.t, I.end)) drawRect((if (I.kind == "protein") P.fuel else P.move).copy(alpha = 0.09f), Offset(X(I.t), 0f), Size(X(I.end) - X(I.t), axY)) }
            // Hours: a hairline at each, a label where there is room.
            val step = d.hourStep(vb - va)
            val lab = TextStyle(color = P.soft, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
            var t = d.firstHour(va)
            while (t <= vb) {
                if (t >= va) {
                    val x = X(t)
                    drawLine(P.line, Offset(x, 0f), Offset(x, axY), 1f)
                    if (x > 14 * dp && x < size.width - 14 * dp) { val m = tm.measure(DayData.clock(t), lab); drawText(m, topLeft = Offset(x - m.size.width / 2f, axY + 3 * dp)) }
                }
                t += step
            }
            // Steps: a bar an hour.
            L.st?.let { (y, h) ->
                val y0 = y * dp; val hh = h * dp; val mx = max(500f, d.steps.maxOf { it.second })
                for ((s, v) in d.steps) {
                    if (!inView(s, s + 3_600_000L)) continue
                    val x0 = X(s); val x1 = X(s + 3_600_000L); val bh = max(2f * dp, v / mx * hh)
                    val w = max(1f, x1 - x0 - 3 * dp)
                    drawRoundRect(P.move.copy(alpha = 0.75f), Offset(x0 + 1.5f * dp, y0 + hh - bh), Size(w, bh), CornerRadius(min(4 * dp, (x1 - x0) / 4)))
                }
            }
            // Heart rate: the line, broken where there was none, between its own low and high with a little room.
            var lo = 0f; var hi = 1f
            L.hr?.let { (y, h) ->
                val y0 = y * dp; val hh = h * dp
                lo = (kotlin.math.floor(d.hrV.min() / 10f) * 10f) - 5f; hi = (kotlin.math.ceil(d.hrV.max() / 10f) * 10f) + 5f
                val path = Path(); var pen = false
                for (i in d.hrT.indices) {
                    val x = X(d.hrT[i]); val yy = y0 + hh - (d.hrV[i] - lo) / (hi - lo) * hh
                    if (x < -20 || x > size.width + 20) { pen = false; continue }
                    if (!pen || d.hrT[i] - d.hrT[i - 1] > d.gap()) path.moveTo(x, yy) else path.lineTo(x, yy)
                    pen = true
                }
                drawPath(path, P.heart, style = Stroke(1.75f * dp, cap = StrokeCap.Round, join = StrokeJoin.Round))
                val small = TextStyle(color = P.faint, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                val top = tm.measure((hi - 5).roundToInt().toString(), small); drawText(top, topLeft = Offset(2 * dp, y0 - 2 * dp))
                val bot = tm.measure((lo + 5).roundToInt().toString(), small); drawText(bot, topLeft = Offset(2 * dp, y0 + hh + 2 * dp - bot.size.height))
            }
            // Sessions: rounded blocks.
            L.blk?.let { (y, h) ->
                for (e in d.ev) {
                    val end = e.end ?: continue
                    if (e.kind == "night" || !inView(e.t, end)) continue
                    val x0 = X(e.t); val w = max(4 * dp, X(end) - x0)
                    val col = when (e.kind) { "lift" -> P.accent; "lab" -> P.sleep; else -> P.heart }
                    drawRoundRect(col.copy(alpha = if (e.approx) 0.45f else 0.9f), Offset(x0, y * dp), Size(w, h * dp), CornerRadius(5 * dp))
                }
            }
            // Meals: a dot sized by kcal, the inner disc its share from protein; hollow when the time was not logged.
            L.ev?.let { (y, h) ->
                val cy = (y + h / 2) * dp; val rMax = (h / 2 - 2) * dp
                for (e in d.ev) {
                    val x = X(e.t)
                    if (x < -rMax || x > size.width + rMax) continue
                    if (e.kind == "meal") {
                        val r = (sqrt(e.kcal / 900).toFloat() * rMax).coerceIn(4 * dp, rMax)
                        val rp = if (e.kcal > 0) (r * sqrt(4 * e.p / e.kcal).toFloat()).coerceIn(0f, r - 1.5f * dp) else 0f
                        if (e.approx) drawCircle(P.fuel, r, Offset(x, cy), style = Stroke(1.5f * dp, pathEffect = PathEffect.dashPathEffect(floatArrayOf(3 * dp, 3 * dp))))
                        else drawCircle(P.fuel.copy(alpha = 0.85f), r, Offset(x, cy))
                        if (rp > 1) drawCircle(P.pro, rp, Offset(x, cy))
                    } else if (e.kind == "check") {
                        val p = Path().apply { moveTo(x, cy - 7 * dp); lineTo(x + 6 * dp, cy); lineTo(x, cy + 7 * dp); lineTo(x - 6 * dp, cy); close() }
                        drawPath(p, P.heart)
                    }
                }
            }
            // Waking and going to sleep: a tick through every lane.
            for (w in listOfNotNull(d.wake, d.bed)) if (w >= va && w <= vb) { val x = X(w); drawLine(P.sleep, Offset(x, 0f), Offset(x, axY), 2 * dp) }
            // The cursor: a line through the lanes and a dot on the heart-rate line.
            cur?.let { c ->
                val x = X(c)
                drawLine(if (snapped) P.ink else P.soft, Offset(x, 0f), Offset(x, axY), (if (snapped) 2f else 1.25f) * dp)
                L.hr?.let { (y, h) ->
                    d.hrAt(c)?.let { (ht, hv) ->
                        val yy = y * dp + h * dp - (hv - lo) / (hi - lo) * h * dp
                        drawCircle(P.heart, 4.5f * dp, Offset(X(ht), yy)); drawCircle(P.bg, 4.5f * dp, Offset(X(ht), yy), style = Stroke(2 * dp))
                    }
                }
            }
        }
    }
}
