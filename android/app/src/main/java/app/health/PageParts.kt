package app.health

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.max

// ---------- the blocks only the app's own pages use (core/Text.kt Blocks) ----------

sealed class PartB : PgBlock() {
    data class Kpi(val v: String, val l: String, val sure: Pair<Float, String>?, val s: String) : PartB()
    data class Ch(val c: ChartV, val h: Int) : PartB()
    data class Lg(val c: String, val it: List<Pair<String, String>>) : PartB()
    data class WDay(val d: String, val v: String, val h: Float, val we: Boolean)
    data class Wb(val c: String, val r: List<WDay>) : PartB()
    data class Pg(val l: String, val dn: Int, val up: Int?) : PartB()
    data class T(val l: String, val v: String, val u: String, val chg: String, val cls: String, val muted: Boolean, val i: Int)
    data class Ti(val s: List<T>) : PartB()
    data class Dot(val d: List<Int>, val l: String) : PartB()
    data class Fo(val lo: Float, val hi: Float, val at: Float, val c: String) : PartB()
    data class Fi(val l: String, val tag: String, val c: String, val r: List<Pair<String, String>>, val f: Fo, val s: String) : PartB()
    data class Lk(val l: String, val s: String, val v: String, val u: String, val c: String, val z: List<Float>, val i: Int, val x: Int?) : PartB()
    /** Bean with a petal for each thing logged on most days, and what it says. */
    data class Be(val l: String, val s: String, val n: Int) : PartB()
    data class Gn(val l: String, val s: String, val i: Int) : PartB()
    class Mus(val path: Path, val lv: Int, val on: Boolean, val dim: Boolean, val i: Int?, val pts: List<List<Offset>>)
    class Bm(val s: List<Pair<String, List<Mus>>>) : PartB()
    class Pc(val g: List<JSONObject>, val side: List<String>) : PartB()
    data class Sb(val s: List<Pair<Float, String>>) : PartB()
    data class Mk(val m: List<Pair<String, String>>) : PartB()
    data class En(val w: List<String>) : PartB()
    data class Mt(val l: String, val v: String, val u: String, val f: Float, val c: String) : PartB()
    data class M2(val a: Mt, val b: Mt) : PartB()
    data class Day(val l: String, val v: String, val now: Boolean, val i: Int?)
    data class Wk(val r: List<Day>) : PartB()
    data class Sk(val l: String, val s: String, val v: String, val c: String, val p: List<Float>) : PartB()

    companion object {
        private fun JSONArray?.rows(): List<JSONArray> = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONArray(it) }
        private fun JSONObject.f(k: String) = optDouble(k, 0.0).toFloat().takeIf { it.isFinite() } ?: 0f
        private fun fo(b: JSONObject) = Fo(b.f("lo"), b.f("hi"), b.f("at"), b.optString("c"))
        private fun JSONArray?.objs(): List<JSONObject> = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }
        private fun JSONArray?.strs(): List<String> = if (this == null) emptyList() else (0 until length()).map { optString(it) }
        private fun mt(b: JSONObject) = Mt(b.optString("l"), b.optString("v"), b.optString("u"), b.f("ch"), b.optString("c"))
        private fun mus(b: JSONObject): Mus {
            val pts = b.optJSONArray("p").rows().map { q -> q.rows().map { Offset(it.optDouble(0).toFloat(), it.optDouble(1).toFloat()) } }
            val path = Path().apply { pts.forEach { q -> q.forEachIndexed { i, o -> if (i == 0) moveTo(o.x, o.y) else lineTo(o.x, o.y) }; close() } }
            return Mus(path, b.optInt("lv"), b.optBoolean("on"), b.optBoolean("dim"), if (b.isNull("i")) null else b.optInt("i"), pts)
        }
        /** One block from what the core sends; null when it is not one of these. */
        fun of(b: JSONObject): PgBlock? = when (b.optString("t")) {
            "kpi" -> Kpi(b.optString("v"), b.optString("l"), b.optJSONObject("sure")?.let { it.f("f") to it.optString("l") }, b.optString("s"))
            "ch" -> HeartData.chart(b.optJSONObject("ch"))?.let { Ch(it, b.optInt("h", 130)) }
            "lg" -> Lg(b.optString("c"), b.optJSONArray("it").rows().map { it.optString(0) to it.optString(1) })
            "wb" -> Wb(b.optString("c"), b.optJSONArray("r").rows().map { WDay(it.optString(0), it.optString(1), it.optDouble(2, 0.0).toFloat(), it.optBoolean(3)) })
            "pg" -> Pg(b.optString("l"), b.optInt("dn"), if (b.isNull("up")) null else b.optInt("up"))
            "ti" -> Ti(b.optJSONArray("s").let { a -> (0 until (a?.length() ?: 0)).mapNotNull { a!!.optJSONObject(it) } }.map { T(it.optString("l"), it.optString("v"), it.optString("u"), it.optString("chg"), it.optString("cls"), it.optBoolean("muted"), it.optInt("i")) })
            "dot" -> Dot(b.optJSONArray("d").let { a -> (0 until (a?.length() ?: 0)).map { a!!.optInt(it) } }, b.optString("l"))
            "fo" -> fo(b)
            "fi" -> Fi(b.optString("l"), b.optString("tag"), b.optString("c"), runsOf(b.optJSONArray("r")), fo(b), b.optString("s"))
            "lk" -> Lk(b.optString("l"), b.optString("s"), b.optString("v"), b.optString("u"), b.optString("c"), b.optJSONArray("z").let { a -> (0 until (a?.length() ?: 0)).map { a!!.optDouble(it, 0.0).toFloat() } }, b.optInt("i"), if (b.isNull("x")) null else b.optInt("x"))
            "bean" -> Be(b.optString("l"), b.optString("s"), b.optInt("n"))
            "gn" -> Gn(b.optString("l"), b.optString("s"), b.optInt("i"))
            "bm" -> Bm(b.optJSONArray("ch").objs().map { x -> x.optString("l") to x.optJSONArray("m").objs().map(::mus) })
            "pc" -> Pc(b.optJSONArray("ch").objs(), b.optJSONArray("side").strs())
            "sb" -> Sb(b.optJSONArray("ch").rows().map { it.optDouble(0, 0.0).toFloat() to it.optString(1) })
            "mk" -> Mk(b.optJSONArray("m").objs().map { it.optString("c") to it.optString("l") })
            "en" -> En(b.optJSONArray("w").strs())
            "mt" -> mt(b)
            "m2" -> M2(mt(b.optJSONObject("a") ?: b), mt(b.optJSONObject("b") ?: b))
            "wk" -> Wk(b.optJSONArray("r").objs().map { Day(it.optString("l"), it.optString("v"), it.optBoolean("now"), if (it.isNull("i")) null else it.optInt("i")) })
            "sk" -> Sk(b.optString("l"), b.optString("s"), b.optString("v"), b.optString("c"), b.optJSONArray("ch").let { a -> (0 until (a?.length() ?: 0)).map { a!!.optDouble(it, 0.0).toFloat() } })
            else -> null
        }
    }
}

/** A colour by name; "move:25" is a quarter of it over the raised surface, as the muscle map shades what was trained a little. */
private fun Palette.tone(n: String): Color = when (n) { "line" -> soft.copy(alpha = 0.5f); "ink" -> ink; "faint" -> faint
    else -> n.split(':').let { if (it.size == 2) lerp(bg3, named(it[0]), (it[1].toFloatOrNull() ?: 100f) / 100) else named(n) } }

@Composable
internal fun Part(b: PartB, tap: (Int) -> Unit) {
    val P = LocalPalette.current
    when (b) {
        is PartB.Kpi -> Column {
            Row(verticalAlignment = Alignment.Bottom) { Tick(b.v, 30.sp, P.ink); Spacer(Modifier.width(6.dp)); Txt(b.l, 13.5.sp, P.soft, modifier = Modifier.padding(bottom = 4.dp)) }
            b.sure?.let { SureBar(it.first, it.second) }
            if (b.s.isNotBlank()) Txt(b.s, 12.sp, P.faint)
        }
        is PartB.Ch -> ScrubChart(b.c, b.h.dp)
        is PartB.Lg -> Legend(b.it, P.named(b.c))
        is PartB.Wb -> WeekBars(b)
        is PartB.Pg -> Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(44.dp).squish("The one before", sink = 0.9f, tilt = 0f, haptic = "tick") { tap(b.dn) }, contentAlignment = Alignment.Center) { Icon("back", P.ink, 20.dp) }
            Txt(b.l, 15.sp, P.ink, FontWeight.SemiBold, Modifier.weight(1f), lines = 1)
            Box(Modifier.size(44.dp).alpha(if (b.up == null) 0.3f else 1f).then(if (b.up != null) Modifier.squish("The one after", sink = 0.9f, tilt = 0f, haptic = "tick") { tap(b.up) } else Modifier), contentAlignment = Alignment.Center) { Icon("fwd", P.ink, 20.dp) }
        }
        is PartB.Ti -> Tiles(b, tap)
        is PartB.Dot -> Dots(b)
        is PartB.Fo -> Forest(b)
        is PartB.Fi -> Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) { Txt(b.l, 15.sp, P.ink, FontWeight.SemiBold, Modifier.weight(1f)); Spacer(Modifier.width(8.dp)); Tag(b.tag, P.named(b.c)) }
            Spacer(Modifier.height(3.dp)); Runs(b.r, Modifier.fillMaxWidth(), 13.5f, P.soft)
            Spacer(Modifier.height(6.dp)); Forest(b.f)
            if (b.s.isNotBlank()) { Spacer(Modifier.height(4.dp)); Txt(b.s, 13.sp, P.ink2) }
        }
        is PartB.Lk -> SwipeAway(b.l + b.s, b.x, tap) { LinkRow(b, tap) }
        is PartB.Be -> BeanSays(b.l, b.s, b.n)
        is PartB.Gn -> GoneRow(b, tap)
        is PartB.Bm -> Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) { b.s.forEach { (l, m) -> BodySide(l, m, Modifier.weight(1f), tap) } }
        is PartB.Pc -> { val g = remember(b, P) { b.g.mapNotNull { picIn(it, P) } }; if (g.isNotEmpty()) PicRow(g, b.side) }
        is PartB.Sb -> ShareBar(b.s.map { it.first to P.tone(it.second) }, false, "")
        is PartB.Mk -> KeyRow(b.m.map { KeyItem(P.tone(it.first), false, false, true, 1f, it.second) }, false)
        is PartB.En -> Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) { b.w.forEach { Txt(it, 11.5.sp, P.soft, lines = 1, tnum = true) } }
        is PartB.Mt -> Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            if (b.l.isNotEmpty()) Txt(b.l, 13.sp, P.soft, modifier = Modifier.width(132.dp), lines = 1)
            Meter(b.f, P.tone(b.c), Modifier.weight(1f)); if (b.v.isNotEmpty()) { Spacer(Modifier.width(10.dp)); Txt(b.v, 13.sp, P.ink, FontWeight.Bold, Modifier.width(34.dp), lines = 1, tnum = true) }
        }
        is PartB.M2 -> Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp)) { listOf(b.a, b.b).forEach { m -> Column(Modifier.weight(1f)) {
            Txt(m.l, 12.5.sp, P.soft, lines = 1)
            Row(verticalAlignment = Alignment.Bottom) { Tick(m.v, 22.sp, P.ink); Spacer(Modifier.width(4.dp)); Txt(m.u, 12.sp, P.soft, lines = 1, modifier = Modifier.padding(bottom = 3.dp)) }
            Spacer(Modifier.height(5.dp)); Meter(m.f, P.tone(m.c), Modifier.fillMaxWidth())
        } } }
        is PartB.Wk -> Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) { b.r.forEach { d ->
            Column(Modifier.weight(1f).then(d.i?.let { i -> Modifier.squish("${d.l}, ${d.v}", sink = 0.92f) { tap(i) } } ?: Modifier).background(if (d.v.isNotEmpty()) P.move.copy(alpha = 0.16f) else P.bg3, RoundedCornerShape(12.dp))
                .then(if (d.now) Modifier.border(1.5.dp, P.accent, RoundedCornerShape(12.dp)) else Modifier).padding(vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Txt(d.l, 11.sp, P.soft, lines = 1); Txt(d.v.ifEmpty { "·" }, 15.sp, if (d.v.isEmpty()) P.faint else P.ink, FontWeight.Bold, lines = 1) }
        } }
        is PartB.Sk -> Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) { Txt(b.l, 14.5.sp, P.ink, FontWeight.SemiBold); Txt(b.s, 12.sp, P.soft) }
            Spacer(Modifier.width(8.dp)); SparkLine(b.p, P.accent); Spacer(Modifier.width(10.dp)); Txt(b.v, 15.sp, P.named(b.c), FontWeight.Bold, lines = 1, tnum = true)
        }
    }
}

@Composable
private fun Tag(t: String, c: Color) = Box(Modifier.background(c.copy(alpha = 0.14f), RoundedCornerShape(50)).padding(horizontal = 8.dp, vertical = 2.5.dp)) { Txt(t, 11.5.sp, c, FontWeight.SemiBold, lines = 1) }

@Composable
private fun WeekBars(b: PartB.Wb) {
    val P = LocalPalette.current; val moving = LocalMotion.current; val c = P.named(b.c)
    Row(Modifier.fillMaxWidth().height(110.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        b.r.forEachIndexed { i, r ->
            val g = remember { Animatable(if (moving) 0f else r.h) }
            androidx.compose.runtime.LaunchedEffect(r.h) { g.animateTo(r.h, Springs.bouncy()) }
            Column(Modifier.weight(1f).fillMaxHeight().semantics(mergeDescendants = true) { }, horizontalAlignment = Alignment.CenterHorizontally) {
                Txt(r.v, 10.5.sp, P.ink2, lines = 1, tnum = true)
                Canvas(Modifier.weight(1f).fillMaxWidth().padding(vertical = 4.dp)) {
                    val h = max(2.dp.toPx(), size.height * g.value.coerceIn(0f, 1f)); val w = size.width * 0.7f
                    if (r.v.isNotEmpty()) drawRoundRect(if (r.we) c else c.copy(alpha = 0.6f), Offset((size.width - w) / 2, size.height - h), Size(w, h), CornerRadius(w / 4))
                }
                Txt(r.d, 11.5.sp, P.soft, lines = 1)
            }
        }
    }
}

@Composable
private fun Tiles(b: PartB.Ti, tap: (Int) -> Unit) {
    val P = LocalPalette.current
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val cols = if (maxWidth >= 520.dp) 4 else if (maxWidth >= 340.dp) 3 else 2; val gap = 8.dp
        Column(verticalArrangement = Arrangement.spacedBy(gap)) {
            b.s.chunked(cols).forEach { row ->
                Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(gap)) {
                    row.forEach { t ->
                        Column(Modifier.weight(1f).fillMaxHeight().squish("${t.l}, ${t.v} ${t.u}. ${t.chg}", sink = 0.94f) { tap(t.i) }.background(P.bg3, RoundedCornerShape(14.dp)).padding(horizontal = 10.dp, vertical = 9.dp)) {
                            Txt(t.l, 11.5.sp, P.soft, FontWeight.SemiBold, lines = 1)
                            Row(verticalAlignment = Alignment.Bottom) {
                                Tick(t.v, 19.sp, if (t.muted) P.soft else P.ink)
                                if (t.u.isNotBlank()) { Spacer(Modifier.width(3.dp)); Txt(t.u, 11.5.sp, P.soft, lines = 1, modifier = Modifier.padding(bottom = 2.dp)) }
                            }
                            if (t.chg.isNotBlank()) Txt(t.chg, 11.sp, when (t.cls) { "good" -> P.good; "bad" -> P.bad; else -> P.soft }, FontWeight.SemiBold, lines = 2, tnum = true)
                        }
                    }
                    repeat(cols - row.size) { Spacer(Modifier.weight(1f)) }
                }
            }
        }
    }
}

@Composable
private fun Dots(b: PartB.Dot) {
    val P = LocalPalette.current
    BoxWithConstraints(Modifier.fillMaxWidth().semantics { contentDescription = b.l }) {
        val per = if (b.d.size <= 7) 7 else 14
        Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
            b.d.chunked(per).forEach { r -> Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                r.forEach { d -> Canvas(Modifier.size(11.dp)) { val c = if (d == 1) P.good else if (d == 0) P.bad.copy(alpha = 0.55f) else P.soft
                    if (d == 1 || d == 0) drawCircle(c) else drawCircle(c.copy(alpha = if (d == 2) 0.3f else 0.8f), style = Stroke(1.4.dp.toPx())) } }
            } }
        }
    }
}

/** An effect and its 95% interval, against a line at zero. */
@Composable
private fun Forest(f: PartB.Fo) {
    val P = LocalPalette.current; val c = P.named(f.c)
    val g by animateFloatAsState(1f, Springs.medium(), label = "fo")
    Canvas(Modifier.fillMaxWidth().height(14.dp)) {
        val m = max(max(abs(f.lo), abs(f.hi)), 1e-6f) * 1.12f; val y = size.height / 2
        fun x(v: Float) = size.width * (0.5f + v / m * 0.5f)
        drawLine(P.line, Offset(size.width / 2, 0f), Offset(size.width / 2, size.height), 1.5.dp.toPx())
        drawLine(c.copy(alpha = 0.45f), Offset(x(f.at + (f.lo - f.at) * g), y), Offset(x(f.at + (f.hi - f.at) * g), y), 4.dp.toPx(), StrokeCap.Round)
        drawCircle(c, 4.5.dp.toPx(), Offset(x(f.at), y))
    }
}

@Composable
private fun LinkRow(b: PartB.Lk, tap: (Int) -> Unit) {
    val P = LocalPalette.current
    Column(Modifier.fillMaxWidth().squish("${b.l}, ${b.v} ${b.u}. ${b.s}", sink = 0.98f, tilt = 0f) { tap(b.i) }.padding(vertical = 6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (b.c.isNotEmpty()) { Box(Modifier.size(8.dp).background(P.named(b.c), CircleShape)); Spacer(Modifier.width(10.dp)) }
            Column(Modifier.weight(1f)) { Txt(b.l, 15.sp, P.ink, FontWeight.SemiBold); if (b.s.isNotBlank()) Txt(b.s, 12.5.sp, P.soft) }
            if (b.v.isNotBlank()) { Spacer(Modifier.width(8.dp)); Txt(b.v, 16.sp, P.ink, FontWeight.Bold, tnum = true, lines = 1); if (b.u.isNotBlank()) { Spacer(Modifier.width(3.dp)); Txt(b.u, 11.5.sp, P.soft, modifier = Modifier.width(72.dp).takeIf { b.u.length > 10 } ?: Modifier) } }
            Spacer(Modifier.width(6.dp)); Icon("fwd", P.faint, 13.dp)
        }
        // The time in each zone: easy, moderate, vigorous, near your maximum.
        if (b.z.any { it > 0f }) { Spacer(Modifier.height(6.dp)); ShareBar(b.z.mapIndexedNotNull { i, z -> if (z > 0f) z to listOf(P.named("track"), P.good, P.accent, P.bad).getOrElse(i) { P.soft } else null }, true, "") }
    }
}

/** Dragged left far enough, it goes (with Undo): the same swipe as the food diary's. With no [x], only its content;
 *  [row] says which row it is, so the one that takes its place starts at rest. */
@Composable
internal fun SwipeAway(row: Any, x: Int?, tap: (Int) -> Unit, content: @Composable () -> Unit) {
    if (x == null) { content(); return }
    val dx = remember(row) { Animatable(0f) }; val scope = rememberCoroutineScope(); val feel = LocalFeel.current; val gone by rememberUpdatedState { tap(x) }
    Box(Modifier.fillMaxWidth().graphicsLayer { translationX = dx.value; alpha = 1f - (abs(dx.value) / size.width.coerceAtLeast(1f)).coerceIn(0f, 0.8f) }
        .semantics { customActions = listOf(CustomAccessibilityAction("Delete") { gone(); true }) }
        .pointerInput(row) {
            var past = false
            detectHorizontalDragGestures(onDragStart = { past = false },
                onDragEnd = { scope.launch { if (dx.value < -size.width * 0.35f) { feel("swipe"); dx.animateTo(-size.width.toFloat(), Springs.gone()); gone(); delay(600); dx.snapTo(0f) } else dx.animateTo(0f, Springs.bouncy()) } },
                onDragCancel = { scope.launch { dx.animateTo(0f, Springs.bouncy()) } }) { ch, d ->
                ch.consume(); val v = (dx.value + d).coerceAtMost(0f); val now = v < -size.width * 0.35f
                if (now != past) { past = now; feel("detent") }
                scope.launch { dx.snapTo(v) }
            }
        }) { content() }
}

@Composable
private fun GoneRow(b: PartB.Gn, tap: (Int) -> Unit) = SwipeAway(b.l + b.s, b.i, tap) { val P = LocalPalette.current
    Column(Modifier.fillMaxWidth().padding(vertical = 6.dp)) { Txt(b.l, 15.sp, P.ink, FontWeight.SemiBold); Txt(b.s, 12.5.sp, P.soft) } }

@Composable
private fun Meter(f: Float, c: Color, m: Modifier) {
    val P = LocalPalette.current; val g by animateFloatAsState(f, Springs.medium(), label = "mt")
    Canvas(m.height(7.dp)) { val r = CornerRadius(size.height / 2); drawRoundRect(P.bg3, cornerRadius = r); if (g > 0f) drawRoundRect(c, size = Size((size.width * g).coerceAtLeast(size.height), size.height), cornerRadius = r) }
}

@Composable
private fun SparkLine(p: List<Float>, c: Color) = Canvas(Modifier.size(80.dp, 24.dp)) {
    val lo = p.min(); val d = (p.max() - lo).takeIf { it > 0f } ?: 1f; val e = 3.dp.toPx()
    val path = Path().apply { p.forEachIndexed { i, v -> val x = i / (p.size - 1f).coerceAtLeast(1f) * size.width; val y = size.height - e - (v - lo) / d * (size.height - 2 * e); if (i == 0) moveTo(x, y) else lineTo(x, y) } }
    drawPath(path, c, style = Stroke(1.8.dp.toPx(), cap = StrokeCap.Round))
}

/** The body from one side: each muscle shaded by its sets this week, and tapped for its figures. */
@Composable
private fun BodySide(l: String, m: List<PartB.Mus>, mod: Modifier, tap: (Int) -> Unit) {
    val P = LocalPalette.current; val h = if (l == "Front") 212f else 230f
    fun fill(x: PartB.Mus) = when (x.lv) { -1 -> P.named("track"); 0 -> P.bg3; 1 -> P.tone("move:25"); 2 -> P.tone("move:50"); 3 -> P.tone("move:80"); else -> P.good }
    // The outline is drawn from −4 to 104 across and −4 down, as the figures it was traced from.
    Canvas(mod.aspectRatio(108f / h).semantics { contentDescription = l }.pointerInput(m) {
        detectTapGestures { at -> val k = size.width / 108f; val x = at.x / k - 4; val y = at.y / k - 4; m.firstOrNull { it.i != null && it.pts.any { q -> inside(q, x, y) } }?.i?.let(tap) }
    }) {
        val k = size.width / 108f
        withTransform({ scale(k, k, Offset.Zero); translate(4f, 4f) }) {
            m.forEach { x -> drawPath(x.path, fill(x), alpha = if (x.dim) 0.45f else 1f); if (x.on) drawPath(x.path, P.ink, style = Stroke(1.4f)) }
        }
    }
}
private fun inside(q: List<Offset>, x: Float, y: Float): Boolean {
    var hit = false; var j = q.size - 1
    for (i in q.indices) { val a = q[i]; val b = q[j]; if ((a.y > y) != (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) hit = !hit; j = i }
    return hit
}

/** A drawing from the core (core/Text.kt Pic), its colours in today's theme. */
private fun picIn(o: JSONObject, P: Palette): PicSvg? = runCatching {
    val w = o.getDouble("w").toFloat(); val h = o.getDouble("h").toFloat(); val fit = o.optBoolean("fit"); val a = o.getJSONArray("s")
    val s = (0 until a.length()).map { val x = a.getJSONObject(it)
    fun col(k: String) = if (x.isNull(k)) null else P.tone(x.getString(k))
    fun f(k: String, d: Double) = x.optDouble(k, d).toFloat()
        PicShape(x.optString("d").takeIf { d -> d.isNotEmpty() }?.let { d -> PathParser().parsePathString(d).toPath() }, x.optString("tx"), f("x", 0.0), f("y", 0.0), x.optString("an", "start"), f("fs", 10.0), false,
            col("f"), col("s"), f("w", 0.0), !fit, StrokeCap.Butt, StrokeJoin.Round, if (x.optBoolean("dash")) floatArrayOf(3f, 4f) else null, f("o", 1.0), 1f) }
    PicSvg(floatArrayOf(0f, 0f, w, h), !fit, if (fit) w else 600f, if (fit) h else h * 1.15f * (600f / 360f).coerceAtMost(1.2f), o.optString("l"), s)
}.getOrNull()
