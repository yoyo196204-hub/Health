package app.health

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONArray
import org.json.JSONObject

// ---------- the figures, as the page hands them over (native.js shellYou) ----------

data class YNumV(val href: String, val l: String, val v: String, val u: String, val hi: Boolean, val s: String)
data class YTileV(val href: String, val l: String, val s: String, val warn: Boolean, val icon: String)
data class YGroupV(val h: String, val tiles: List<YTileV>)
data class StaleV(val t: String, val b: String, val href: String)

class YouData(val eyebrow: String, val stale: StaleV?, val nums: List<YNumV>, val note: String, val groups: List<YGroupV>, val build: String) {
    companion object {
        private fun <T> JSONArray?.each(f: (JSONObject) -> T?): List<T> = if (this == null) emptyList() else (0 until length()).mapNotNull { i -> optJSONObject(i)?.let(f) }
        fun of(o: JSONObject): YouData = YouData(
            o.optString("eyebrow"),
            o.optJSONObject("stale")?.let { StaleV(it.optString("t"), it.optString("b"), it.optString("href", "#set-data")) },
            o.optJSONArray("nums").each { YNumV(it.optString("href"), it.optString("l"), it.optString("v", "–"), it.optString("u"), it.optBoolean("hi"), it.optString("s")) },
            o.optString("note"),
            o.optJSONArray("groups").each { g -> YGroupV(g.optString("h"), g.optJSONArray("tiles").each { YTileV(it.optString("href"), it.optString("l"), it.optString("s"), it.optBoolean("warn"), it.optString("icon")) }) },
            o.optString("build"),
        )
    }
}

// ---------- the way in, on every native screen ----------

/** Whether the backup needs you: the dot on the face at the top of every screen. */
val LocalYouDue = androidx.compose.runtime.compositionLocalOf { false }

/** You and your settings: the round face at the top right of every screen, with a dot while the backup needs you. */
@Composable
fun YouButton(go: (Go) -> Unit, modifier: Modifier = Modifier) {
    val P = LocalPalette.current; val due = LocalYouDue.current
    Box(modifier.size(40.dp).squish("You and your settings", sink = 0.88f) { go(Go.href("#me")) }) {
        Box(Modifier.fillMaxSize().background(P.bg3, CircleShape), contentAlignment = Alignment.Center) { Icon("person", P.ink2, 20.dp, 1.9f) }
        if (due) Box(Modifier.align(Alignment.TopEnd).size(11.dp).background(P.bg, CircleShape).padding(2.dp).background(P.bad, CircleShape))
    }
}

// ---------- the screen ----------

/**
 * You, drawn natively: who the plan is for, the targets it set (each opens its reasoning), and every setting as a tile
 * with its state in two or three words. A pulsing dot marks the one that needs you. Each setting's page is the page's.
 */
@Composable
fun YouScreen(d: YouData, again: Int, go: (Go) -> Unit) {
    val P = LocalPalette.current
    val scroll = rememberScrollState()
    LaunchedEffect(again) { if (again > 0) scroll.animateScrollTo(0, Springs.heavy()) }
    Column(
        Modifier.fillMaxSize().verticalScroll(scroll).padding(horizontal = 16.dp).padding(top = 10.dp, bottom = 64.dp + 100.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(Modifier.size(40.dp).arrive(0).squish("Back", sink = 0.88f) { go(Go.act("meback")) }.background(P.bg3, CircleShape), contentAlignment = Alignment.Center) {
            Icon("back", P.ink, 20.dp, 2f)
        }
        Hero(d, Modifier.arrive(1))
        d.stale?.let { StaleRow(it, go, Modifier.arrive(2)) }
        Targets(d, go, Modifier.arrive(3))
        d.groups.forEachIndexed { i, g -> Group(g, go, Modifier.arrive(4 + i)) }
        if (d.build.isNotBlank()) Box(Modifier.fillMaxWidth().padding(top = 6.dp, start = 12.dp, end = 12.dp).arrive(8), contentAlignment = Alignment.Center) { Txt(d.build, 11.5.sp, P.faint) }
    }
}

/** The face: a soft ring that breathes slowly round it, and who the plan is for. */
@Composable
private fun Hero(d: YouData, modifier: Modifier) {
    val P = LocalPalette.current; val moving = LocalMotion.current
    val breath = if (moving) rememberInfiniteTransition(label = "you").animateFloat(0f, 1f, infiniteRepeatable(tween(4200), RepeatMode.Reverse), label = "b")
        else remember { mutableFloatStateOf(0.5f) }
    Row(modifier.fillMaxWidth().padding(horizontal = 2.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(76.dp), contentAlignment = Alignment.Center) {
            Canvas(Modifier.fillMaxSize()) {
                val b = breath.value
                drawCircle(Brush.sweepGradient(listOf(P.accent, P.body, P.sleep, P.accent)), size.minDimension / 2 - 2.dp.toPx(), style = Stroke(2.5.dp.toPx()), alpha = 0.55f + 0.35f * b)
            }
            Box(
                Modifier.size(62.dp).graphicsLayer { val s = 0.98f + 0.03f * breath.value; scaleX = s; scaleY = s }
                    .background(Brush.linearGradient(listOf(P.accent.copy(alpha = 0.22f), P.body.copy(alpha = 0.22f))), CircleShape),
                contentAlignment = Alignment.Center,
            ) { Icon("person", P.ink, 30.dp, 1.8f) }
        }
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
            Txt("You", 30.sp, P.ink, FontWeight.Bold, spacing = (-0.5).sp)
            Txt(d.eyebrow, 13.5.sp, P.soft, FontWeight.Medium, tnum = true)
        }
    }
}

@Composable
private fun StaleRow(s: StaleV, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current
    Row(
        modifier.fillMaxWidth().squish("${s.t} ${s.b}", sink = 0.98f) { go(Go.href(s.href)) }
            .card().background(P.bad.copy(alpha = if (P.dark) 0.14f else 0.08f), RoundedCornerShape(22.dp)).padding(14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Chip("box", P.bad, waiting = true, size = 34.dp)
        Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
            Txt(s.t, 13.5.sp, P.ink, FontWeight.SemiBold)
            if (s.b.isNotBlank()) Txt(s.b, 12.5.sp, P.bad, FontWeight.SemiBold)
        }
        Icon("fwd", P.faint, 16.dp)
    }
}

/** The targets the plan set: the two that steer each day large, the rest in a grid. Each opens its reasoning. */
@Composable
private fun Targets(d: YouData, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current
    Column(modifier.fillMaxWidth().card().padding(14.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(start = 2.dp, bottom = 10.dp)) {
            Box(Modifier.weight(1f)) { Eyebrow("Your targets") }
            Txt("Tap one for why", 11.5.sp, P.faint, lines = 1)
        }
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val gap = 8.dp; val full = maxWidth; val cols = if (full >= 360.dp) 3 else 2
            Column(verticalArrangement = Arrangement.spacedBy(gap)) {
                val hi = d.nums.filter { it.hi }; val rest = d.nums.filter { !it.hi }
                Grid(hi, 2, full, gap) { n, w, m -> Num(n, w, go, m) }
                Grid(rest, cols, full, gap) { n, w, m -> Num(n, w, go, m) }
            }
        }
        if (d.note.isNotBlank()) { Spacer(Modifier.height(10.dp)); Txt(d.note, 12.sp, P.soft) }
    }
}

/** Items in rows of n, each row as tall as its tallest. */
@Composable
private fun <T> Grid(items: List<T>, n: Int, width: Dp, gap: Dp, cell: @Composable (T, Dp, Modifier) -> Unit) {
    if (items.isEmpty()) return
    val w = (width - gap * (n - 1)) / n
    Column(verticalArrangement = Arrangement.spacedBy(gap)) {
        items.chunked(n).forEach { row ->
            Row(Modifier.height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(gap)) { row.forEach { cell(it, w, Modifier.fillMaxHeight()) } }
        }
    }
}

private fun numColour(P: Palette, href: String): Color = when (href.removePrefix("#why-")) {
    "kcal", "burn" -> P.fuel; "protein", "spread" -> P.pro; "fibre" -> P.named("fibre"); "steps" -> P.move; "zones" -> P.heart; else -> P.soft
}

@Composable
private fun Num(n: YNumV, w: Dp, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current; val c = numColour(P, n.href)
    Column(
        modifier.width(w).squish("${n.l}, ${n.v} ${n.u}", sink = 0.93f) { go(Go.href(n.href)) }
            .background(c.copy(alpha = if (P.dark) 0.12f else 0.08f), RoundedCornerShape(16.dp)).padding(horizontal = 11.dp, vertical = 10.dp),
    ) {
        Txt(n.l, 11.5.sp, P.soft, FontWeight.SemiBold, lines = 1)
        Spacer(Modifier.height(3.dp))
        Row(verticalAlignment = Alignment.Bottom) {
            Tick(n.v, if (n.hi) 26.sp else 18.sp, P.ink)
            if (n.u.isNotBlank()) { Spacer(Modifier.width(3.dp)); Txt(n.u, 11.5.sp, P.soft, lines = 1, modifier = Modifier.padding(bottom = 2.dp)) }
        }
        if (n.s.isNotBlank()) Txt(n.s, 10.5.sp, P.faint, lines = 2)
    }
}

private fun tileColour(P: Palette, icon: String): Color = when (icon) {
    "goal", "box", "bell" -> P.fuel; "lift", "watch" -> P.move; "person" -> P.body; "link", "book" -> P.sleep; "checks" -> P.good; "list" -> P.pro; else -> P.soft
}

/** A group of settings as one card: a row each, with its picture, its name and where it stands. */
@Composable
private fun Group(g: YGroupV, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current
    Column(modifier.fillMaxWidth()) {
        Box(Modifier.padding(start = 4.dp, top = 6.dp, bottom = 8.dp)) { Eyebrow(g.h) }
        Column(Modifier.fillMaxWidth().card().padding(vertical = 6.dp)) {
            g.tiles.forEachIndexed { i, t ->
                if (i > 0) Box(Modifier.padding(start = 62.dp).fillMaxWidth().height(1.dp).background(P.line))
                SetRow(t, go)
            }
        }
    }
}

@Composable
private fun SetRow(t: YTileV, go: (Go) -> Unit) {
    val P = LocalPalette.current; val moving = LocalMotion.current
    val pulse = if (t.warn && moving) rememberInfiniteTransition(label = "warn").animateFloat(0f, 1f, infiniteRepeatable(tween(1600), RepeatMode.Restart), label = "p")
        else remember { mutableFloatStateOf(0f) }
    Row(Modifier.fillMaxWidth().squish("${t.l}: ${t.s}", sink = 0.98f, tilt = 0f) { go(Go.href(t.href)) }.padding(horizontal = 14.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Chip(t.icon, if (t.warn) P.bad else tileColour(P, t.icon), size = 36.dp)
        Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
            Txt(t.l, 15.5.sp, P.ink, FontWeight.SemiBold, lines = 1)
            Txt(t.s, 12.5.sp, if (t.warn) P.bad else P.soft, lines = 1)
        }
        if (t.warn) Box(Modifier.size(18.dp), contentAlignment = Alignment.Center) {
            Canvas(Modifier.fillMaxSize()) { val p = pulse.value; drawCircle(P.bad.copy(alpha = (1f - p) * 0.4f), size.minDimension / 2 * (0.35f + 0.65f * p)) }
            Box(Modifier.size(8.dp).background(P.bad, CircleShape))
        }
        Icon("fwd", P.faint, 16.dp)
    }
}
