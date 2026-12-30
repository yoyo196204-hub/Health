package app.health

import androidx.compose.animation.core.snap
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONArray
import org.json.JSONObject

// ---------- the figures, as the page hands them over (native.js shellWatch) ----------

data class WvRow(val k: String, val l: String, val sub: String, val v: String, val u: String, val chg: String?, val tone: String, val spark: List<Float?>)
data class WvCat(val id: String, val n: String, val icon: String, val c: String, val rows: List<WvRow>)
data class WvDay(val d: String, val v: String, val h: Float, val neg: Boolean)
data class WvWeek(val dev: Boolean, val title: String, val note: List<Pair<String, String>>, val rows: List<WvDay>)

/** The watch's page: every measure by kind, or one measure's chart and what changed (view-watch.js). */
class WatchData(
    val key: String, val title: String, val sub: String, val how: LinkV?, val range: String, val ranges: List<Pair<String, String>>,
    // The list
    val cat: String, val src: String, val srcHow: LinkV?, val cats: List<WvCat>, val sync: Boolean,
    // One measure
    val c: String, val none: String?, val mean: String, val u: String, val meanOf: String, val chart: ChartV?,
    val stats: List<Pair<String, String>>, val what: List<List<Pair<String, String>>>, val wk: WvWeek?, val ev: String, val evHow: LinkV?,
) {
    companion object {
        private fun <T> JSONArray?.each(f: (JSONArray, Int) -> T?): List<T> = if (this == null) emptyList() else (0 until length()).mapNotNull { f(this, it) }
        private fun link(o: JSONObject?): LinkV? = o?.let { LinkV(it.optString("t"), it.optString("href")) }
        private fun pairs(a: JSONArray?) = a.each { x, i -> x.optJSONArray(i)?.let { it.optString(0) to it.optString(1) } }

        fun of(o: JSONObject): WatchData {
            val wk = o.optJSONObject("wk")?.let { w ->
                WvWeek(w.optBoolean("dev"), w.optString("title"), runsOf(w.optJSONArray("note")),
                    w.optJSONArray("rows").each { x, i -> x.optJSONObject(i)?.let { WvDay(it.optString("d"), it.optString("v"), it.optDouble("h", 0.0).toFloat().coerceIn(0f, 1f), it.optBoolean("neg")) } })
            }
            return WatchData(
                o.optString("key"), o.optString("title"), o.optString("sub"), link(o.optJSONObject("how")), o.optString("range"), pairs(o.optJSONArray("ranges")),
                o.optString("cat"), o.optString("src"), link(o.optJSONObject("srcHow")),
                o.optJSONArray("cats").each { x, i ->
                    x.optJSONObject(i)?.let { c ->
                        WvCat(c.optString("id"), c.optString("n"), c.optString("icon"), c.optString("c"), c.optJSONArray("rows").each { y, j ->
                            y.optJSONObject(j)?.let { r ->
                                val ch = r.optJSONObject("chg"); val sp = r.optJSONArray("spark")
                                WvRow(r.optString("k"), r.optString("l"), r.optString("sub"), r.optString("v"), r.optString("u"), ch?.optString("t"), ch?.optString("tone") ?: "",
                                    if (sp == null) emptyList() else (0 until sp.length()).map { k -> if (sp.isNull(k)) null else sp.optDouble(k).toFloat().takeIf { it.isFinite() } })
                            }
                        })
                    }
                },
                o.optBoolean("sync"),
                o.optString("c"), if (o.has("none")) o.optString("none") else null, o.optString("mean"), o.optString("u"), o.optString("meanOf"),
                HeartData.chart(o.optJSONObject("chart")), pairs(o.optJSONArray("stats")),
                o.optJSONArray("what").each { x, i -> runsOf(x.optJSONArray(i)).takeIf { it.isNotEmpty() } }, wk,
                o.optString("ev"), link(o.optJSONObject("evHow")),
            )
        }
    }
}

// ---------- the screen ----------

@Composable
fun WatchScreen(d: WatchData, go: (Go) -> Unit) {
    val P = LocalPalette.current
    Headed(d.title, under = d.sub, size = 26.sp, part = d.cat + d.range, lead = { BackButton { go(Go.act("close")) } },
        trail = { d.how?.let { h -> Txt(h.t, 13.sp, P.accent, FontWeight.SemiBold, lines = 1, modifier = Modifier.squish(h.t) { go(Go.href(h.href)) }.padding(vertical = 10.dp)) } },
        pin = { Seg(d.ranges, d.range) { if (it != d.range) go(Go.act("wvrange", "v" to it)) } }) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp)) {
            if (d.key.isEmpty()) WatchList(d, go) else WatchMeasure(d, go)
            Spacer(Modifier.height(96.dp))
        }
    }
}

@Composable
private fun WatchList(d: WatchData, go: (Go) -> Unit) {
    val P = LocalPalette.current
    Txt(d.src, 12.5.sp, P.soft)
    d.srcHow?.let { NoteWithLink("", it, go) }
    Spacer(Modifier.height(10.dp))
    // The kinds, each in its colour; one with nothing in this period says so when tapped.
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).arrive(1), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        d.cats.forEach { c ->
            val on = c.id == d.cat; val col = P.named(c.c); val has = c.rows.isNotEmpty()
            Row(
                Modifier.squish(c.n, sink = 0.92f, tilt = 0f, haptic = if (has) "tick" else "warn") { go(Go.act("wvcat", "v" to c.id, "n" to c.n)) }
                    .background(if (on) col.copy(alpha = 0.16f) else P.bg3, RoundedCornerShape(50)).padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(c.icon, if (has) col else P.faint, 16.dp)
                Spacer(Modifier.width(6.dp))
                Txt(c.n, 13.5.sp, if (on) col else if (has) P.ink2 else P.faint, if (on) FontWeight.Bold else FontWeight.Medium, lines = 1)
            }
        }
    }
    Spacer(Modifier.height(12.dp))
    val on = d.cats.firstOrNull { it.id == d.cat }
    // Switching kind slides the list the way the chips moved.
    val moving = LocalMotion.current
    val order = d.cats.map { it.id }
    AnimatedContent(on, transitionSpec = {
        val dir = if (order.indexOf(targetState?.id) >= order.indexOf(initialState?.id)) 1 else -1
        beside(dir, moving)
    }, contentKey = { "${it?.id}-${d.range}" }, label = "cat") { c ->
        if (c == null || c.rows.isEmpty()) {
            Column(Modifier.fillMaxWidth().card().padding(18.dp)) {
                Txt("Nothing from the watch in this period.", 15.sp, P.soft)
                Spacer(Modifier.height(12.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (d.sync) Txt("Sync now", 14.sp, P.accent, FontWeight.Bold, modifier = Modifier.squish("Sync now") { go(Go.act("sync")) }.padding(vertical = 6.dp))
                    Txt("Bring in history", 14.sp, P.accent, FontWeight.SemiBold, modifier = Modifier.squish("Bring in history") { go(Go.href("#set-sources")) }.padding(vertical = 6.dp))
                }
            }
        } else {
            val col = P.named(c.c)
            Column(Modifier.fillMaxWidth().card().padding(vertical = 6.dp)) {
                Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(c.icon, col, 18.dp); Spacer(Modifier.width(8.dp)); Txt(c.n, 16.sp, P.ink, FontWeight.Bold, lines = 1)
                }
                c.rows.forEachIndexed { i, r -> WatchRow(r, col, i, go) }
            }
        }
    }
    Spacer(Modifier.height(10.dp))
    Txt("Tap a figure for its chart and change.", 12.5.sp, P.soft)
}

@Composable
private fun WatchRow(r: WvRow, col: androidx.compose.ui.graphics.Color, i: Int, go: (Go) -> Unit) {
    val P = LocalPalette.current
    Row(
        Modifier.fillMaxWidth().arrive(i + 2).squish("${r.l}, ${r.v} ${r.u}", sink = 0.97f, tilt = 0f) { go(Go.href("#watch-${r.k}")) }
            .padding(horizontal = 16.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Txt(r.l, 15.sp, P.ink, FontWeight.SemiBold, lines = 1)
            Txt(r.sub, 12.sp, P.soft, lines = 1, tnum = true)
        }
        Spark(remember(r.spark) { val n = (r.spark.size - 1).coerceAtLeast(1); r.spark.mapIndexedNotNull { j, x -> x?.let { j.toFloat() / n to it } } }, col, Modifier.width(64.dp).height(26.dp), wash = false)
        Spacer(Modifier.width(12.dp))
        Column(horizontalAlignment = Alignment.End, modifier = Modifier.width(84.dp)) {
            Txt(r.v, 17.sp, P.ink, FontWeight.Bold, lines = 1, tnum = true)
            Txt(r.u, 11.sp, P.soft, lines = 1)
            r.chg?.let { Txt(it, 11.5.sp, when (r.tone) { "good" -> P.good; "bad" -> P.bad; else -> P.faint }, FontWeight.SemiBold, lines = 1, tnum = true) }
        }
        Spacer(Modifier.width(6.dp))
        Icon("fwd", P.faint, 14.dp)
    }
}

@Composable
private fun WatchMeasure(d: WatchData, go: (Go) -> Unit) {
    val P = LocalPalette.current; val col = P.named(d.c)
    if (d.none != null) {
        Box(Modifier.fillMaxWidth().card().padding(18.dp)) { Txt(d.none, 15.sp, P.soft) }
        return
    }
    Column(Modifier.fillMaxWidth().arrive(1).card().padding(16.dp)) {
        Row(verticalAlignment = Alignment.Bottom, modifier = Modifier.semantics { contentDescription = "${d.mean} ${d.u}, ${d.meanOf}" }) {
            Count(d.mean, 34.sp, P.ink)
            if (d.u.isNotEmpty()) { Spacer(Modifier.width(4.dp)); Txt(d.u, 14.sp, P.soft, modifier = Modifier.padding(bottom = 6.dp)) }
        }
        Txt("${d.meanOf} · drag across the chart to read any point", 12.5.sp, P.soft)
        Spacer(Modifier.height(10.dp))
        d.chart?.let { ScrubChart(it, 190.dp) } ?: Txt("Not enough readings in this period to draw.", 13.sp, P.soft)
        if (d.stats.isNotEmpty()) {
            Spacer(Modifier.height(12.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                d.stats.forEach { (v, l) ->
                    Column(Modifier.weight(1f)) { Txt(v, 15.sp, P.ink, FontWeight.Bold, lines = 1, tnum = true); Txt(l, 11.5.sp, P.soft, lines = 2) }
                }
            }
        }
    }
    Spacer(Modifier.height(12.dp))
    Column(Modifier.fillMaxWidth().arrive(2).card().padding(16.dp)) {
        Txt("What changed", 17.sp, P.ink, FontWeight.Bold, modifier = Modifier.semantics { heading() })
        d.what.forEach { Spacer(Modifier.height(8.dp)); Runs(it, Modifier.fillMaxWidth(), 14.5f) }
        d.wk?.let { w ->
            Spacer(Modifier.height(16.dp))
            Txt(w.title, 14.sp, P.ink, FontWeight.SemiBold)
            Spacer(Modifier.height(8.dp))
            Weekdays(w, col)
            Spacer(Modifier.height(8.dp))
            Runs(w.note, Modifier.fillMaxWidth(), 12.5f, P.soft)
        }
    }
    Spacer(Modifier.height(12.dp))
    Column(Modifier.fillMaxWidth().arrive(3).padding(horizontal = 4.dp)) {
        Txt(d.ev, 13.sp, P.soft)
        d.evHow?.let { NoteWithLink("", it, go) }
    }
}

/** Seven bars that grow on a spring: totals from the floor, or a level's difference above and below your mean. */
@Composable
private fun Weekdays(w: WvWeek, col: androidx.compose.ui.graphics.Color) {
    val P = LocalPalette.current; val moving = LocalMotion.current
    Row(Modifier.fillMaxWidth().height(if (w.dev) 120.dp else 100.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        w.rows.forEachIndexed { i, r ->
            val h by animateFloatAsState(r.h, if (moving) Springs.fill<Float>() else snap<Float>(), label = "wk$i")
            Column(Modifier.weight(1f).fillMaxHeight().semantics { contentDescription = "${r.d} ${r.v}" }, horizontalAlignment = Alignment.CenterHorizontally) {
                Txt(r.v, 10.5.sp, P.ink2, lines = 1, tnum = true)
                Canvas(Modifier.weight(1f).fillMaxWidth().padding(vertical = 4.dp)) {
                    val bw = size.width * 0.62f; val x = (size.width - bw) / 2; val rad = androidx.compose.ui.geometry.CornerRadius(bw / 3)
                    val c = if (w.dev && r.neg) col.copy(alpha = 0.45f) else col
                    if (!w.dev) {
                        val bh = (size.height * h).coerceAtLeast(2f)
                        drawRoundRect(c, Offset(x, size.height - bh), androidx.compose.ui.geometry.Size(bw, bh), rad)
                    } else {
                        val mid = size.height / 2; val bh = (mid * h).coerceAtLeast(2f)
                        drawLine(P.line, Offset(0f, mid), Offset(size.width, mid), 1f)
                        drawRoundRect(c, Offset(x, if (r.neg) mid else mid - bh), androidx.compose.ui.geometry.Size(bw, bh), rad)
                    }
                }
                Txt(r.d, 11.sp, P.soft, lines = 1)
            }
        }
    }
}
