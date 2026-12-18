package app.health

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Matrix
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONArray
import org.json.JSONObject

// ---------- charts and body maps on a native page or sheet, as the page read them (native.js pgSvg, pgKey) ----------

class PicShape(val path: Path?, val text: String, val x: Float, val y: Float, val anchor: String, val fs: Float, val bold: Boolean,
               val fill: Color?, val stroke: Color?, val w: Float, val ns: Boolean, val cap: StrokeCap, val join: StrokeJoin,
               val dash: FloatArray?, val o: Float, val so: Float)
class PicSvg(val vb: FloatArray, val none: Boolean, val w: Float, val h: Float, val label: String, val s: List<PicShape>)
class KeyItem(val c: Color?, val line: Boolean, val dash: Boolean, val round: Boolean, val o: Float, val t: String)

internal fun colorOf(o: JSONObject, k: String): Color? = if (!o.has(k) || o.isNull(k)) null else Color((o.optLong(k) and 0xFFFFFFFFL).toInt())

internal fun picOf(o: JSONObject): PicSvg? = runCatching {
    val vb = o.getJSONArray("vb").let { a -> FloatArray(4) { a.getDouble(it).toFloat() } }
    val sh = o.optJSONArray("s") ?: JSONArray()
    val s = (0 until sh.length()).mapNotNull { i ->
        val x = sh.optJSONObject(i) ?: return@mapNotNull null
        val d = x.optString("d")
        val path = if (d.isNotEmpty()) runCatching { PathParser().parsePathString(d).toPath() }.getOrNull() ?: return@mapNotNull null else null
        // A drawing placed inside a larger one (native.js pgBox): scale and move it into place.
        x.optJSONArray("m")?.takeIf { it.length() == 4 }?.let { m -> path?.transform(Matrix().apply {
            values[Matrix.ScaleX] = m.optDouble(0, 1.0).toFloat(); values[Matrix.ScaleY] = m.optDouble(1, 1.0).toFloat()
            values[Matrix.TranslateX] = m.optDouble(2, 0.0).toFloat(); values[Matrix.TranslateY] = m.optDouble(3, 0.0).toFloat() }) }
        val dash = x.optJSONArray("dash")?.let { a -> FloatArray(a.length()) { a.optDouble(it, 0.0).toFloat() } }?.takeIf { it.isNotEmpty() && it.any { v -> v > 0f } }
        PicShape(path, x.optString("tx"), x.optDouble("x", 0.0).toFloat(), x.optDouble("y", 0.0).toFloat(), x.optString("an", "start"),
            x.optDouble("fs", 10.0).toFloat(), x.optInt("fw", 400) >= 600, colorOf(x, "f"), colorOf(x, "s"), x.optDouble("w", 0.0).toFloat(),
            x.optBoolean("ns"), when (x.optString("cap")) { "round" -> StrokeCap.Round; "square" -> StrokeCap.Square; else -> StrokeCap.Butt },
            when (x.optString("join")) { "round" -> StrokeJoin.Round; "bevel" -> StrokeJoin.Bevel; else -> StrokeJoin.Miter },
            dash, x.optDouble("o", 1.0).toFloat(), x.optDouble("so", 1.0).toFloat())
    }
    if (s.isEmpty() || vb[2] <= 0f || vb[3] <= 0f) null
    else PicSvg(vb, o.optString("fit") == "none", o.optDouble("w", 300.0).toFloat().coerceAtLeast(8f), o.optDouble("h", 100.0).toFloat().coerceAtLeast(8f), o.optString("l"), s)
}.getOrNull()

internal fun keyOf(o: JSONObject): KeyItem = KeyItem(colorOf(o, "c"), o.optBoolean("line"), o.optBoolean("dash"), o.optBoolean("round"),
    o.optDouble("o", 1.0).toFloat().takeIf { !it.isNaN() } ?: 1f, o.optString("t"))

/** A chart, drawn in from the left as the sheet arrives, at the size the page showed it. */
@Composable
fun PicView(p: PicSvg, modifier: Modifier = Modifier) {
    val tm = rememberTextMeasurer()
    // Keyed by what it shows, not by each fresh read, so a live page read again every half second does not draw in again.
    val reveal = remember(p.label, p.w, p.h) { Animatable(0f) }
    LaunchedEffect(reveal) { reveal.animateTo(1f, tween(650, easing = FastOutSlowInEasing)) }
    Spacer(modifier.widthIn(max = p.w.dp).fillMaxWidth().aspectRatio(p.w / p.h).semantics { if (p.label.isNotEmpty()) contentDescription = p.label }
        .drawWithCache {
            val sx = size.width / p.vb[2]; val sy = size.height / p.vb[3]
            val kx: Float; val ky: Float; val ox: Float; val oy: Float
            if (p.none) { kx = sx; ky = sy; ox = 0f; oy = 0f } else { val k = minOf(sx, sy); kx = k; ky = k; ox = (size.width - p.vb[2] * k) / 2; oy = (size.height - p.vb[3] * k) / 2 }
            val m = Matrix().apply { values[Matrix.ScaleX] = kx; values[Matrix.ScaleY] = ky; values[Matrix.TranslateX] = ox - p.vb[0] * kx; values[Matrix.TranslateY] = oy - p.vb[1] * ky }
            val unit = (kx + ky) / 2
            val paths = p.s.map { sh -> sh.path?.let { src -> Path().apply { addPath(src); transform(m) } } }
            val texts = p.s.map { sh ->
                if (sh.path != null || sh.text.isEmpty()) null
                else tm.measure(sh.text, TextStyle(fontSize = (sh.fs * ky).toSp(), fontWeight = if (sh.bold) FontWeight.SemiBold else FontWeight.Normal, color = sh.fill ?: Color.Gray))
            }
            onDrawBehind {
                clipRect(right = size.width * reveal.value) {
                    p.s.forEachIndexed { i, sh ->
                        val path = paths[i]
                        if (path != null) {
                            sh.fill?.let { drawPath(path, it, alpha = sh.o.coerceIn(0f, 1f)) }
                            sh.stroke?.let { c ->
                                val w = if (sh.ns) sh.w.dp.toPx() else sh.w * unit
                                val k = if (sh.ns) 1.dp.toPx() else unit
                                drawPath(path, c, alpha = (sh.o * sh.so).coerceIn(0f, 1f), style = Stroke(w, cap = sh.cap, join = sh.join,
                                    pathEffect = sh.dash?.let { d -> PathEffect.dashPathEffect(FloatArray(if (d.size % 2 == 0) d.size else d.size * 2) { j -> d[j % d.size] * k }) }))
                            }
                        } else texts[i]?.let { lay ->
                            val x = sh.x * kx + ox - p.vb[0] * kx
                            val left = when (sh.anchor) { "middle" -> x - lay.size.width / 2f; "end" -> x - lay.size.width; else -> x }
                            val top = sh.y * ky + oy - p.vb[1] * ky - lay.firstBaseline
                            drawText(lay, topLeft = Offset(left.coerceIn(0f, (size.width - lay.size.width).coerceAtLeast(0f)), top.coerceIn(0f, (size.height - lay.size.height).coerceAtLeast(0f))), alpha = sh.o.coerceIn(0f, 1f))
                        }
                    }
                }
            }
        })
}

/** One or more pictures side by side (the body from the front and the back), with the stage names beside a night. */
@Composable
fun PicRow(g: List<PicSvg>, side: List<String>) {
    val P = LocalPalette.current
    if (side.isNotEmpty() && g.size == 1) {
        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
            Column(Modifier.padding(end = 6.dp).fillMaxHeight(), verticalArrangement = Arrangement.SpaceAround) {
                side.forEach { Txt(it, 11.sp, P.soft, lines = 1) }
            }
            PicView(g[0], Modifier.weight(1f))
        }
        return
    }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally), verticalAlignment = Alignment.Bottom) {
        g.forEach { PicView(it, Modifier.weight(it.w)) }
    }
}

/** A bar of shares (time in each zone, each sleep stage), growing out from the left. */
@Composable
fun ShareBar(s: List<Pair<Float, Color?>>, thin: Boolean, label: String) {
    val grow = remember(s) { Animatable(0f) }
    LaunchedEffect(s) { grow.animateTo(1f, Springs.medium()) }
    Row(Modifier.fillMaxWidth().height(if (thin) 6.dp else 10.dp).graphicsLayer { scaleX = grow.value; transformOrigin = TransformOrigin(0f, 0.5f) }
        .clip(RoundedCornerShape(99.dp)).semantics { if (label.isNotEmpty()) contentDescription = label }, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
        s.forEach { (f, c) -> Box(Modifier.weight(f.coerceAtLeast(0.001f)).fillMaxHeight().background(c ?: Color.Gray)) }
    }
}

/** A chart's key: each swatch with its words; or the times along a night, spread under it. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun KeyRow(it: List<KeyItem>, spread: Boolean) {
    val P = LocalPalette.current
    if (spread) { Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) { it.forEach { k -> Txt(k.t, 11.5.sp, P.soft, lines = 1) } }; return }
    FlowRow(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        it.forEach { k ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                k.c?.let { c ->
                    val mod = if (k.line) Modifier.size(14.dp, 10.dp).drawBehind {
                        drawLine(c.copy(alpha = c.alpha * k.o), Offset(0f, size.height / 2), Offset(size.width, size.height / 2), 2.dp.toPx(),
                            pathEffect = if (k.dash) PathEffect.dashPathEffect(floatArrayOf(3.dp.toPx(), 2.dp.toPx())) else null, cap = StrokeCap.Round)
                    } else Modifier.size(12.dp, 10.dp).clip(RoundedCornerShape(if (k.round) 3.dp else 2.dp)).background(c.copy(alpha = c.alpha * k.o))
                    Box(mod); Spacer(Modifier.width(5.dp))
                }
                if (k.t.isNotEmpty()) Txt(k.t, 12.sp, P.soft, lines = 2)
            }
        }
    }
}
