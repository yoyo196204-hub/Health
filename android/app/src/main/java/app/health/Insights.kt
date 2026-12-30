package app.health

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONArray
import org.json.JSONObject
import java.text.NumberFormat
import kotlin.math.roundToInt

// ---------- the figures, as the page hands them over (native.js shellInsights) ----------

data class ChgV(val t: String, val cls: String, val was: String = "")
data class TileV(val href: String, val l: String, val v: String, val u: String, val muted: Boolean, val chg: ChgV?, val sureF: Float?, val sureL: String, val fs: String)
data class BItemV(val href: String, val t: String, val v: String, val lv: Int, val chg: ChgV?)
data class BListV(val cls: String, val h: String, val of: String, val empty: String, val items: List<BItemV>)
data class KeepV(val href: String, val t: String, val s: String, val arr: String)
data class NavV(val t: String, val s: String, val href: String)
data class BriefV(
    val range: String, val tiles: List<TileV>, val lists: List<BListV>, val keep: List<KeepV>, val keepMore: String, val keepEmpty: String,
    val gaps: List<NavV>, val lines: List<NavV>, val grades: LinkV?,
)
data class BStatV(val v: String, val u: String, val l: String, val s: String)
data class AheadV(val l: String, val togo: String, val date: String, val span: String)
data class BodyV(
    val chart: ChartV?, val empty: String, val gap: String, val stats: List<BStatV>, val read: String, val flag: Boolean, val waist: LinkV?,
    val ahead: List<AheadV>, val rate: String, val project: LinkV?, val how: LinkV?, val weights: List<HistV>, val waists: List<HistV>,
)

class InsightsData(
    val sub: String, val parts: List<Pair<String, String>>, val due: DueV?, val checksBad: Boolean, val checksT: String, val checksS: String,
    val brief: BriefV?, val body: BodyV?, val page: PageData? = null, val deep: String = "",
) {
    companion object {
        private fun <T> JSONArray?.each(f: (JSONObject) -> T?): List<T> = if (this == null) emptyList() else (0 until length()).mapNotNull { i -> optJSONObject(i)?.let(f) }
        private fun link(o: JSONObject?): LinkV? = o?.let { LinkV(it.optString("t"), it.optString("href")) }
        private fun chg(o: JSONObject?): ChgV? = o?.let { ChgV(it.optString("t"), it.optString("cls"), it.optString("was")) }
        private fun hist(a: JSONArray?): List<HistV> = a.each { HistV(it.optString("k"), it.optString("d"), it.optString("t")) }

        fun of(o: JSONObject): InsightsData {
            val parts = o.optJSONArray("parts")?.let { a -> (0 until a.length()).mapNotNull { i -> a.optJSONArray(i)?.let { it.optString(0) to it.optString(1) } } }.orEmpty()
            val ck = o.optJSONObject("checks") ?: JSONObject()
            val brief = o.optJSONObject("brief")?.let { b ->
                val k = b.optJSONObject("keep") ?: JSONObject()
                BriefV(
                    b.optString("range"),
                    b.optJSONArray("tiles").each { t ->
                        val s = t.optJSONObject("sure")
                        TileV(t.optString("href"), t.optString("l"), t.optString("v", "–"), t.optString("u"), t.optBoolean("muted"), chg(t.optJSONObject("chg")),
                            s?.optDouble("f")?.toFloat()?.takeIf { it.isFinite() }, s?.optString("l") ?: "", t.optString("fs"))
                    },
                    b.optJSONArray("lists").each { l ->
                        BListV(l.optString("cls"), l.optString("h"), l.optString("of"), l.optString("empty"),
                            l.optJSONArray("items").each { x -> BItemV(x.optString("href"), x.optString("t"), x.optString("v"), x.optInt("lv"), chg(x.optJSONObject("chg"))) })
                    },
                    k.optJSONArray("items").each { x -> KeepV(x.optString("href"), x.optString("t"), x.optString("s"), x.optString("arr")) }, k.optString("more"), k.optString("empty"),
                    b.optJSONArray("gaps").each { x -> NavV(x.optString("t"), x.optString("s"), x.optString("href")) }, b.optJSONArray("lines").each { x -> NavV(x.optString("t"), x.optString("s"), x.optString("href")) }, link(b.optJSONObject("grades")),
                )
            }
            val body = o.optJSONObject("body")?.let { b ->
                BodyV(
                    HeartData.chart(b.optJSONObject("chart")), b.optString("empty"), b.optString("gap"),
                    b.optJSONArray("stats").each { s -> BStatV(s.optString("v"), s.optString("u"), s.optString("l"), s.optString("s")) },
                    b.optString("read"), b.optBoolean("flag"), link(b.optJSONObject("waist")),
                    b.optJSONArray("ahead").each { a -> AheadV(a.optString("l"), a.optString("togo"), a.optString("date"), a.optString("span")) },
                    b.optString("rate"), link(b.optJSONObject("project")), link(b.optJSONObject("how")), hist(b.optJSONArray("weights")), hist(b.optJSONArray("waists")),
                )
            }
            return InsightsData(
                o.optString("sub", "brief"), parts, HeartData.due(o.optJSONObject("due")), ck.optBoolean("bad"), ck.optString("t", "Data checks"), ck.optString("s"), brief, body,
                o.optJSONObject("page")?.let { PageData.of(it) }?.takeIf { it.blocks.isNotEmpty() }, o.optString("deep"),
            )
        }
    }
}

// ---------- the screen ----------

/**
 * Insights, drawn natively: the Brief (the week in six tiles, then four weeks in three lists) and the Body (the scale
 * and its trend, read with a finger, and where the trend leads). Long run and Links, and the full Eating, Week and
 * Tests a tile opens, are the page's own cards read off it and drawn here, under the same switch.
 */
@Composable
fun InsightsScreen(d: InsightsData, again: Int, go: (Go) -> Unit) {
    val moving = LocalMotion.current
    // The part shown follows a tap at once; the page is told, and its answer only moves it when it differs.
    var sub by remember { mutableStateOf(d.sub) }
    LaunchedEffect(d.sub) { sub = d.sub }
    fun pick(v: String) { if (v != sub) { if (v == "brief" || v == "body") sub = v; go(Go.act("sub", "t" to "review", "v" to v)) } }

    // Eating, Week and Tests open from the Brief, so the switch stays on Brief and a row leads back to it.
    val deep = d.deep.takeIf { it.isNotEmpty() && sub == d.sub && d.parts.none { p -> p.first == sub } }
    Headed("Insights", again = again, part = sub, over = "What your data says", trail = { YouButton(go) }, pin = { Seg(d.parts, if (deep != null) "brief" else sub) { pick(it) } }) {
        Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 64.dp + 100.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (d.checksBad && sub == "brief") ChecksRow(d, go, Modifier.arrive(1))
            if (deep != null) Row(Modifier.squish("Back to the Brief") { pick("brief") }.padding(horizontal = 4.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon("back", LocalPalette.current.accent, 18.dp)
                Txt("Brief · $deep", 14.sp, LocalPalette.current.accent, FontWeight.SemiBold)
            }
            d.due?.let { DueCardF(it, FoodActs(go, { _, _, _ -> }, { _, _, _ -> }), Modifier.arrive(2)) }
            AnimatedContent(
                targetState = sub, label = "sub",
                transitionSpec = {
                    // Left to right as the switch reads; a part a tile opens sits just after the Brief.
                    fun at(v: String) = d.parts.indexOfFirst { it.first == v }.let { if (it >= 0) it.toFloat() else 0.5f }
                    beside(if (at(targetState) >= at(initialState)) 1 else -1, moving)
                },
            ) { s ->
                Cards(head = if (s == "brief") 1 else 0) {
                    if (s == "body") d.body?.let { BodyCard(it, go, Modifier.arrive(3)) }
                    else if (s != "brief") d.page?.let { PgCards(it, go, from = 3) }
                    else d.brief?.let { b ->
                        WeekTiles(b, go, Modifier.arrive(3))
                        BriefCard(b, go, Modifier.arrive(4))
                        b.lines.forEachIndexed { i, l -> NavRow(l, if (l.href.endsWith("tests")) "spark" else "insight", go, Modifier.arrive(5 + i)) }
                    }
                    if (!d.checksBad && (s == "brief" || s == "body")) ChecksRow(d, go, Modifier.arrive(7))
                }
            }
        }
    }
}

// ---------- numbers ----------

private val NUM = Regex("^([+−-]?)([\\d,]*\\.?\\d+)$")

/** A figure that counts up to itself when it first shows and rolls to a new value after: "1,953", "92.1", "+58". Anything else is shown as it is. */
@Composable
internal fun Tick(v: String, size: TextUnit, color: Color, weight: FontWeight = FontWeight.Bold) {
    val m = NUM.find(v.trim()); val moving = LocalMotion.current
    if (m == null) { Txt(v, size, color, weight, tnum = true, lines = 1); return }
    val (sg, body) = m.destructured
    val dp = body.substringAfter('.', "").length; val grouped = body.contains(',')
    val n = body.replace(",", "").toFloatOrNull() ?: run { Txt(v, size, color, weight, tnum = true, lines = 1); return }
    val fresh = LocalFresh.current; val a = remember { Animatable(if (moving && fresh) 0f else n) }
    LaunchedEffect(n) { if (moving) a.animateTo(n, Springs.count()) else a.snapTo(n) }
    val f = remember(dp, grouped) { NumberFormat.getNumberInstance(java.util.Locale.UK).apply { minimumFractionDigits = dp; maximumFractionDigits = dp; isGroupingUsed = grouped } }
    Txt(sg + f.format(if (dp == 0) a.value.roundToInt().toDouble() else a.value.toDouble()), size, color, weight, tnum = true, lines = 1)
}

/** A change against the week before, as a small tinted pill: better, worse, level or new. */
@Composable
private fun ChangePill(c: ChgV, small: Boolean = false) {
    val P = LocalPalette.current
    val col = when (c.cls) { "good" -> P.good; "bad" -> P.bad; "new" -> P.accent; else -> P.soft }
    val moving = LocalMotion.current
    // The arrow nods once in its own direction as it arrives.
    val nod = remember { Animatable(if (moving && (c.cls == "good" || c.cls == "bad")) 1f else 0f) }
    LaunchedEffect(c.t) { if (nod.value > 0f) nod.animateTo(0f, Springs.bouncy()) }
    val up = c.t.startsWith("↑") || c.t.startsWith("+")
    Box(
        Modifier.graphicsLayer { translationY = nod.value * (if (up) 5f else -5f) * density }
            .background(col.copy(alpha = if (c.cls == "same") 0.10f else 0.14f), RoundedCornerShape(50)).padding(horizontal = if (small) 7.dp else 8.dp, vertical = 2.5.dp),
    ) { Txt(c.t, if (small) 11.sp else 11.5.sp, col, FontWeight.SemiBold, lines = 1, tnum = true) }
}

// ---------- the brief ----------

/** The six figures of the last week, each against the week before, each one tap from where it is read in full. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun WeekTiles(b: BriefV, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current
    Column(modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 2.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.weight(1f)) { Eyebrow(b.range) }
            Txt("Any week ›", 12.5.sp, P.accent, FontWeight.SemiBold, lines = 1, modifier = Modifier.squish("Any week") { go(Go.href("#review-week")) }.padding(start = 8.dp, top = 6.dp, bottom = 6.dp))
        }
        Spacer(Modifier.height(6.dp))
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val cols = if (maxWidth >= 380.dp) 3 else 2; val gap = 8.dp
            val w = (maxWidth - gap * (cols - 1)) / cols
            // Row by row, each as tall as its tallest tile.
            Column(verticalArrangement = Arrangement.spacedBy(gap)) {
                b.tiles.chunked(cols).forEachIndexed { r, row ->
                    Row(Modifier.height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(gap)) {
                        row.forEachIndexed { i, t -> Tile(t, w, go, Modifier.fillMaxHeight().arrive(3 + r * cols + i)) }
                    }
                }
            }
        }
    }
}

private fun tileColour(P: Palette, t: TileV): Color = when (t.l) {
    "Weight" -> P.body; "You burn", "Calories" -> P.fuel; "Protein" -> P.pro; "Steps" -> P.move; "Sleep" -> P.sleep; else -> P.accent
}

@Composable
private fun Tile(t: TileV, w: Dp, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current; val c = tileColour(P, t)
    Column(
        modifier.width(w).squish("${t.l}, ${t.v} ${t.u}. ${t.chg?.t ?: t.fs}", sink = 0.94f) { go(Go.href(t.href)) }.card()
            .padding(start = 12.dp, end = 10.dp, top = 11.dp, bottom = 11.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(7.dp).background(if (t.muted) P.faint else c, CircleShape))
            Spacer(Modifier.width(6.dp))
            Txt(t.l, 11.5.sp, P.soft, FontWeight.SemiBold, lines = 1)
        }
        Spacer(Modifier.height(5.dp))
        Row(verticalAlignment = Alignment.Bottom) {
            Tick(t.v, 21.sp, if (t.muted) P.soft else P.ink)
            if (t.u.isNotBlank()) { Spacer(Modifier.width(3.dp)); Txt(t.u, 12.sp, P.soft, lines = 1, modifier = Modifier.padding(bottom = 2.dp)) }
        }
        Spacer(Modifier.height(5.dp))
        if (t.chg != null) ChangePill(t.chg, small = true)
        if (t.sureF != null) SureBar(t.sureF, t.sureL)
        if (t.fs.isNotBlank()) Txt(t.fs, 10.5.sp, P.faint, lines = 2)
    }
}

/** Four weeks in short: how many lines each list holds, and the first of them. It opens into every line. */
@Composable
private fun BriefCard(b: BriefV, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current
    StoryCard("in-brief", "Last 4 weeks. Open", modifier.fillMaxWidth(), { BriefStory(b, go) }) {
        Column(Modifier.padding(16.dp)) {
            StoryTitle("insight", P.sleep, "Last 4 weeks", "what to change, and what to keep")
            val rows = b.lists.map { l -> listOf(if (l.cls == "cut") "↓" else "↑", l.h, l.items.size.toString(), l.items.firstOrNull()?.t ?: l.empty) to if (l.cls == "cut") P.mid else P.good } +
                (listOf("✓", "Keep", (b.keep.size + (b.keepMore.filter(Char::isDigit).toIntOrNull() ?: 0)).toString(), b.keep.joinToString(", ") { it.t }.ifEmpty { b.keepEmpty }) to P.accent) +
                if (b.gaps.isEmpty()) emptyList() else listOf(listOf("?", "Not logged", b.gaps.size.toString(), b.gaps.joinToString(", ") { it.t }) to P.mid)
            rows.forEach { (r, c) ->
                Spacer(Modifier.height(10.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    ListHead(r[0], c, r[1], if (r[2] == "0") "" else r[2])
                    Txt(r[3], 12.5.sp, P.soft, lines = 1, modifier = Modifier.padding(start = 10.dp).weight(1f))
                }
            }
        }
    }
}

/** Four weeks in three lists: what to do more of, what to cut down, what to keep. Each line opens its evidence. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun BriefStory(b: BriefV, go: (Go) -> Unit) {
    val P = LocalPalette.current
    Column(Modifier.fillMaxWidth()) {
        CardTitle("insight", P.sleep, "Last 4 weeks", b.grades, go)
        var n = 0
        b.lists.forEach { l ->
            Spacer(Modifier.height(14.dp))
            ListHead(if (l.cls == "cut") "↓" else "↑", if (l.cls == "cut") P.mid else P.good, l.h, l.of)
            if (l.items.isEmpty()) Txt(l.empty, 12.5.sp, P.soft, modifier = Modifier.padding(top = 6.dp, start = 2.dp))
            l.items.forEach { x -> BriefRow(x, n++, go) }
        }
        Spacer(Modifier.height(14.dp))
        ListHead("✓", P.accent, "Keep", "")
        Spacer(Modifier.height(8.dp))
        if (b.keep.isEmpty()) Txt(b.keepEmpty, 12.5.sp, P.soft, modifier = Modifier.padding(start = 2.dp))
        else FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            b.keep.forEachIndexed { i, k ->
                Row(
                    Modifier.arrive(6 + i).squish("${k.t}: ${k.s}", sink = 0.92f) { go(Go.href(k.href)) }
                        .background(P.good.copy(alpha = if (P.dark) 0.16f else 0.11f), RoundedCornerShape(50)).padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Txt(k.t, 13.sp, P.ink, FontWeight.SemiBold, lines = 1)
                    if (k.arr.isNotBlank()) { Spacer(Modifier.width(4.dp)); Txt(k.arr, 12.sp, P.mid, FontWeight.Bold, lines = 1) }
                }
            }
            if (b.keepMore.isNotBlank()) Txt(b.keepMore, 12.5.sp, P.soft, FontWeight.SemiBold, lines = 1)
        }
        if (b.gaps.isNotEmpty()) {
            Spacer(Modifier.height(16.dp)); ListHead("?", P.mid, "Not logged", "")
            b.gaps.forEachIndexed { i, x ->
                Row(Modifier.fillMaxWidth().arrive(6 + i).squish("${x.t}. ${x.s}", sink = 0.98f, tilt = 0f) { go(Go.href(x.href)) }.padding(start = 30.dp, top = 9.dp, bottom = 9.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) { Txt(x.t, 14.sp, P.ink, FontWeight.SemiBold); Txt(x.s, 12.5.sp, P.soft) }
                    Icon("fwd", P.faint, 14.dp)
                }
            }
        }
    }
}

@Composable
private fun ListHead(glyph: String, c: Color, h: String, of: String) {
    val P = LocalPalette.current
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(22.dp).background(c.copy(alpha = 0.15f), CircleShape), contentAlignment = Alignment.Center) { Txt(glyph, 12.sp, c, FontWeight.Bold, lines = 1) }
        Spacer(Modifier.width(8.dp))
        Txt(h, 14.sp, P.ink, FontWeight.Bold, lines = 1)
        if (of.isNotBlank()) { Spacer(Modifier.width(6.dp)); Txt(of, 12.sp, P.soft, lines = 1) }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun BriefRow(x: BItemV, i: Int, go: (Go) -> Unit) {
    val P = LocalPalette.current
    Row(
        Modifier.fillMaxWidth().arrive(4 + i).squish("${x.t}, ${x.v}. ${x.chg?.was?.ifBlank { x.chg.t } ?: ""}", sink = 0.98f, tilt = 0f) { go(Go.href(x.href)) }
            .padding(start = 30.dp, top = 9.dp, bottom = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Txt(x.t, 14.5.sp, P.ink, FontWeight.SemiBold, lines = 1)
            Spacer(Modifier.height(3.dp))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Txt(x.v, 12.5.sp, P.soft, tnum = true)
                x.chg?.let { ChangePill(it, small = true) }
            }
        }
        if (x.lv > 0) { Spacer(Modifier.width(10.dp)); Grade(x.lv) }
        Spacer(Modifier.width(6.dp))
        Icon("fwd", P.faint, 14.dp)
    }
}

/** The grade of the evidence behind a line: 1 trials or meta-analyses (filled), 2 cohorts (ringed), 3 smaller (faint). */
@Composable
private fun Grade(lv: Int) {
    val P = LocalPalette.current
    val m = Modifier.size(22.dp)
    Box(
        when (lv) {
            1 -> m.background(P.accent.copy(alpha = 0.9f), CircleShape)
            2 -> m.border(1.5.dp, P.accent.copy(alpha = 0.75f), CircleShape)
            else -> m.border(1.dp, P.faint, CircleShape)
        },
        contentAlignment = Alignment.Center,
    ) { Txt("$lv", 11.sp, if (lv == 1) P.onAccent else if (lv == 2) P.accent else P.faint, FontWeight.Bold, lines = 1) }
}

@Composable
private fun NavRow(l: NavV, icon: String, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current
    Row(modifier.fillMaxWidth().squish(l.t, sink = 0.98f) { go(Go.href(l.href)) }.card().padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
        Chip(icon, P.sleep, size = 34.dp)
        Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
            Txt(l.t, 14.5.sp, P.ink, FontWeight.SemiBold)
            if (l.s.isNotBlank()) Txt(l.s, 12.5.sp, P.soft)
        }
        Icon("fwd", P.faint, 16.dp)
    }
}

/** Data checks: at the top, and breathing, only while one is off; otherwise one quiet row at the bottom. */
@Composable
private fun ChecksRow(d: InsightsData, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current; val moving = LocalMotion.current
    val pulse = if (d.checksBad && moving) rememberInfiniteTransition(label = "ck").animateFloat(0f, 1f, infiniteRepeatable(tween(1600), RepeatMode.Restart), label = "p")
        else remember { mutableStateOf(0f) }
    Row(
        modifier.fillMaxWidth().card().then(if (d.checksBad) Modifier.background(P.bad.copy(alpha = if (P.dark) 0.14f else 0.08f), RoundedCornerShape(22.dp)) else Modifier)
            .squish("${d.checksT}: ${d.checksS}", sink = 0.98f) { go(Go.href("#set-checks")) }.padding(14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(34.dp), contentAlignment = Alignment.Center) {
            if (d.checksBad) Canvas(Modifier.fillMaxSize()) {
                val p = pulse.value
                drawCircle(P.bad.copy(alpha = (1f - p) * 0.35f), size.minDimension / 2 * (0.4f + 0.6f * p))
            }
            Box(Modifier.size(10.dp).background(if (d.checksBad) P.bad else P.good, CircleShape))
        }
        Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
            Txt(d.checksT, 14.5.sp, P.ink, FontWeight.SemiBold)
            Txt(d.checksS, 12.5.sp, if (d.checksBad) P.bad else P.soft)
        }
        Icon("fwd", P.faint, 16.dp)
    }
}

// ---------- the body ----------

@Composable
private fun BodyCard(b: BodyV, go: (Go) -> Unit, modifier: Modifier) {
    val P = LocalPalette.current
    Column(modifier.fillMaxWidth()) {
        Column(Modifier.fillMaxWidth().card().padding(16.dp)) {
            CardTitle("body", P.body, "Body", b.how, go)
            Spacer(Modifier.height(10.dp))
            if (b.chart != null) { ScrubChart(b.chart, 190.dp); Legend(listOf("dot" to "weigh-ins", "line" to "trend, noise filtered"), P.body) }
            else Txt(b.empty, 13.sp, P.soft)
            if (b.gap.isNotBlank()) { Spacer(Modifier.height(6.dp)); Txt(b.gap, 12.sp, P.soft) }
            Spacer(Modifier.height(14.dp))
            Row(Modifier.fillMaxWidth()) {
                b.stats.forEach { s ->
                    Column(Modifier.weight(1f).padding(end = 6.dp)) {
                        Row(verticalAlignment = Alignment.Bottom) {
                            Tick(s.v, 20.sp, P.ink)
                            if (s.u.isNotBlank()) { Spacer(Modifier.width(2.dp)); Txt(s.u, 12.sp, P.soft, lines = 1, modifier = Modifier.padding(bottom = 2.dp)) }
                        }
                        Txt(s.l, 11.5.sp, P.soft, lines = 2)
                        if (s.s.isNotBlank()) Txt(s.s, 10.5.sp, P.faint, lines = 2)
                    }
                }
            }
            Spacer(Modifier.height(12.dp))
            Txt(b.read, 13.sp, if (b.flag) P.bad else P.ink2)
            b.waist?.let { Txt(it.t, 12.5.sp, P.accent, FontWeight.SemiBold, modifier = Modifier.squish(it.t) { go(Go.href(it.href)) }.padding(vertical = 5.dp)) }
            Spacer(Modifier.height(12.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Ghost("body", "Weigh in", Modifier.weight(1f)) { go(Go.act("weigh", "s" to "weights")) }
                Ghost("tape", "Waist", Modifier.weight(1f)) { go(Go.act("weigh", "s" to "waist")) }
            }
            if (b.weights.isNotEmpty()) History(b.weights, go, "Every weigh-in", "weights")
            if (b.waists.isNotEmpty()) History(b.waists, go, "Every waist reading", "waist")
        }
        if (b.ahead.isNotEmpty()) { Spacer(Modifier.height(12.dp)); AheadCard(b, go) }
    }
}

@Composable
private fun Ghost(icon: String, t: String, modifier: Modifier, tap: () -> Unit) {
    val P = LocalPalette.current
    Row(
        modifier.squish(t, sink = 0.94f) { tap() }.border(1.2.dp, P.line.copy(alpha = 0.9f), RoundedCornerShape(14.dp)).background(P.bg3.copy(alpha = 0.5f), RoundedCornerShape(14.dp)).padding(vertical = 11.dp),
        horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, P.body, 17.dp, 1.9f); Spacer(Modifier.width(7.dp)); Txt(t, 14.sp, P.ink, FontWeight.SemiBold, lines = 1)
    }
}

/** Where the trend leads: each goal a stop on a path, the nearest first, its month and the range it could fall in. */
@Composable
private fun AheadCard(b: BodyV, go: (Go) -> Unit) {
    val P = LocalPalette.current; val moving = LocalMotion.current
    // The path draws itself down from the first stop.
    val grow = remember { Animatable(if (moving) 0f else 1f) }
    LaunchedEffect(Unit) { grow.animateTo(1f, Springs.count()) }
    Column(Modifier.fillMaxWidth().card().padding(16.dp)) {
        CardTitle("spark", P.body, "Where the trend leads", b.project, go)
        Spacer(Modifier.height(10.dp))
        Box(Modifier.fillMaxWidth()) {
            // The path behind the stops, from the first to the last.
            if (b.ahead.size > 1) Canvas(Modifier.matchParentSize()) {
                val x = 11.dp.toPx(); val y0 = size.height / b.ahead.size / 2; val y1 = size.height - y0
                drawLine(P.body.copy(alpha = 0.28f), Offset(x, y0), Offset(x, y0 + (y1 - y0) * grow.value), 2.dp.toPx(), StrokeCap.Round)
            }
            Column {
                b.ahead.forEachIndexed { i, a ->
                    Row(Modifier.fillMaxWidth().arrive(4 + i).padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(22.dp), contentAlignment = Alignment.Center) {
                            Box(Modifier.size(12.dp).background(P.bg2, CircleShape).border(2.5.dp, if (i == 0) P.body else P.body.copy(alpha = 0.55f), CircleShape))
                        }
                        Spacer(Modifier.width(10.dp))
                        Column(Modifier.weight(1f)) {
                            Txt(a.l, 14.5.sp, P.ink, FontWeight.SemiBold, lines = 1)
                            Txt(a.togo, 12.sp, P.soft, lines = 1, tnum = true)
                        }
                        Column(horizontalAlignment = Alignment.End) {
                            Txt(a.date, 14.sp, P.ink, FontWeight.Bold, lines = 1)
                            if (a.span.isNotBlank()) Txt(a.span, 11.5.sp, P.soft, lines = 1)
                        }
                    }
                }
            }
        }
        if (b.rate.isNotBlank()) { Spacer(Modifier.height(6.dp)); Txt(b.rate, 12.5.sp, P.soft) }
    }
}
