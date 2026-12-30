package app.health

import androidx.compose.ui.semantics.heading
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONArray
import org.json.JSONObject

// ---------- adding food, as the page hands it over (native.js shellAdd) ----------

class AddRow(
    val kind: String, val l: String, val s: String, val k: String, val qty: String, val act: String?, val d: Map<String, String>,
    val id: String, val yours: Boolean, val edit: Boolean, val del: Map<String, String>?, val btns: List<Pair<String, Go>>,
)
class AddCat(val c: String, val l: String, val n: String, val on: Boolean)

class AddData(
    val m: String, val title: String, val sub: String, val k: String, val meals: List<Pair<String, String>>, val q: String, val find: Int,
    val cats: List<AddCat>, val rows: List<AddRow>, val footT: String, val footS: String, val over: Boolean,
    val form: PageData? = null,
) {
    companion object {
        private fun d(o: JSONObject?): Map<String, String> = o?.let { j -> j.keys().asSequence().associateWith { j.optString(it) } } ?: emptyMap()
        private fun <T> JSONArray?.each(f: (JSONObject) -> T?): List<T> = if (this == null) emptyList() else (0 until length()).mapNotNull { i -> optJSONObject(i)?.let(f) }
        fun of(o: JSONObject): AddData {
            val ms = o.optJSONArray("meals"); val f = o.optJSONObject("foot")
            return AddData(
                o.optString("m"), o.optString("title"), o.optString("sub"), o.optString("k"),
                if (ms == null) emptyList() else (0 until ms.length()).mapNotNull { i -> ms.optJSONArray(i)?.let { it.optString(0) to it.optString(1) } },
                o.optString("q"), o.optInt("find"),
                o.optJSONArray("cats").each { AddCat(it.optString("c"), it.optString("l"), it.optString("n"), it.optBoolean("on")) },
                o.optJSONArray("rows").each { r ->
                    AddRow(
                        r.optString("kind"), r.optString("l"), r.optString("s"), r.optString("k"), r.optString("qty"), r.optString("act").ifEmpty { null },
                        d(r.optJSONObject("d")), r.optString("id"), r.optBoolean("yours"), r.optInt("edit") == 1, r.optJSONObject("del")?.let { d(it) },
                        r.optJSONArray("btns").each { b -> b.optString("act").ifEmpty { null }?.let { a -> b.optString("l") to Go(a, d(b.optJSONObject("d")), null) } },
                    )
                },
                f?.optString("t").orEmpty(), f?.optString("s").orEmpty(), f?.optBoolean("over") ?: false,
                o.optJSONObject("form")?.let { PageData.of(it) }?.takeIf { it.blocks.isNotEmpty() },
            )
        }
    }
}

/**
 * Adding to a meal: the meal, a search typed here and run by the page, the lists (your usual, recent, plates, the
 * library), and what the meal and the day come to. A tap adds one; hold a food for any amount; − and + on one
 * already in the meal. Each does what the page's own row does.
 */
@Composable
fun AddScreen(d: AddData, go: (Go) -> Unit, query: (String) -> Unit) {
    val P = LocalPalette.current; val feel = LocalFeel.current; val focus = LocalFocusManager.current
    var q by remember(d.m) { mutableStateOf(d.q) }
    val fr = remember { FocusRequester() }
    LaunchedEffect(d.find) { if (d.find > 0) try { fr.requestFocus() } catch (_: Exception) { } }
    val list = rememberLazyListState()
    LaunchedEffect(d.q, d.cats.firstOrNull { it.on }?.c) { list.scrollToItem(0) }
    fun set(t: String) { q = t.take(60); query(q) }

    Column(Modifier.fillMaxSize()) {
        // The search stays in reach over a list that can be hundreds long, so this top is one size, set as the others are.
        Row(Modifier.fillMaxWidth().padding(start = 4.dp, end = 16.dp, top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            BackButton { go(Go.act("close")) }
            Column(Modifier.weight(1f).padding(start = 4.dp)) {
                Eyebrow(d.sub)
                Txt(d.title, 26.sp, P.ink, FontWeight.Bold, lines = 1, spacing = (-0.4).sp, modifier = Modifier.semantics { heading() })
            }
        }
        Column(Modifier.padding(horizontal = 16.dp)) {
            Spacer(Modifier.height(10.dp))
            Seg(d.meals, d.m, small = true) { if (it != d.m) go(Go.act("addmeal", "v" to it)) }
            Spacer(Modifier.height(10.dp))
            Row(Modifier.fillMaxWidth().height(46.dp).background(P.bg3, RoundedCornerShape(16.dp)).padding(start = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon("search", P.soft, 19.dp)
                Spacer(Modifier.width(8.dp))
                Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                    if (q.isEmpty()) Txt("Search: roti, dal, anda…", 15.sp, P.faint, lines = 1)
                    BasicTextField(
                        q, { set(it) }, Modifier.fillMaxWidth().focusRequester(fr).semantics { contentDescription = "Search foods" },
                        singleLine = true, textStyle = TextStyle(color = P.ink, fontSize = 15.sp), cursorBrush = SolidColor(P.accent),
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search), keyboardActions = KeyboardActions(onSearch = { focus.clearFocus() }),
                    )
                }
                if (q.isNotEmpty()) Box(Modifier.size(40.dp).squish("Clear the search", sink = 0.9f, tilt = 0f, haptic = "tick") { set("") }, contentAlignment = Alignment.Center) { Txt("×", 20.sp, P.soft) }
                Box(Modifier.size(44.dp).squish("Look up a barcode", sink = 0.9f, tilt = 0f) { go(Go.act("scango", "m" to d.m, "k" to d.k)) }, contentAlignment = Alignment.Center) { Icon("scan", P.ink2, 21.dp) }
            }
            Spacer(Modifier.height(10.dp))
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                d.cats.forEach { c ->
                    val on = c.on && q.isEmpty()
                    Row(
                        Modifier.squish(c.l, sink = 0.93f, tilt = 0f, haptic = "tick") { if (q.isNotEmpty()) q = ""; go(Go.act("cat", "c" to c.c)) }
                            .background(if (on) P.accent else P.bg3, RoundedCornerShape(50)).padding(horizontal = 14.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Txt(c.l, 13.5.sp, if (on) P.onAccent else P.ink2, FontWeight.SemiBold, lines = 1)
                        if (c.n.isNotEmpty()) { Spacer(Modifier.width(5.dp)); Txt(c.n, 11.5.sp, if (on) P.onAccent else P.soft, tnum = true) }
                    }
                }
            }
            Spacer(Modifier.height(4.dp))
            Txt("Tap to add one · hold for any amount", 11.5.sp, P.soft, lines = 1)
        }
        LazyColumn(Modifier.weight(1f).fillMaxWidth(), state = list, contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp)) {
            // Quick add, or your own food: the page's form, its boxes typed here and its button pressed here.
            d.form?.let { f -> item(key = "form-${f.key}") { PgBlocks(f, go, Modifier.padding(vertical = 6.dp).card().padding(16.dp)) } }
            itemsIndexed(d.rows, key = { i, r -> "$i${r.kind}${r.id}${r.l}" }) { _, r ->
                when (r.kind) {
                    "head" -> Box(Modifier.padding(top = 14.dp, bottom = 6.dp)) { Eyebrow(r.l) }
                    "empty" -> Column(Modifier.fillMaxWidth().padding(vertical = 18.dp)) {
                        Txt(r.l, 15.sp, P.ink, FontWeight.SemiBold)
                        if (r.s.isNotEmpty()) Txt(r.s, 13.sp, P.soft)
                        if (r.btns.isNotEmpty()) Row(Modifier.padding(top = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            r.btns.forEach { (l, g) -> Box(Modifier.squish(l, sink = 0.93f) { go(g) }.border(1.2.dp, P.line, RoundedCornerShape(14.dp)).padding(horizontal = 14.dp, vertical = 10.dp)) { Txt(l, 14.sp, P.ink, FontWeight.SemiBold) } }
                        }
                    }
                    else -> FoodRow(r, go) { feel("ok") }
                }
            }
        }
        Row(
            Modifier.fillMaxWidth().background(P.bg2).padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Txt(d.footT, 14.sp, P.ink, FontWeight.Bold, lines = 1, tnum = true)
                Txt(d.footS, 12.sp, if (d.over) P.bad else P.soft, lines = 1, tnum = true)
            }
            Spacer(Modifier.width(10.dp))
            Box(Modifier.squish("Done", sink = 0.94f) { go(Go.act("close")) }.background(P.accent, RoundedCornerShape(16.dp)).padding(horizontal = 22.dp, vertical = 12.dp)) {
                Txt("Done", 15.sp, P.onAccent, FontWeight.Bold)
            }
        }
    }
}

@Composable
private fun FoodRow(r: AddRow, go: (Go) -> Unit, felt: () -> Unit) {
    val P = LocalPalette.current; val feel = LocalFeel.current
    val on = r.qty.isNotEmpty()
    val tap = { r.act?.let { a -> go(Go(a, if (r.kind == "food") r.d + ("d" to "1") else r.d, null)) } }
    val shape = RoundedCornerShape(16.dp)
    Row(
        Modifier.fillMaxWidth().padding(vertical = 3.dp)
            .background(if (on) P.fuel.copy(alpha = 0.1f) else P.bg2, shape)
            .pointerInput(r.id, r.act, r.l) {
                detectTapGestures(
                    onTap = { feel("press"); tap() },
                    onLongPress = { if (r.kind == "food" && r.id.isNotEmpty()) { feel("ok"); go(Go("portionof", mapOf("id" to r.id, "m" to (r.d["m"] ?: "")), null)) } },
                )
            }
            .semantics { contentDescription = listOf(r.l, r.s, if (r.k.isNotEmpty()) "${r.k} kcal" else "", if (on) "${r.qty} in this meal" else "").filter { it.isNotEmpty() }.joinToString(", ") }
            .padding(start = 14.dp, end = 6.dp, top = 10.dp, bottom = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Txt(r.l, 15.sp, P.ink, FontWeight.SemiBold, lines = 2, modifier = Modifier.weight(1f, fill = false))
                if (r.yours) { Spacer(Modifier.width(6.dp)); Txt("yours", 11.sp, P.accent, FontWeight.SemiBold) }
            }
            if (r.s.isNotEmpty()) Txt(r.s, 12.sp, P.soft, lines = 2, tnum = true)
        }
        if (r.k.isNotEmpty()) Column(Modifier.padding(horizontal = 8.dp), horizontalAlignment = Alignment.End) {
            Txt(r.k, 15.sp, P.ink, FontWeight.Bold, tnum = true, lines = 1)
            Txt("kcal", 10.5.sp, P.soft)
        }
        when {
            on -> Row(verticalAlignment = Alignment.CenterVertically) {
                Step("−", "Less") { go(Go(r.act ?: "q", r.d + ("d" to "-0.5"), null)) }
                Txt(r.qty, 14.sp, P.ink, FontWeight.Bold, tnum = true, lines = 1)
                Step("+", "More") { go(Go(r.act ?: "q", r.d + ("d" to "0.5"), null)) }
            }
            r.del != null -> Box(Modifier.size(38.dp).squish("Delete ${r.l}", sink = 0.9f, tilt = 0f) { go(Go("delplate", r.del, null)) }, contentAlignment = Alignment.Center) { Txt("×", 19.sp, P.soft) }
            r.edit -> Box(Modifier.size(38.dp).squish("Change ${r.l}", sink = 0.9f, tilt = 0f) { go(Go("cedit", mapOf("id" to r.id), null)) }, contentAlignment = Alignment.Center) { Txt("✎", 16.sp, P.soft) }
        }
        if (!on) Box(Modifier.size(34.dp).background(P.fuel.copy(alpha = 0.14f), CircleShape), contentAlignment = Alignment.Center) { Txt("+", 19.sp, P.fuel, FontWeight.Bold) }
    }
}

@Composable
private fun Step(t: String, label: String, tap: () -> Unit) {
    val P = LocalPalette.current
    Box(Modifier.size(36.dp).squish(label, sink = 0.88f, tilt = 0f, haptic = "tick") { tap() }, contentAlignment = Alignment.Center) { Txt(t, 20.sp, P.ink, FontWeight.SemiBold) }
}
