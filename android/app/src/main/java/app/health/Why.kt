package app.health

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONObject

// ---------- the figures, as the page hands them over (native.js shellWhy) ----------

/** One evidence sheet: how strong the evidence is, what kind it is, what it says, and where it comes from. */
class WhyData(
    val key: String, val lv: Int, val level: String, val g: String, val title: String,
    /** Paragraphs, each a list of runs: the words and "b" (bold), "i" (italic) or "" (plain). */
    val body: List<List<Pair<String, String>>>, val refs: List<String>,
) : SheetData {
    companion object {
        fun of(o: JSONObject): WhyData {
            val b = o.optJSONArray("body"); val r = o.optJSONArray("refs")
            val body = if (b == null) emptyList() else (0 until b.length()).map { runsOf(b.optJSONArray(it)) }.filter { it.isNotEmpty() }
            return WhyData(
                o.optString("key"), o.optInt("lv"), o.optString("level"), o.optString("g"), o.optString("title"), body,
                if (r == null) emptyList() else (0 until r.length()).map { r.optString(it) }.filter { it.isNotBlank() },
            )
        }
    }
}

// ---------- the sheet ----------

/**
 * Why the app says what it says: the grade of the evidence on a pill, what kind of study it is, the reasoning with
 * your own figures in bold, and the studies it rests on. It scrolls when it is longer than the screen.
 */
@Composable
fun WhySheet(d: WhyData) {
    val P = LocalPalette.current
    val tall = (LocalConfiguration.current.screenHeightDp * 0.78f).dp
    val c = when (d.lv) { 1 -> P.good; 2 -> P.accent; else -> P.soft }
    Column(Modifier.heightIn(max = tall).verticalScroll(rememberScrollState())) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (d.level.isNotBlank()) {
                Txt(d.level, 12.sp, c, FontWeight.Bold, lines = 1,
                    modifier = Modifier.background(c.copy(alpha = 0.14f), RoundedCornerShape(50)).padding(horizontal = 10.dp, vertical = 3.dp))
                Spacer(Modifier.width(8.dp))
            }
            Txt(d.g, 12.5.sp, P.soft, lines = 2, modifier = Modifier.weight(1f))
        }
        Spacer(Modifier.height(8.dp))
        Txt(d.title, 21.sp, P.ink, FontWeight.Bold, modifier = Modifier.semantics { heading() })
        d.body.forEach { p ->
            Spacer(Modifier.height(12.dp))
            Runs(p, Modifier.fillMaxWidth())
        }
        if (d.refs.isNotEmpty()) {
            Spacer(Modifier.height(18.dp))
            Eyebrow("Sources")
            d.refs.forEachIndexed { i, r ->
                Spacer(Modifier.height(6.dp))
                Row {
                    Txt("${i + 1}.", 12.5.sp, P.faint, tnum = true, modifier = Modifier.width(22.dp))
                    Txt(r, 12.5.sp, P.soft, modifier = Modifier.weight(1f))
                }
            }
        }
        Spacer(Modifier.height(8.dp))
    }
}

/** One paragraph as the page hands it over (native.js shellWhyRuns): runs of words, each "b", "i" or "". */
internal fun runsOf(p: org.json.JSONArray?): List<Pair<String, String>> =
    if (p == null) emptyList() else (0 until p.length()).mapNotNull { j -> p.optJSONArray(j)?.let { it.optString(0) to it.optString(1) } }.filter { it.first.isNotEmpty() }

/** A paragraph with your own figures in bold. */
@Composable
internal fun Runs(p: List<Pair<String, String>>, modifier: Modifier = Modifier, size: Float = 15f, color: androidx.compose.ui.graphics.Color? = null) {
    val P = LocalPalette.current
    BasicText(
        buildAnnotatedString {
            p.forEach { (t, s) ->
                when (s) {
                    "b" -> withStyle(SpanStyle(fontWeight = FontWeight.SemiBold, color = P.ink)) { append(t) }
                    "i" -> withStyle(SpanStyle(fontStyle = FontStyle.Italic)) { append(t) }
                    else -> append(t)
                }
            }
        },
        modifier,
        style = TextStyle(color = color ?: P.ink2, fontSize = size.sp, lineHeight = (size * 1.45f).sp),
    )
}
