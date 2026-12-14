package app.health

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONArray
import org.json.JSONObject

// ---------- the log sheet (+), as the page hands it over (native.js shellLog) ----------

class LogTile(val l: String, val s: String, val icon: String, val c: String, val next: Boolean, val go: Go)
class LogTag(val l: String, val full: String, val on: Boolean, val go: Go)
class LogGroup(val h: String, val tiles: List<LogTile>, val days: List<Triple<String, String, Boolean>>, val tags: List<LogTag>, val note: String)

class LogData(val title: String, val hint: String, val groups: List<LogGroup>) : SheetData {
    companion object {
        private fun d(o: JSONObject?): Map<String, String> = o?.let { j -> j.keys().asSequence().associateWith { j.optString(it) } } ?: emptyMap()
        private fun <T> JSONArray?.each(f: (JSONObject) -> T?): List<T> = if (this == null) emptyList() else (0 until length()).mapNotNull { i -> optJSONObject(i)?.let(f) }
        fun of(o: JSONObject) = LogData(
            o.optString("title"), o.optString("hint"),
            o.optJSONArray("groups").each { g ->
                val days = g.optJSONArray("days")
                LogGroup(
                    g.optString("h"),
                    g.optJSONArray("tiles").each { t ->
                        val act = t.optString("act").ifEmpty { null }; val href = t.optString("href").ifEmpty { null }
                        if (act == null && href == null) null
                        else LogTile(t.optString("l"), t.optString("s"), t.optString("icon", "plus"), t.optString("c", "fuel"), t.optBoolean("next"), Go(act, d(t.optJSONObject("d")), href))
                    },
                    if (days == null) emptyList() else (0 until days.length()).mapNotNull { i -> days.optJSONArray(i)?.let { Triple(it.optString(0), it.optString(1), it.optBoolean(2)) } },
                    g.optJSONArray("tags").each { t -> LogTag(t.optString("l"), t.optString("full"), t.optBoolean("on"), Go("daytag", d(t.optJSONObject("d")), null)) },
                    g.optString("note"),
                )
            },
        )
    }
}

@Composable
private fun tone(c: String): Color {
    val P = LocalPalette.current
    return when (c) { "body" -> P.body; "move" -> P.move; "sleep" -> P.sleep; "heart" -> P.heart; "pro" -> P.pro; "good" -> P.good; else -> P.fuel }
}

/**
 * Everything that can be logged, from any screen: the meals (the one due now lit), a quick number, plates, search,
 * the barcode; the scale and the tape; what the day held; the heart tools. Each tile does what the page's own does.
 */
@Composable
fun LogSheet(d: LogData, go: (Go) -> Unit) {
    val P = LocalPalette.current; val feel = LocalFeel.current
    val tall = (LocalConfiguration.current.screenHeightDp * 0.78f).dp
    Column {
        Txt(d.hint, 12.5.sp, P.soft, lines = 1)
        Txt(d.title, 21.sp, P.ink, FontWeight.Bold, lines = 1)
        Column(Modifier.heightIn(max = tall).verticalScroll(rememberScrollState())) {
            d.groups.forEach { g ->
                Spacer(Modifier.height(16.dp))
                Eyebrow(g.h)
                Spacer(Modifier.height(8.dp))
                g.tiles.chunked(4).forEach { row ->
                    Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        row.forEach { t -> Tile(t, Modifier.weight(1f)) { feel("press"); go(t.go) } }
                        repeat(4 - row.size) { Spacer(Modifier.weight(1f)) }
                    }
                }
                if (g.days.size > 1) {
                    val cur = g.days.firstOrNull { it.third }?.first ?: g.days.last().first
                    Seg(g.days.map { it.first to it.second }, cur, small = true) { if (it != cur) go(Go.act("tagday", "v" to it)) }
                    Spacer(Modifier.height(10.dp))
                }
                if (g.tags.isNotEmpty()) {
                    g.tags.chunked(3).forEach { row ->
                        Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            row.forEach { t -> TagChip(t, Modifier.weight(1f)) { go(t.go) } }
                            repeat(3 - row.size) { Spacer(Modifier.weight(1f)) }
                        }
                    }
                }
                if (g.note.isNotEmpty()) Txt(g.note, 12.sp, P.soft, lines = 2)
            }
            Spacer(Modifier.height(6.dp))
        }
    }
}

@Composable
private fun Tile(t: LogTile, modifier: Modifier, tap: () -> Unit) {
    val P = LocalPalette.current; val c = tone(t.c)
    val shape = RoundedCornerShape(18.dp)
    Column(
        modifier.squish(if (t.s.isEmpty()) t.l else "${t.l}, ${t.s}", sink = 0.92f, tilt = 6f) { tap() }
            .background(if (t.next) c.copy(alpha = 0.12f) else P.bg3, shape)
            .then(if (t.next) Modifier.border(1.5.dp, c.copy(alpha = 0.6f), shape) else Modifier)
            .padding(vertical = 10.dp, horizontal = 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Chip(t.icon, c, waiting = t.next, size = 34.dp)
        Spacer(Modifier.height(6.dp))
        Txt(t.l, 12.5.sp, P.ink, FontWeight.SemiBold, lines = 1)
        Txt(t.s.ifEmpty { " " }, 11.sp, P.soft, lines = 1, tnum = true)
    }
}

@Composable
private fun TagChip(t: LogTag, modifier: Modifier, tap: () -> Unit) {
    val P = LocalPalette.current
    val shape = RoundedCornerShape(50)
    Box(
        modifier.squish(if (t.on) "${t.full.ifEmpty { t.l }}, on" else t.full.ifEmpty { t.l }, sink = 0.93f, tilt = 0f, haptic = if (t.on) "tick" else "ok") { tap() }
            .background(if (t.on) P.accent else P.bg3, shape)
            .padding(horizontal = 8.dp, vertical = 9.dp),
        contentAlignment = Alignment.Center,
    ) { Txt(t.l, 13.sp, if (t.on) P.onAccent else P.ink2, FontWeight.SemiBold, lines = 1) }
}
