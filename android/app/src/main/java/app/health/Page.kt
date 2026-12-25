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
data class PgBtn(val l: String, val k: String, val i: Int, val off: Boolean)
data class PgLink(val l: String, val i: Int)
data class PgRow(val k: String, val v: String, val cls: String, val sub: String)

sealed class PgBlock {
    data class Head(val l: String, val small: Boolean, val big: Boolean, val why: PgLink?) : PgBlock()
    data class Para(val k: String, val runs: List<Pair<String, String>>, val links: List<PgLink>) : PgBlock()
    data class SegB(val o: List<PgOpt>) : PgBlock()
    data class Table(val rows: List<PgRow>) : PgBlock()
    data class RowB(val l: String, val s: String, val on: Boolean, val radio: Boolean, val i: Int?) : PgBlock()
    data class Tog(val l: String, val s: String, val on: Boolean, val i: Int) : PgBlock()
    data class Btns(val b: List<PgBtn>) : PgBlock()
    data class Input(val l: String, val i: Int, val v: String, val ty: String, val ph: String) : PgBlock()
    data class Select(val l: String, val i: Int, val v: String, val o: List<Pair<String, String>>) : PgBlock()
    data class Amount(val l: String, val v: String, val dn: Int, val up: Int) : PgBlock()
    data class Stats(val s: List<Pair<String, String>>) : PgBlock()
    data class Det(val l: String, val open: Boolean, val i: Int?) : PgBlock()
    class Pic(val g: List<PicSvg>, val side: List<String>) : PgBlock()
    class Bar(val s: List<Pair<Float, androidx.compose.ui.graphics.Color?>>, val thin: Boolean, val l: String) : PgBlock()
    class Key(val it: List<KeyItem>, val spread: Boolean) : PgBlock()
    class Orb(val o: OrbData) : PgBlock()
    class Hr(val h: HrData) : PgBlock()
    class Bx(val d: BxData) : PgBlock()
    class Bx2(val d: BxData) : PgBlock()
    class Ruler(val k: String, val v: Float, val min: Float, val max: Float, val step: Float, val lab: List<Pair<Float, String>>) : PgBlock()
}

class PageData(val key: String, val title: String, val eyebrow: String, val sig: String, val blocks: List<PgBlock>) {
    companion object {
        private fun JSONArray?.objs(): List<JSONObject> = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }
        private fun JSONObject.idx(k: String): Int? = if (has(k) && !isNull(k)) optInt(k) else null
        private fun link(o: JSONObject?) = o?.let { PgLink(it.optString("l"), it.optInt("i")) }

        fun of(o: JSONObject) = PageData(o.optString("key"), o.optString("title"), o.optString("eyebrow"), o.optString("sig"),
            o.optJSONArray("blocks").objs().let { bl -> var lastBx: BxData? = null; bl.mapNotNull { b ->
                when (b.optString("t")) {
                    "h" -> PgBlock.Head(b.optString("l"), b.optBoolean("sm"), b.optBoolean("big"), link(b.optJSONObject("why")))
                    "p" -> PgBlock.Para(b.optString("k"), runsOf(b.optJSONArray("r")), b.optJSONArray("a").objs().map { PgLink(it.optString("l"), it.optInt("i")) })
                    "seg" -> PgBlock.SegB(b.optJSONArray("o").objs().map { PgOpt(it.optString("l"), it.optBoolean("on"), it.optInt("i")) })
                    "tb" -> PgBlock.Table(b.optJSONArray("r").let { a -> if (a == null) emptyList() else (0 until a.length()).mapNotNull { j -> a.optJSONArray(j)?.let { PgRow(it.optString(0), it.optString(1), it.optString(2), it.optString(3)) } } })
                    "row" -> PgBlock.RowB(b.optString("l"), b.optString("s"), b.optBoolean("on"), b.optBoolean("radio"), b.idx("i"))
                    "tog" -> PgBlock.Tog(b.optString("l"), b.optString("s"), b.optBoolean("on"), b.optInt("i"))
                    "btns" -> PgBlock.Btns(b.optJSONArray("b").objs().map { PgBtn(it.optString("l"), it.optString("k"), it.optInt("i"), it.optBoolean("off")) })
                    "in" -> PgBlock.Input(b.optString("l"), b.optInt("i"), b.optString("v"), b.optString("ty"), b.optString("ph"))
                    "sel" -> PgBlock.Select(b.optString("l"), b.optInt("i"), b.optString("v"), b.optJSONArray("o").let { a -> if (a == null) emptyList() else (0 until a.length()).mapNotNull { j -> a.optJSONArray(j)?.let { it.optString(0) to it.optString(1) } } })
                    "amt" -> PgBlock.Amount(b.optString("l"), b.optString("v"), b.optInt("dn"), b.optInt("up"))
                    "st" -> PgBlock.Stats(b.optJSONArray("s").let { a -> if (a == null) emptyList() else (0 until a.length()).mapNotNull { j -> a.optJSONArray(j)?.let { it.optString(0) to it.optString(1) } } })
                    "det" -> PgBlock.Det(b.optString("l"), b.optBoolean("open"), b.idx("i"))
                    "pic" -> b.optJSONArray("g").objs().mapNotNull { picOf(it) }.takeIf { it.isNotEmpty() }?.let { g ->
                        PgBlock.Pic(g, b.optJSONArray("side").let { a -> if (a == null) emptyList() else (0 until a.length()).map { a.optString(it) } }) }
                    "bar" -> PgBlock.Bar(b.optJSONArray("s").let { a -> if (a == null) emptyList() else (0 until a.length()).mapNotNull { j -> a.optJSONArray(j)?.let { x ->
                        x.optDouble(0, 0.0).toFloat() to (if (x.isNull(1)) null else androidx.compose.ui.graphics.Color((x.optLong(1) and 0xFFFFFFFFL).toInt())) } } }, b.optBoolean("thin"), b.optString("l"))
                    "key" -> PgBlock.Key(b.optJSONArray("it").objs().map { keyOf(it) }, b.optBoolean("spread"))
                    "rul" -> {
                        val mn = b.optDouble("min").toFloat(); val mx = b.optDouble("max").toFloat(); val st = b.optDouble("step").toFloat(); val v = b.optDouble("v").toFloat()
                        if (!(st > 0f) || !(mx > mn) || !v.isFinite() || b.optString("k").isEmpty()) null
                        else PgBlock.Ruler(b.optString("k"), v.coerceIn(mn, mx), mn, mx, st, b.optJSONArray("lab").let { a ->
                            if (a == null) emptyList() else (0 until a.length()).mapNotNull { j -> a.optJSONArray(j)?.let { x -> x.optDouble(0).toFloat().takeIf { it.isFinite() }?.let { it to x.optString(1) } } } })
                    }
                    "orb" -> PgBlock.Orb(orbOf(b))
                    "hr" -> PgBlock.Hr(hrOf(b))
                    "bx" -> bxOf(b)?.also { lastBx = it }?.let { PgBlock.Bx(it) }
                    "bx2" -> lastBx?.let { PgBlock.Bx2(it) }
                    else -> PartB.of(b)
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

/** The page's blocks in cards, a new card at each section heading, each arriving in turn. */
@Composable
fun PageScreen(d: PageData, go: (Go) -> Unit) {
    val P = LocalPalette.current
    val a = rememberActs(d, go)
    // A swipe back from the edge (Shell.kt Pushed) sends what was typed first, as Back does. Stale ones are ignored.
    androidx.compose.runtime.SideEffect { pageBeforeBack = { a.flush() } }
    val cards = remember(d.blocks) {
        val out = mutableListOf<MutableList<PgBlock>>()
        d.blocks.forEach { b -> if (out.isEmpty() || (b is PgBlock.Head && !b.small)) out.add(mutableListOf()); out.last().add(b) }
        out
    }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(start = 8.dp, end = 16.dp, top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(44.dp).squish("Back", sink = 0.9f, tilt = 0f) { a.flush(); go(Go.act("close")) }, contentAlignment = Alignment.Center) { Icon("back", P.ink, 22.dp) }
            Column(Modifier.weight(1f)) {
                if (d.eyebrow.isNotEmpty()) Eyebrow(d.eyebrow)
                Txt(d.title, 22.sp, P.ink, FontWeight.Bold, lines = 2, modifier = Modifier.semantics { heading() })
            }
        }
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp)) {
            Spacer(Modifier.height(10.dp))
            cards.forEachIndexed { n, blocks ->
                Column(Modifier.fillMaxWidth().arrive(n).card().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    blocks.forEach { b -> Block(b, a) }
                }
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
    val cards = remember(d.blocks) {
        val out = mutableListOf<MutableList<PgBlock>>()
        d.blocks.forEach { b -> if (out.isEmpty() || (b is PgBlock.Head && !b.small)) out.add(mutableListOf()); out.last().add(b) }
        out
    }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        cards.forEachIndexed { n, blocks ->
            Column(Modifier.fillMaxWidth().arrive(from + n).card().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                blocks.forEach { b -> Block(b, a) }
            }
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
            Txt(b.l, if (b.big) 19.sp else if (b.small) 14.sp else 17.sp, if (b.small) P.ink2 else P.ink, FontWeight.Bold, Modifier.weight(1f).semantics { heading() })
            b.why?.let { w -> Txt(w.l, 13.sp, P.accent, FontWeight.SemiBold, lines = 1, modifier = Modifier.squish(w.l) { tap(w.i) }.padding(start = 8.dp, top = 4.dp, bottom = 4.dp)) }
        }
        is PgBlock.Para -> Column {
            if (b.runs.isNotEmpty()) {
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
        is PgBlock.RowB -> Row(
            Modifier.fillMaxWidth().then(if (b.i != null) Modifier.squish(b.l, sink = 0.97f, tilt = 0f, haptic = if (b.radio) "tick" else "press") { tap(b.i) } else Modifier)
                .padding(vertical = 4.dp).semantics { if (b.radio) { role = Role.RadioButton; stateDescription = if (b.on) "Chosen" else "Not chosen" } },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (b.radio) {
                val ring by animateColorAsState(if (b.on) P.accent else P.faint, Springs.medium(), label = "radio")
                val dot by animateDpAsState(if (b.on) 10.dp else 0.dp, Springs.bouncy(), label = "dot")
                Box(Modifier.size(22.dp).border(2.dp, ring, CircleShape), contentAlignment = Alignment.Center) { Box(Modifier.size(dot).background(ring, CircleShape)) }
                Spacer(Modifier.width(12.dp))
            }
            Column(Modifier.weight(1f)) {
                Txt(b.l, 15.sp, P.ink, FontWeight.SemiBold)
                if (b.s.isNotEmpty()) Txt(b.s, 13.sp, P.soft)
            }
            if (b.i != null && !b.radio) Icon("fwd", P.faint, 14.dp)
        }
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
                line.forEach { (v, l) -> Column(Modifier.weight(1f)) { Txt(v, 16.sp, P.ink, FontWeight.Bold, lines = 1, tnum = true); Txt(l, 12.sp, P.soft, lines = 2) } }
                repeat(per - line.size) { androidx.compose.foundation.layout.Spacer(Modifier.weight(1f)) }
            } }
        }
        is PgBlock.Pic -> PicRow(b.g, b.side)
        is PgBlock.Bar -> ShareBar(b.s, b.thin, b.l)
        is PgBlock.Key -> KeyRow(b.it, b.spread)
        is PgBlock.Ruler -> PgRuler(b, a)
        is PgBlock.Orb -> LiveOrb(b.o)
        is PgBlock.Hr -> LiveHr(b.h)
        is PgBlock.Bx -> BxExplorer(b.d, a.go)
        is PgBlock.Bx2 -> BxPlots(b.d)
        is PartB -> Part(b, tap)
        is PgBlock.Det -> Row(
            Modifier.fillMaxWidth().then(if (b.i != null) Modifier.squish(b.l, sink = 0.98f, tilt = 0f) { tap(b.i) } else Modifier).padding(vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Txt(b.l, 15.sp, P.accent, FontWeight.SemiBold, modifier = Modifier.weight(1f))
            val turn by animateFloatAsState(if (b.open) 90f else 0f, Springs.medium(), label = "det")
            Icon("fwd", P.accent, 14.dp, modifier = Modifier.rotate(turn))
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
