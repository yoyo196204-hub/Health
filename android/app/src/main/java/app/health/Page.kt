package app.health

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.foundation.gestures.detectTapGestures
import kotlinx.coroutines.launch
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.exponentialDecay
import androidx.compose.animation.core.spring
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.horizontalDrag
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import kotlin.math.abs
import kotlin.math.roundToInt
import org.json.JSONArray
import org.json.JSONObject

// ---------- a settings page, as the page reads itself off the screen (native.js shellPage) ----------

data class PgOpt(val l: String, val on: Boolean, val i: Int)
data class PgBtn(val l: String, val k: String, val i: Int, val off: Boolean, val ic: String = "", val wide: Boolean = false)
data class PgLink(val l: String, val i: Int)
data class PgRow(val k: String, val v: String, val cls: String, val sub: String)

/** A figure: its value, what it is, and how it moved since the last one. */
data class PgFig(val v: String, val l: String, val d: String = "", val tone: String = "")
class PgGridRow(val c: List<Pair<String, String>>, val i: Int?)

sealed class PgBlock {
    data class Head(val l: String, val small: Boolean, val big: Boolean, val why: PgLink?, val ic: String = "", val c: androidx.compose.ui.graphics.Color? = null) : PgBlock()
    data class Para(val k: String, val runs: List<Pair<String, String>>, val links: List<PgLink>) : PgBlock()
    data class SegB(val o: List<PgOpt>, val nav: Boolean = false) : PgBlock()
    data class Table(val rows: List<PgRow>) : PgBlock()
    class RowB(val l: String, val s: String, val on: Boolean, val radio: Boolean, val i: Int?, val v: String = "", val tags: List<Pair<String, String>> = emptyList(), val ic: String = "",
        val c: androidx.compose.ui.graphics.Color? = null, val z: List<Pair<Float, androidx.compose.ui.graphics.Color?>> = emptyList(), val g: PicSvg? = null, val dot: String = "", val b: List<PgBtn> = emptyList()) : PgBlock()
    /** A page's verdict: its tone, the word, its figures, why in a line, and what to do. */
    class Take(val tone: String, val eye: String, val h: String, val st: List<PgFig>, val p: List<List<Pair<String, String>>>, val act: String, val i: Int?) : PgBlock()
    class Tags(val it: List<Pair<String, String>>) : PgBlock()
    class Tiles(val it: List<RowB>) : PgBlock()
    class Grid(val h: List<String>, val r: List<PgGridRow>) : PgBlock()
    data class Fig(val v: String, val s: String) : PgBlock()
    data class Lead(val e: String, val l: String) : PgBlock()
    data object Brk : PgBlock()
    data class Tog(val l: String, val s: String, val on: Boolean, val i: Int) : PgBlock()
    data class Btns(val b: List<PgBtn>, val top: Boolean = false) : PgBlock()
    data class Input(val l: String, val i: Int, val v: String, val ty: String, val ph: String) : PgBlock()
    data class Select(val l: String, val i: Int, val v: String, val o: List<Pair<String, String>>) : PgBlock()
    data class Amount(val l: String, val v: String, val dn: Int, val up: Int) : PgBlock()
    data class Stats(val s: List<PgFig>) : PgBlock()
    data class Det(val l: String, val open: Boolean, val i: Int?, val s: String = "", val v: String = "", val tags: List<Pair<String, String>> = emptyList()) : PgBlock()
    class Pic(val g: List<PicSvg>, val side: List<String>) : PgBlock()
    class Bar(val s: List<Pair<Float, androidx.compose.ui.graphics.Color?>>, val thin: Boolean, val l: String) : PgBlock()
    class Key(val it: List<KeyItem>, val spread: Boolean) : PgBlock()
    class Orb(val o: OrbData) : PgBlock()
    class Hr(val h: HrData) : PgBlock()
    class Pats(val o: List<PatV>) : PgBlock()
    class Week(val o: List<Pair<String, Boolean>>) : PgBlock()
    class Felt(val o: List<PgOpt>) : PgBlock()
    class Trace(val t: TraceV) : PgBlock()
    class MarksB(val o: List<MarkV>) : PgBlock()
    class Bx(val d: BxData) : PgBlock()
    class Bx2(val d: BxData) : PgBlock()
    class Ruler(val k: String, val v: Float, val min: Float, val max: Float, val step: Float, val lab: List<Pair<Float, String>>) : PgBlock()
}

class PageData(val key: String, val title: String, val eyebrow: String, val sig: String, val blocks: List<PgBlock>) {
    companion object {
        private fun JSONArray?.objs(): List<JSONObject> = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }
        private fun JSONObject.idx(k: String): Int? = if (has(k) && !isNull(k)) optInt(k) else null
        private fun link(o: JSONObject?) = o?.let { PgLink(it.optString("l"), it.optInt("i")) }

        private fun pairs(a: JSONArray?): List<Pair<String, String>> = if (a == null) emptyList() else (0 until a.length()).mapNotNull { j -> a.optJSONArray(j)?.let { it.optString(0) to it.optString(1) } }
        private fun nums(a: JSONArray?) = if (a == null) emptyList() else (0 until a.length()).map { a.optDouble(it, 0.0).toFloat().takeIf { v -> v.isFinite() } ?: 0f }
        private fun shares(a: JSONArray?) = if (a == null) emptyList() else (0 until a.length()).mapNotNull { j -> a.optJSONArray(j)?.let { x ->
            x.optDouble(0, 0.0).toFloat() to (if (x.isNull(1)) null else androidx.compose.ui.graphics.Color((x.optLong(1) and 0xFFFFFFFFL).toInt())) } }
        private fun figs(a: JSONArray?) = if (a == null) emptyList() else (0 until a.length()).mapNotNull { j -> a.optJSONArray(j)?.let { PgFig(it.optString(0), it.optString(1), it.optString(2), it.optString(3)) } }
        private fun btns(a: JSONArray?) = a.objs().map { PgBtn(it.optString("l"), it.optString("k"), it.optInt("i"), it.optBoolean("off"), it.optString("ic"), it.optBoolean("w")) }
        private fun rowOf(b: JSONObject) = PgBlock.RowB(b.optString("l"), b.optString("s"), b.optBoolean("on"), b.optBoolean("radio"), b.idx("i"), b.optString("v"), pairs(b.optJSONArray("tg")),
            b.optString("ic"), colorOf(b, "c"), shares(b.optJSONArray("z")), b.optJSONObject("g")?.let { picOf(it) }, b.optString("dot"), btns(b.optJSONArray("b")))

        fun of(o: JSONObject) = PageData(o.optString("key"), o.optString("title"), o.optString("eyebrow"), o.optString("sig"),
            o.optJSONArray("blocks").objs().let { bl -> var lastBx: BxData? = null; bl.mapNotNull { b ->
                when (b.optString("t")) {
                    "h" -> PgBlock.Head(b.optString("l"), b.optBoolean("sm"), b.optBoolean("big"), link(b.optJSONObject("why")), b.optString("ic"), colorOf(b, "c"))
                    "p" -> PgBlock.Para(b.optString("k"), runsOf(b.optJSONArray("r")), b.optJSONArray("a").objs().map { PgLink(it.optString("l"), it.optInt("i")) })
                    "seg" -> PgBlock.SegB(b.optJSONArray("o").objs().map { PgOpt(it.optString("l"), it.optBoolean("on"), it.optInt("i")) }, b.optBoolean("nav"))
                    "tb" -> PgBlock.Table(b.optJSONArray("r").let { a -> if (a == null) emptyList() else (0 until a.length()).mapNotNull { j -> a.optJSONArray(j)?.let { PgRow(it.optString(0), it.optString(1), it.optString(2), it.optString(3)) } } })
                    "row" -> rowOf(b)
                    "tiles" -> PgBlock.Tiles(b.optJSONArray("it").objs().map { rowOf(it) })
                    "take" -> PgBlock.Take(b.optString("tone"), b.optString("eye"), b.optString("h"), figs(b.optJSONArray("st")), b.optJSONArray("p").let { a -> if (a == null) emptyList() else (0 until a.length()).map { runsOf(a.optJSONArray(it)) } }, b.optString("act"), b.idx("i"))
                    "tags" -> PgBlock.Tags(pairs(b.optJSONArray("it")))
                    "grid" -> PgBlock.Grid(b.optJSONArray("h").let { a -> if (a == null) emptyList() else (0 until a.length()).map { a.optString(it) } },
                        b.optJSONArray("r").objs().map { r -> PgGridRow(pairs(r.optJSONArray("c")), r.idx("i")) })
                    "fig" -> PgBlock.Fig(b.optString("v"), b.optString("s"))
                    "lead" -> PgBlock.Lead(b.optString("e"), b.optString("l"))
                    "brk" -> PgBlock.Brk
                    "tog" -> PgBlock.Tog(b.optString("l"), b.optString("s"), b.optBoolean("on"), b.optInt("i"))
                    "btns" -> PgBlock.Btns(btns(b.optJSONArray("b")), b.optBoolean("top"))
                    "in" -> PgBlock.Input(b.optString("l"), b.optInt("i"), b.optString("v"), b.optString("ty"), b.optString("ph"))
                    "sel" -> PgBlock.Select(b.optString("l"), b.optInt("i"), b.optString("v"), b.optJSONArray("o").let { a -> if (a == null) emptyList() else (0 until a.length()).mapNotNull { j -> a.optJSONArray(j)?.let { it.optString(0) to it.optString(1) } } })
                    "amt" -> PgBlock.Amount(b.optString("l"), b.optString("v"), b.optInt("dn"), b.optInt("up"))
                    "st" -> PgBlock.Stats(figs(b.optJSONArray("s")))
                    "det" -> PgBlock.Det(b.optString("l"), b.optBoolean("open"), b.idx("i"), b.optString("s"), b.optString("v"), pairs(b.optJSONArray("tg")))
                    "pic" -> b.optJSONArray("g").objs().mapNotNull { picOf(it) }.takeIf { it.isNotEmpty() }?.let { g ->
                        PgBlock.Pic(g, b.optJSONArray("side").let { a -> if (a == null) emptyList() else (0 until a.length()).map { a.optString(it) } }) }
                    "bar" -> PgBlock.Bar(shares(b.optJSONArray("s")), b.optBoolean("thin"), b.optString("l"))
                    "key" -> PgBlock.Key(b.optJSONArray("it").objs().map { keyOf(it) }, b.optBoolean("spread"))
                    "rul" -> {
                        val mn = b.optDouble("min").toFloat(); val mx = b.optDouble("max").toFloat(); val st = b.optDouble("step").toFloat(); val v = b.optDouble("v").toFloat()
                        if (!(st > 0f) || !(mx > mn) || !v.isFinite() || b.optString("k").isEmpty()) null
                        else PgBlock.Ruler(b.optString("k"), v.coerceIn(mn, mx), mn, mx, st, b.optJSONArray("lab").let { a ->
                            if (a == null) emptyList() else (0 until a.length()).mapNotNull { j -> a.optJSONArray(j)?.let { x -> x.optDouble(0).toFloat().takeIf { it.isFinite() }?.let { it to x.optString(1) } } } })
                    }
                    "orb" -> PgBlock.Orb(orbOf(b))
                    "hr" -> PgBlock.Hr(hrOf(b))
                    "pats" -> PgBlock.Pats(b.optJSONArray("o").objs().map { x -> PatV(x.optString("l"), x.optString("s"), x.optString("k"), x.optBoolean("on"), x.optInt("i"),
                        pairs(x.optJSONArray("ph")).mapNotNull { (n, s) -> s.toFloatOrNull()?.takeIf { it > 0f }?.let { n to it } }) })
                    "week" -> PgBlock.Week(pairs(b.optJSONArray("o")).map { it.first to (it.second == "1") })
                    "felt" -> PgBlock.Felt(b.optJSONArray("o").objs().map { PgOpt(it.optString("l"), it.optBoolean("on"), it.optInt("i")) })
                    "trace" -> PgBlock.Trace(TraceV(nums(b.optJSONArray("v")), b.optInt("st", 5).coerceAtLeast(1), nums(b.optJSONArray("z")), b.optJSONArray("n").let { a -> if (a == null) emptyList() else (0 until a.length()).map { a.optString(it) } }, b.optDouble("vt", 0.0).toFloat()))
                    "marks" -> PgBlock.MarksB(b.optJSONArray("o").objs().map { m -> MarkV(m.optString("l"), m.optString("v"), m.optString("u"), m.optString("ic"), m.optString("c"), m.optInt("st", -1), m.optString("s"),
                        if (m.isNull("at")) null else m.optDouble("at").toFloat(), m.optJSONArray("sc").let { a -> if (a == null) emptyList() else (0 until a.length()).mapNotNull { j -> a.optJSONArray(j)?.let { it.optDouble(0).toFloat() to it.optString(1) } } }, m.optInt("i")) })
                    "bx" -> bxOf(b)?.also { lastBx = it }?.let { PgBlock.Bx(it) }
                    "bx2" -> lastBx?.let { PgBlock.Bx2(it) }
                    else -> null
                }
            } })
    }
}

/** A tap goes back by its place; what is typed waits until the field is left or a button is pressed, so the page saves what you see. */
private class PgActs(val sig: String, val go: (Go) -> Unit, val typed: MutableMap<Int, String>, val clear: () -> Unit) {
    fun flush() { typed.toMap().forEach { (i, v) -> go(Go.act("pgset", "i" to "$i", "v" to v, "s" to sig)) }; typed.clear() }
    fun tap(i: Int) { flush(); clear(); go(Go.act("pgtap", "i" to "$i", "s" to sig)) }
    fun set(i: Int, v: String) { go(Go.act("pgset", "i" to "$i", "v" to v, "s" to sig)) }
    fun scrub(k: String, v: Float) { go(Go.act("pgscrub", "k" to k, "v" to ((v * 10000f).roundToInt() / 10000.0).toString())) }
}

@Composable
private fun rememberActs(d: PageData, go: (Go) -> Unit): PgActs {
    val focus = LocalFocusManager.current
    val typed = remember(d.key) { mutableStateMapOf<Int, String>() }
    return PgActs(d.sig, go, typed) { focus.clearFocus() }
}

/** The blocks in cards: a new one at each section heading and wherever the page's own card starts or ends. The bar that switches a page's parts stands on its own. */
private fun cardsOf(blocks: List<PgBlock>): List<List<PgBlock>> {
    val out = mutableListOf<MutableList<PgBlock>>(mutableListOf())
    blocks.forEach { b ->
        when {
            b is PgBlock.Brk -> out.add(mutableListOf())
            b is PgBlock.Btns && b.top -> Unit
            b is PgBlock.SegB && b.nav -> { out.add(mutableListOf(b)); out.add(mutableListOf()) }
            b is PgBlock.Head && !b.small -> out.add(mutableListOf(b))
            else -> out.last().add(b)
        }
    }
    return out.filter { it.isNotEmpty() }
}
private fun bare(c: List<PgBlock>) = c.any { it is PgBlock.Orb && it.o.pet } || c.all { it is PgBlock.SegB && it.nav || it is PgBlock.Para && (it.k == "small" || it.k == "eye") || it is PgBlock.Head && it.big }

/** One card of a page, tinted by its verdict when it has one; a lone line or the parts' bar goes without a frame. */
@Composable
private fun PgCard(blocks: List<PgBlock>, n: Int, a: PgActs) {
    val P = LocalPalette.current
    if (bare(blocks)) { Column(Modifier.fillMaxWidth().arrive(n).padding(horizontal = if (blocks.first() is PgBlock.SegB) 0.dp else 6.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { blocks.forEach { Block(it, a) } }; return }
    val take = blocks.firstOrNull() as? PgBlock.Take; val tint = take?.let { toneOf(P, it.tone) }
    Column(
        Modifier.fillMaxWidth().arrive(n).card()
            .then(if (tint != null) Modifier.background(androidx.compose.ui.graphics.Brush.verticalGradient(listOf(tint.copy(alpha = if (P.dark) 0.16f else 0.10f), tint.copy(alpha = 0f))), RoundedCornerShape(22.dp)) else Modifier)
            .padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) { blocks.forEach { b -> Block(b, a) } }
}
private fun toneOf(P: Palette, t: String): androidx.compose.ui.graphics.Color? = when (t) { "good" -> P.good; "ok" -> P.move; "warn", "mid", "note" -> P.mid; "bad" -> P.bad; else -> null }

/** The page's blocks in cards, a new card at each section heading, each arriving in turn. */
@Composable
fun PageScreen(d: PageData, go: (Go) -> Unit, peek: Boolean = false) {
    val P = LocalPalette.current
    val a = rememberActs(d, go)
    // A swipe back from the edge (Shell.kt Pushed) sends what was typed first, as Back does. Stale ones are ignored.
    if (!peek) androidx.compose.runtime.SideEffect { pageBeforeBack = { a.flush() } }
    val cards = remember(d.blocks) { cardsOf(d.blocks) }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(start = 8.dp, end = 16.dp, top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(44.dp).squish("Back", sink = 0.9f, tilt = 0f) { a.flush(); go(Go.act("close")) }, contentAlignment = Alignment.Center) { Icon("back", P.ink, 22.dp) }
            Column(Modifier.weight(1f)) {
                if (d.eyebrow.isNotEmpty()) Eyebrow(d.eyebrow)
                Txt(d.title, 22.sp, P.ink, FontWeight.Bold, lines = 2, modifier = Modifier.semantics { heading() })
            }
            // The page's own buttons beside its title.
            d.blocks.filterIsInstance<PgBlock.Btns>().filter { it.top }.flatMap { it.b }.forEach { x ->
                if (x.ic.isNotEmpty()) Box(Modifier.size(44.dp).squish(x.l, sink = 0.9f, tilt = 0f) { a.tap(x.i) }, contentAlignment = Alignment.Center) { Icon(x.ic, P.ink2, 20.dp) }
                else Txt(x.l, 13.sp, P.accent, FontWeight.SemiBold, lines = 1, modifier = Modifier.squish(x.l) { a.tap(x.i) }.padding(horizontal = 8.dp, vertical = 10.dp))
            }
        }
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp)) {
            Spacer(Modifier.height(10.dp))
            cards.forEachIndexed { n, blocks ->
                PgCard(blocks, n, a)
                Spacer(Modifier.height(12.dp))
            }
            Spacer(Modifier.height(96.dp))
        }
    }
}

/** The page's blocks without a frame of their own: a form inside another screen (adding food's Quick add and Mine). */
@Composable
fun PgBlocks(d: PageData, go: (Go) -> Unit, modifier: Modifier = Modifier) {
    val a = rememberActs(d, go)
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) { d.blocks.forEach { b -> Block(b, a) } }
}

/** The page's blocks as cards, a new card at each section heading, inside a screen that scrolls (Heart's Cardio). */
@Composable
fun PgCards(d: PageData, go: (Go) -> Unit, from: Int = 0) {
    val a = rememberActs(d, go)
    // A swipe back from the edge (Shell.kt Pushed) sends what was typed first, as Back does. Stale ones are ignored.
    androidx.compose.runtime.SideEffect { pageBeforeBack = { a.flush() } }
    val cards = remember(d.blocks) { cardsOf(d.blocks) }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        cards.forEachIndexed { n, blocks ->
            PgCard(blocks, from + n, a)
        }
    }
}

/** A pop-up sheet the page read off itself (an exercise, a cardio session, a lab value): the same blocks, in the sheet. */
class GenData(val p: PageData) : SheetData

@Composable
fun GenSheet(g: GenData, go: (Go) -> Unit) {
    val P = LocalPalette.current; val d = g.p
    val a = rememberActs(d, go)
    val tall = (androidx.compose.ui.platform.LocalConfiguration.current.screenHeightDp * 0.78f).dp
    Column(Modifier.heightIn(max = tall).verticalScroll(rememberScrollState()).imePadding(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (d.eyebrow.isNotEmpty()) Txt(d.eyebrow, 12.5.sp, P.soft, lines = 2)
        Txt(d.title, 21.sp, P.ink, FontWeight.Bold, modifier = Modifier.semantics { heading() })
        d.blocks.forEachIndexed { n, b -> Box(Modifier.arrive(n)) { Block(b, a) } }
        Spacer(Modifier.height(8.dp))
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Block(b: PgBlock, a: PgActs) {
    val P = LocalPalette.current; val typed = a.typed; val tap = a::tap; val set = a::set
    when (b) {
        is PgBlock.Head -> Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            if (b.ic.isNotEmpty()) { Chip(b.ic, b.c ?: P.soft, size = 34.dp); Spacer(Modifier.width(12.dp)) }
            Txt(b.l, if (b.big) 19.sp else if (b.small) 14.sp else 17.sp, if (b.small) P.ink2 else P.ink, FontWeight.Bold, Modifier.weight(1f).semantics { heading() })
            b.why?.let { w -> Txt(w.l, 13.sp, P.accent, FontWeight.SemiBold, lines = 1, modifier = Modifier.squish(w.l) { tap(w.i) }.padding(start = 8.dp, top = 4.dp, bottom = 4.dp)) }
        }
        is PgBlock.Para -> Column {
            if (b.k == "eye") Eyebrow(b.runs.joinToString("") { it.first })
            else if (b.runs.isNotEmpty()) {
                val c = when (b.k) { "flag" -> P.bad; "small" -> P.soft; else -> P.ink2 }
                Runs(b.runs, Modifier.fillMaxWidth(), if (b.k == "small") 13f else 14.5f, c)
            }
            if (b.links.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                b.links.forEach { l -> Txt(l.l, 14.sp, P.accent, FontWeight.SemiBold, modifier = Modifier.squish(l.l) { tap(l.i) }.padding(vertical = 6.dp)) }
            }
        }
        is PgBlock.SegB -> {
            val cur = b.o.firstOrNull { it.on }?.i?.toString() ?: ""
            if (b.o.size <= 4 && b.o.all { it.l.length <= 14 }) Seg(b.o.map { "${it.i}" to it.l }, cur, small = b.o.size > 3) { if (it != cur) tap(it.toInt()) }
            else Chips(b.o.map { Triple(it.l, it.on, it.i) }) { tap(it) }
        }
        is PgBlock.Table -> Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            b.rows.forEach { r ->
                val muted = r.cls.contains("muted")
                val vc = when { r.cls.split(' ').contains("good") -> P.good; r.cls.split(' ').contains("bad") -> P.bad; r.cls.split(' ').contains("note") -> P.mid; muted -> P.soft; else -> P.ink }
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
                    Column(Modifier.weight(1f).padding(end = 10.dp)) {
                        Txt(r.k, 14.sp, if (muted) P.soft else P.ink2)
                        if (r.sub.isNotEmpty()) Txt(r.sub, 12.sp, P.faint)
                    }
                    Txt(r.v, 14.sp, vc, if (r.cls.contains("strong")) FontWeight.Bold else FontWeight.Medium, tnum = true)
                }
            }
        }
        is PgBlock.RowB -> PgRowView(b, a)
        is PgBlock.Take -> TakeView(b, a)
        is PgBlock.Tags -> TagRow(b.it)
        is PgBlock.Tiles -> Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            b.it.chunked(2).forEach { two -> Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                two.forEach { t -> Row(Modifier.weight(1f).squish(t.l, sink = 0.95f, tilt = 0f) { t.i?.let(tap) }.background(P.bg3, RoundedCornerShape(16.dp)).padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (t.ic.isNotEmpty()) { Chip(t.ic, t.c ?: P.heart, size = 32.dp); Spacer(Modifier.width(9.dp)) }
                    Column { Txt(t.l, 14.sp, P.ink, FontWeight.SemiBold, lines = 1); if (t.s.isNotEmpty()) Txt(t.s, 11.5.sp, P.soft, lines = 1) }
                } }
                if (two.size == 1) Spacer(Modifier.weight(1f))
            } }
        }
        is PgBlock.Grid -> GridView(b, a)
        is PgBlock.Fig -> Row(verticalAlignment = Alignment.Bottom) { Count(b.v, 34.sp, P.ink); Spacer(Modifier.width(8.dp)); Txt(b.s, 13.sp, P.soft, modifier = Modifier.weight(1f).padding(bottom = 6.dp)) }
        is PgBlock.Lead -> Column(Modifier.fillMaxWidth().background(P.accent.copy(alpha = if (P.dark) 0.16f else 0.10f), RoundedCornerShape(16.dp)).padding(14.dp)) {
            Eyebrow(b.e); Spacer(Modifier.height(3.dp)); Txt(b.l, 16.sp, P.ink, FontWeight.Bold)
        }
        is PgBlock.Brk -> Unit
        is PgBlock.Tog -> Row(
            Modifier.fillMaxWidth().squish(b.l, sink = 0.97f, tilt = 0f, haptic = "tick") { tap(b.i) }
                .semantics { role = Role.Switch; stateDescription = if (b.on) "On" else "Off" },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f).padding(end = 12.dp)) {
                Txt(b.l, 15.sp, P.ink, FontWeight.SemiBold)
                if (b.s.isNotEmpty()) Txt(b.s, 13.sp, P.soft)
            }
            Switch(b.on)
        }
        is PgBlock.Btns -> FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            b.b.forEach { x -> PgButton(x) { tap(x.i) } }
        }
        is PgBlock.Input -> Column {
            Txt(b.l, 13.sp, P.soft)
            Spacer(Modifier.height(4.dp))
            var v by remember(b.i, b.v) { mutableStateOf(typed[b.i] ?: b.v) }
            var had by remember { mutableStateOf(false) }
            BasicTextField(
                v, { v = it.take(60); typed[b.i] = v },
                Modifier.fillMaxWidth().background(P.bg3, RoundedCornerShape(12.dp)).padding(horizontal = 14.dp, vertical = 12.dp)
                    .onFocusChanged { f -> if (had && !f.isFocused) typed.remove(b.i)?.let { set(b.i, it) }; had = f.isFocused },
                textStyle = TextStyle(color = P.ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, fontFeatureSettings = "tnum"),
                singleLine = true, cursorBrush = SolidColor(P.accent),
                keyboardOptions = KeyboardOptions(keyboardType = when (b.ty) { "number" -> KeyboardType.Decimal; "tel" -> KeyboardType.Phone; else -> KeyboardType.Text }, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { typed.remove(b.i)?.let { set(b.i, it) } }),
                decorationBox = { inner -> Box { if (v.isEmpty() && b.ph.isNotEmpty()) Txt(b.ph, 16.sp, P.faint); inner() } },
            )
            if (b.ty == "date") Txt("As year-month-day, like 2000-07-18", 11.5.sp, P.faint, modifier = Modifier.padding(top = 3.dp))
        }
        is PgBlock.Select -> Column {
            Txt(b.l, 13.sp, P.soft)
            Spacer(Modifier.height(6.dp))
            val opts = b.o.mapIndexed { n, (value, label) -> Triple(label, value == b.v, n) }
            if (opts.size <= 4) Seg(opts.map { "${it.third}" to it.first }, opts.firstOrNull { it.second }?.third?.toString() ?: "", small = true) { set(b.i, b.o[it.toInt()].first) }
            else Chips(opts) { set(b.i, b.o[it].first) }
        }
        is PgBlock.Amount -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center, modifier = Modifier.fillMaxWidth()) {
            Stepper("−", "Lower") { tap(b.dn) }
            Count(b.v, 26.sp, P.ink)
            Stepper("+", "Raise") { tap(b.up) }
        }
        // Four to a row at most, so eight numbers (the beat explorer's window) stay readable on a phone.
        is PgBlock.Stats -> Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            val per = if (b.s.size > 4) 4 else b.s.size.coerceAtLeast(1)
            b.s.chunked(per).forEach { line -> Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                line.forEach { f -> Column(Modifier.weight(1f)) { Figure(f, if (per == 4) 16.sp else 20.sp) } }
                repeat(per - line.size) { androidx.compose.foundation.layout.Spacer(Modifier.weight(1f)) }
            } }
        }
        is PgBlock.Pic -> PicRow(b.g, b.side)
        is PgBlock.Bar -> ShareBar(b.s, b.thin, b.l)
        is PgBlock.Key -> KeyRow(b.it, b.spread)
        is PgBlock.Ruler -> PgRuler(b, a)
        is PgBlock.Orb -> if (b.o.pet) BeanGuide(b.o) else LiveOrb(b.o)
        is PgBlock.Pats -> PatRow(b.o, tap)
        is PgBlock.Week -> WeekBubbles(b.o)
        is PgBlock.Felt -> FeltRow(b.o, tap)
        is PgBlock.Trace -> TraceChart(b.t)
        is PgBlock.MarksB -> Marks(b.o, tap)
        is PgBlock.Hr -> LiveHr(b.h)
        is PgBlock.Bx -> BxExplorer(b.d, a.go)
        is PgBlock.Bx2 -> BxPlots(b.d)
        is PgBlock.Det -> Row(
            Modifier.fillMaxWidth().then(if (b.i != null) Modifier.squish(b.l, sink = 0.98f, tilt = 0f) { tap(b.i) } else Modifier).padding(vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f).padding(end = 8.dp)) {
                Txt(b.l, 15.sp, P.ink, FontWeight.SemiBold)
                if (b.s.isNotEmpty()) Txt(b.s, 13.sp, P.soft)
            }
            b.tags.forEach { Tag(it.first, it.second); Spacer(Modifier.width(8.dp)) }
            if (b.v.isNotEmpty()) { Txt(b.v, 14.sp, P.ink2, FontWeight.SemiBold, tnum = true); Spacer(Modifier.width(8.dp)) }
            val turn by animateFloatAsState(if (b.open) 90f else 0f, Springs.medium(), label = "det")
            Icon("fwd", P.faint, 14.dp, modifier = Modifier.rotate(turn))
        }
    }
}

/** A figure with its unit small beside it, what it is under it, and how it moved. */
@Composable
private fun Figure(f: PgFig, size: androidx.compose.ui.unit.TextUnit) {
    val P = LocalPalette.current
    val m = Regex("^(.*\\d) ([^\\d ]{1,6})$").find(f.v)
    Row(verticalAlignment = Alignment.Bottom) {
        Txt(m?.groupValues?.get(1) ?: f.v, size, P.ink, FontWeight.Bold, lines = 1, tnum = true)
        m?.let { Txt(it.groupValues[2], 12.sp, P.soft, lines = 1, modifier = Modifier.padding(start = 3.dp, bottom = 2.dp)) }
    }
    Txt(f.l, 12.sp, P.soft, lines = 2)
    if (f.d.isNotEmpty()) Txt(f.d, 11.5.sp, toneOf(P, f.tone) ?: P.faint, FontWeight.SemiBold, lines = 1)
}

@Composable
private fun Tag(t: String, tone: String) {
    val P = LocalPalette.current; val c = toneOf(P, tone)
    Box(Modifier.background(c?.copy(alpha = 0.14f) ?: P.bg3, RoundedCornerShape(50)).padding(horizontal = 8.dp, vertical = 3.dp)) { Txt(t, 11.5.sp, c ?: P.soft, FontWeight.SemiBold, lines = 1) }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TagRow(t: List<Pair<String, String>>) = FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) { t.forEach { Tag(it.first, it.second) } }

/** The verdict at the top of a page: the word in its tone, the figures it rests on, one line of why, and what to do. */
@Composable
private fun TakeView(b: PgBlock.Take, a: PgActs) {
    val P = LocalPalette.current; val c = toneOf(P, b.tone)
    Column(Modifier.fillMaxWidth().then(if (b.i != null) Modifier.squish(b.h, sink = 0.98f, tilt = 0f) { a.tap(b.i) } else Modifier), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                if (b.eye.isNotEmpty()) Eyebrow(b.eye)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    c?.let { Box(Modifier.size(10.dp).background(it, CircleShape)); Spacer(Modifier.width(8.dp)) }
                    Txt(b.h, 21.sp, P.ink, FontWeight.Bold, modifier = Modifier.semantics { heading() })
                }
            }
            if (b.i != null) Icon("fwd", P.faint, 14.dp)
        }
        if (b.st.isNotEmpty()) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) { b.st.forEach { f -> Column(Modifier.weight(1f)) { Figure(f, 22.sp) } } }
        b.p.forEach { Runs(it, Modifier.fillMaxWidth(), 14.5f, P.ink2) }
        if (b.act.isNotEmpty()) Row(Modifier.fillMaxWidth().background((c ?: P.soft).copy(alpha = 0.10f), RoundedCornerShape(14.dp)).padding(horizontal = 12.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon("goal", c ?: P.soft, 18.dp); Spacer(Modifier.width(10.dp)); Txt(b.act, 14.sp, P.ink, FontWeight.SemiBold)
        }
    }
}

/** A row: its icon, its name and tags, a line under it, and its figure or its button at the end. */
@Composable
private fun PgRowView(b: PgBlock.RowB, a: PgActs) {
    val P = LocalPalette.current
    Row(
        Modifier.fillMaxWidth().then(if (b.i != null) Modifier.squish(b.l, sink = 0.97f, tilt = 0f, haptic = if (b.radio) "tick" else "press") { a.tap(b.i) } else Modifier)
            .padding(vertical = 4.dp).semantics { if (b.radio) { role = Role.RadioButton; stateDescription = if (b.on) "Chosen" else "Not chosen" } },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (b.radio) {
            val ring by animateColorAsState(if (b.on) P.accent else P.faint, Springs.medium(), label = "radio")
            val dot by animateDpAsState(if (b.on) 10.dp else 0.dp, Springs.bouncy(), label = "dot")
            Box(Modifier.size(22.dp).border(2.dp, ring, CircleShape), contentAlignment = Alignment.Center) { Box(Modifier.size(dot).background(ring, CircleShape)) }
            Spacer(Modifier.width(12.dp))
        }
        if (b.dot.isNotEmpty()) { Box(Modifier.size(10.dp).background(toneOf(P, b.dot) ?: P.faint, CircleShape)); Spacer(Modifier.width(12.dp)) }
        if (b.ic.isNotEmpty()) { Chip(b.ic, b.c ?: P.soft, size = 34.dp); Spacer(Modifier.width(12.dp)) }
        Column(Modifier.weight(1f).padding(end = 8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Txt(b.l, 15.sp, P.ink, FontWeight.SemiBold, modifier = Modifier.weight(1f, fill = false))
                b.tags.forEach { Spacer(Modifier.width(6.dp)); Tag(it.first, it.second) }
            }
            if (b.s.isNotEmpty()) Txt(b.s, 13.sp, P.soft)
            if (b.z.isNotEmpty()) { Spacer(Modifier.height(6.dp)); ShareBar(b.z, true, "") }
        }
        b.g?.let { PicView(it, Modifier.width(54.dp).padding(end = 8.dp)) }
        if (b.v.isNotEmpty()) Txt(b.v, 15.sp, P.ink, FontWeight.Bold, lines = 1, tnum = true, modifier = Modifier.padding(end = if (b.i != null) 8.dp else 0.dp))
        b.b.forEach { x -> Spacer(Modifier.width(6.dp)); PgButton(x) { a.tap(x.i) } }
        if (b.i != null && !b.radio) Icon("fwd", P.faint, 14.dp)
    }
}

/** A table with several figures a row, each under its heading. */
@Composable
private fun GridView(b: PgBlock.Grid, a: PgActs) {
    val P = LocalPalette.current; val n = maxOf(b.h.size, b.r.maxOfOrNull { it.c.size } ?: 0)
    val first = if (n > 4) 1.2f else 1.8f
    Column(verticalArrangement = Arrangement.spacedBy(9.dp)) {
        if (b.h.any { it.isNotEmpty() }) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (j in 0 until n) Box(Modifier.weight(if (j == 0) first else 1f), contentAlignment = if (j == 0) Alignment.CenterStart else Alignment.CenterEnd) { Txt(b.h.getOrElse(j) { "" }, 11.5.sp, P.faint, FontWeight.SemiBold, lines = 1) }
        }
        b.r.forEach { r ->
            Row(Modifier.fillMaxWidth().then(if (r.i != null) Modifier.squish(r.c.firstOrNull()?.first ?: "", sink = 0.98f, tilt = 0f) { a.tap(r.i) } else Modifier), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (j in 0 until n) Column(Modifier.weight(if (j == 0) first else 1f), horizontalAlignment = if (j == 0) Alignment.Start else Alignment.End) {
                    val (t, u) = r.c.getOrElse(j) { "" to "" }
                    Txt(t, 14.sp, if (j == 0) P.ink2 else P.ink, if (j == 0) FontWeight.Normal else FontWeight.SemiBold, tnum = true)
                    if (u.isNotEmpty()) Txt(u, 11.5.sp, P.faint)
                }
            }
        }
    }
}

/** A row of choices too many or too long for one bar: chips that scroll, the chosen one lit. */
@Composable
private fun Chips(o: List<Triple<String, Boolean, Int>>, pick: (Int) -> Unit) {
    val P = LocalPalette.current
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        o.forEach { (l, on, i) ->
            val bg by animateColorAsState(if (on) P.accent else P.bg3, Springs.medium(), label = "chip")
            Box(Modifier.squish(l, sink = 0.92f, tilt = 0f, haptic = "tick") { if (!on) pick(i) }.background(bg, RoundedCornerShape(50)).padding(horizontal = 14.dp, vertical = 9.dp)
                .semantics { stateDescription = if (on) "Chosen" else "" }) {
                Txt(l, 14.sp, if (on) P.onAccent else P.ink2, FontWeight.SemiBold, lines = 1)
            }
        }
    }
}

/** A switch whose knob slides on a spring and squashes as it goes. */
@Composable
private fun Switch(on: Boolean) {
    val P = LocalPalette.current
    val x by animateDpAsState(if (on) 20.dp else 0.dp, Springs.bouncy(), label = "knob")
    val track by animateColorAsState(if (on) P.accent else P.bg3, Springs.medium(), label = "track")
    Box(Modifier.width(48.dp).height(28.dp).background(track, RoundedCornerShape(50)).padding(3.dp)) {
        Box(Modifier.offset(x = x).size(22.dp).background(if (on) P.onAccent else P.bg2, CircleShape))
    }
}

@Composable
private fun Stepper(s: String, label: String, tap: () -> Unit) {
    val P = LocalPalette.current
    Box(Modifier.padding(horizontal = 18.dp).size(48.dp).squish(label, sink = 0.88f, tilt = 0f, haptic = "tick", onClick = tap).background(P.bg3, CircleShape), contentAlignment = Alignment.Center) {
        Txt(s, 24.sp, P.ink, FontWeight.Bold)
    }
}

@Composable
private fun PgButton(x: PgBtn, tap: () -> Unit) {
    val P = LocalPalette.current
    val m = Modifier.alpha(if (x.off) 0.5f else 1f).then(if (x.off) Modifier else Modifier.squish(x.l, sink = 0.94f, tilt = 0f, onClick = tap))
    // The page's one main button, or its way out: as wide as the screen, under the thumb.
    if (x.wide && x.k != "hold") {
        val solid = x.k == "solid"
        Box(m.fillMaxWidth().then(if (solid) Modifier.background(P.accent, RoundedCornerShape(50)) else Modifier.border(1.dp, P.line, RoundedCornerShape(50))).padding(vertical = 15.dp), contentAlignment = Alignment.Center) {
            Txt(x.l, 16.sp, if (solid) P.onAccent else P.ink, FontWeight.Bold, lines = 1)
        }
        return
    }
    if (x.k == "hold") return HoldButton(x.l, tap)
    when (x.k) {
        "solid" -> Box(m.background(P.accent, RoundedCornerShape(50)).padding(horizontal = 20.dp, vertical = 12.dp)) { Txt(x.l, 15.sp, P.onAccent, FontWeight.Bold, lines = 1) }
        "link" -> Txt(x.l, 15.sp, P.accent, FontWeight.SemiBold, modifier = m.padding(vertical = 10.dp))
        "danger" -> Box(m.background(P.bad.copy(alpha = 0.12f), RoundedCornerShape(50)).padding(horizontal = 20.dp, vertical = 12.dp)) { Txt(x.l, 15.sp, P.bad, FontWeight.Bold, lines = 1) }
        "mini" -> Box(m.background(P.bg3, RoundedCornerShape(50)).padding(horizontal = 12.dp, vertical = 7.dp)) { Txt(x.l, 13.sp, P.ink2, FontWeight.SemiBold, lines = 1) }
        else -> Box(m.border(1.dp, P.line, RoundedCornerShape(50)).padding(horizontal = 18.dp, vertical = 11.dp)) { Txt(x.l, 15.sp, P.ink, FontWeight.SemiBold, lines = 1) }
    }
}

/** Hold to delete: a red fill grows while the finger stays down, and the act goes only when it is full. Letting go early springs it back. */
@Composable
private fun HoldButton(l: String, done: () -> Unit) {
    val P = LocalPalette.current
    val fill = remember { androidx.compose.animation.core.Animatable(0f) }
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    val haptic = androidx.compose.ui.platform.LocalHapticFeedback.current
    Box(
        Modifier.border(1.dp, P.bad, RoundedCornerShape(50))
            .drawBehind { drawRoundRect(P.bad.copy(alpha = 0.22f), size = size.copy(width = size.width * fill.value), cornerRadius = androidx.compose.ui.geometry.CornerRadius(size.height / 2)) }
            .pointerInput(Unit) {
                detectTapGestures(onPress = {
                    val run = scope.launch {
                        fill.animateTo(1f, androidx.compose.animation.core.tween(900, easing = androidx.compose.animation.core.LinearEasing))
                        haptic.performHapticFeedback(androidx.compose.ui.hapticfeedback.HapticFeedbackType.LongPress); done()
                    }
                    tryAwaitRelease(); run.cancel()
                    scope.launch { fill.animateTo(0f, Springs.medium()) }
                })
            }
            .semantics { role = Role.Button; stateDescription = "Press and hold" }
            .padding(horizontal = 18.dp, vertical = 11.dp),
    ) { Txt(l, 15.sp, P.bad, FontWeight.SemiBold, lines = 1) }
}

/**
 * The page's ruler under an amount, drawn here: drag it sideways (a detent at each step, a flick runs on and settles),
 * the numbers on its long ticks as the page wrote them. Each step is sent back as the page's own ruler would set it.
 */
@Composable
private fun PgRuler(b: PgBlock.Ruler, a: PgActs) {
    val P = LocalPalette.current; val feel = LocalFeel.current; val scope = rememberCoroutineScope(); val tm = rememberTextMeasurer()
    val px = 22.dp
    val n = ((b.max - b.min) / b.step).roundToInt().coerceAtLeast(1).toFloat()
    fun idx(v: Float) = ((v - b.min) / b.step).coerceIn(0f, n)
    val pos = remember(b.k) { Animatable(idx(b.v)).apply { updateBounds(0f, n) } }
    var held by remember { mutableStateOf(false) }
    var sent by remember(b.k) { mutableIntStateOf(idx(b.v).roundToInt()) }
    // Set by − and +, a chip or a typed number: the ruler glides there.
    LaunchedEffect(b.v) { val t = idx(b.v); sent = t.roundToInt(); if (!held && abs(pos.value - t) > 0.01f) pos.animateTo(t, spring(dampingRatio = 0.85f, stiffness = 420f)) }
    val labels = remember(b.lab) { b.lab.associate { (v, t) -> idx(v).roundToInt() to t } }
    fun follow(p: Float) { val i = p.roundToInt().coerceIn(0, n.toInt()); if (i != sent) { sent = i; feel("detent"); a.scrub(b.k, b.min + i * b.step) } }
    Canvas(
        Modifier.fillMaxWidth().height(64.dp).semantics { contentDescription = "Ruler. Drag to set the amount" }
            .pointerInput(b.k) {
                val stepPx = px.toPx()
                awaitEachGesture {
                    val down = awaitFirstDown(); held = true
                    scope.launch { pos.stop() }
                    val vt = VelocityTracker(); vt.addPosition(down.uptimeMillis, down.position)
                    horizontalDrag(down.id) { ch ->
                        vt.addPosition(ch.uptimeMillis, ch.position)
                        val to = (pos.value - ch.positionChange().x / stepPx).coerceIn(0f, n); ch.consume()
                        scope.launch { pos.snapTo(to) }; follow(to)
                    }
                    val vs = -vt.calculateVelocity().x / stepPx
                    scope.launch {
                        if (abs(vs) > 3f) pos.animateDecay(vs, exponentialDecay(frictionMultiplier = 2.2f)) { follow(value) }
                        pos.animateTo(pos.value.roundToInt().toFloat(), spring(dampingRatio = 0.8f, stiffness = 600f))
                        follow(pos.value); held = false
                    }
                }
            },
    ) {
        val stepPx = px.toPx(); val mid = size.width / 2; val span = (size.width / stepPx / 2).toInt() + 2
        val at = pos.value; val base = at.roundToInt()
        for (i in -span..span) {
            val k = base + i; if (k < 0 || k > n.toInt()) continue
            val x = mid + (k - at) * stepPx; val fade = 1f - (abs(x - mid) / mid).coerceIn(0f, 1f); val big = labels.containsKey(k)
            drawLine(P.soft.copy(alpha = 0.2f + 0.6f * fade), Offset(x, 6.dp.toPx()), Offset(x, 6.dp.toPx() + (if (big) 22.dp else 11.dp).toPx()), (if (big) 2f else 1.3f) * density, StrokeCap.Round)
            labels[k]?.let { t ->
                val m = tm.measure(t, TextStyle(fontSize = 11.sp, color = P.soft.copy(alpha = 0.35f + 0.65f * fade)))
                drawText(m, topLeft = Offset(x - m.size.width / 2, 34.dp.toPx()))
            }
        }
        drawLine(P.fuel, Offset(mid, 2.dp.toPx()), Offset(mid, 34.dp.toPx()), 3.5f * density, StrokeCap.Round)
        drawCircle(P.fuel, 4.dp.toPx(), Offset(mid, 2.dp.toPx()))
    }
}
