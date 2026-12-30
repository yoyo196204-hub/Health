package app.health

import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.Placeable
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.util.lerp
import kotlinx.coroutines.flow.first
import kotlin.math.pow
import kotlin.math.roundToInt

/**
 * Recovery, the first subject drawn once at three sizes (Topic.kt). [part] is what stands behind the number; on Today it
 * is there only when it speaks of the very figure Today shows, so the two can never disagree.
 */
class RecV(val f: Float, val v: String, val unit: String, val level: String, val zone: String, val rest: Int, val part: HeroV?) {
    /** The one line under the word: what to do about it. */
    val head get() = part?.head ?: ""
    val says get() = listOf("Recovery $v $unit".trim(), zone, head).filter { it.isNotBlank() }.joinToString(". ")

    companion object {
        fun of(h: HeroV, rest: Int) = RecV(h.ringF, h.ringV, if (h.ringF > 0f) "" else listOf(h.ringU, h.ringL).filter { it.isNotBlank() }.joinToString(" "), h.level, h.zone, rest, h)
        fun of(d: TodayData, h: HeartData?): RecV {
            val part = h?.hero?.takeIf { it.ringV == d.rec.v }
            return RecV(d.rec.f, d.rec.v, if (d.rec.f > 0f) "" else d.rec.u, d.rec.z, part?.zone ?: d.rec.l, h?.rest ?: 60, part)
        }
    }
}

/** Each signal in one plain line: what it is, and which way is good. The studies are in the sheet behind "How the number is made". */
private val MEANS = mapOf(
    "rc-hrv" to "Tiny differences between heartbeats. Above your usual is a good sign.",
    "rc-rhr" to "Beats a minute at rest. Below your usual is a good sign.",
    "rc-sleep" to "Last night against the hours you need.",
    "rc-night" to "Breaths a minute asleep. A clear rise can be an early sign of illness.",
)

/** The ring's own size, as on the whole screen; smaller, it is the same ring drawn smaller. */
private val BIG = 176.dp
private const val GLANCE = 88f / 176f
private const val CARD = 118f / 176f

/** The recovery ring: it and the liquid in it beat together at your resting heart rate. */
@Composable
internal fun RecRing(r: RecV, topic: Topic, flown: () -> Float) {
    val P = LocalPalette.current; val lean = LocalLean.current; val moving = LocalMotion.current; val c = P.zone(zoneOf(r.level))
    val big = with(LocalDensity.current) { 48.dp.toSp() }; val small = with(LocalDensity.current) { 14.dp.toSp() }
    Ring(r.f, c, BIG, 15.dp, Modifier.graphicsLayer { val b = if (moving && r.f > 0f) 1f + 0.035f * beat(lean.clock.doubleValue, r.rest) else 1f; scaleX = b; scaleY = b }, glow = r.f > 0f) {
        Liquid(r.f.coerceIn(0f, 1f), c, Mood.Beat, Modifier.fillMaxSize().padding(21.dp), topic.slosh, r.rest)
        Column(Modifier.graphicsLayer { alpha = (1f - 2f * flown()).coerceAtLeast(0f) }, horizontalAlignment = Alignment.CenterHorizontally) {
            Count(r.v, big, P.ink)
            // Small print stays readable: it shrinks less than the ring around it.
            if (r.unit.isNotBlank()) Txt(r.unit, small, P.soft, FontWeight.Medium, lines = 1, modifier = Modifier.graphicsLayer {
                val p = topic.t.at; val s = if (p <= 1f) lerp(1.5f, 1.22f, p) else lerp(1.22f, 1f, p - 1f); transformOrigin = TransformOrigin(0.5f, 0f); scaleX = s; scaleY = s
            })
            else r.part?.pips?.takeIf { it.isNotEmpty() }?.let { pips ->
                Spacer(Modifier.height(6.dp))
                Row(Modifier.graphicsLayer { alpha = topic.t.at.coerceIn(0f, 1f) }, horizontalArrangement = Arrangement.spacedBy(6.dp)) { pips.forEachIndexed { j, (l, on) -> Pip(on, c, j, l) } }
            }
        }
    }
}

/**
 * Recovery in its tab. [orb] is its ring, which flies to the top as the screen scrolls; [see] opens what a signal comes
 * from. Without a [RecV.part] a tap goes to Heart instead of growing into nothing.
 */
@Composable
internal fun Recovery(topic: Topic, now: RecV, head: HeadState, orb: Orb, go: (Go) -> Unit, see: (String) -> Unit, modifier: Modifier = Modifier) {
    // Open on the whole screen, it keeps the last detail it had while newer figures are on their way: it never goes blank.
    val kept = remember { arrayOf(now) }; if (now.part != null || !topic.over) kept[0] = now
    val r = kept[0]; val part = r.part
    // Something that lives elsewhere waits until this has shrunk back into its place; the evidence opens over it.
    var next by remember { mutableStateOf<(() -> Unit)?>(null) }
    LaunchedEffect(next) { val n = next ?: return@LaunchedEffect; val home = snapshotFlow { topic.over to topic.size }.first { (over, size) -> !over || size == 2 }.let { !it.first }; next = null; if (home) n() }
    val leave: (() -> Unit) -> Unit = { n -> if (topic.over) topic.set(topic.rest); next = n }
    val out: (Go) -> Unit = { g -> if (g.href?.startsWith("#why") == true) go(g) else leave { go(g) } }
    val button = @Composable { part?.btn?.let { (t, g) -> Spacer(Modifier.height(12.dp)); Solid(t, LocalPalette.current.let { if (r.f > 0f) it.zone(zoneOf(r.level)) else it.heart }) { out(g) } } }
    val hint = @Composable { part?.hint?.let { t ->
        val P = LocalPalette.current
        Spacer(Modifier.height(10.dp)); Txt(t, 12.sp, P.soft)
        if (part.hintB.isNotBlank()) Txt(part.hintB, 14.sp, P.heart, FontWeight.SemiBold, modifier = Modifier.squish(part.hintB) { go(Go.act("zepp")) }.padding(vertical = 10.dp))
    } }
    val above: @Composable (Boolean) -> Unit = { full ->
        Column(Modifier.fillMaxWidth()) {
            if (part != null) {
                Txt(part.sub, 14.sp, LocalPalette.current.soft)
                Spacer(Modifier.height(8.dp))
                part.parts.forEachIndexed { j, p -> PartRow(p, j, if (full || topic.rest == 1) ({ leave { see(p.to) } }) else null) }
                if (topic.rest == 1) { button(); hint() }
            }
        }
    }
    TopicSlot(topic, r.says, head.scroll, modifier, if (part == null) ({ go(Go.href("#recovery-rec")) }) else null, { scroll ->
        RecLayout(topic, r, scroll, { RecRing(r, topic) { 0f } }, { above(true) }) {
            val P = LocalPalette.current; val zc = P.zone(zoneOf(r.level))
            Column(Modifier.fillMaxWidth()) {
                if (part == null) return@Column
                if (part.parts.any { it.z != null }) Txt("The mark is your usual, or the sleep you need. Right is better.", 12.sp, P.soft)
                part.why.forEach { w ->
                    Row(Modifier.fillMaxWidth().squish(w.t, sink = 0.98f) { out(Go.href(w.href)) }.padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(6.dp).background(zc, CircleShape)); Spacer(Modifier.width(10.dp))
                        Txt(w.t, 14.sp, P.ink2, modifier = Modifier.weight(1f)); Icon("fwd", P.faint, 14.dp)
                    }
                }
                Spacer(Modifier.height(8.dp))
                NoteWithLink(part.note, part.how, out)
                if (topic.rest == 0) { button(); hint() }
                Spacer(Modifier.height(20.dp))
                Txt("What each one tells you", 17.sp, P.ink, FontWeight.SemiBold)
                part.parts.forEach { p ->
                    val t = MEANS[p.to] ?: return@forEach
                    Column(Modifier.fillMaxWidth().padding(top = 12.dp)) {
                        Txt(if (p.z == null) "${p.l} · not counted today" else p.l, 14.sp, if (p.z == null) P.soft else P.ink, FontWeight.SemiBold)
                        Txt(t, 14.sp, P.soft)
                    }
                }
            }
        }
    }) { RecLayout(topic, r, null, { OrbHome(head, orb) }, { above(false) }, null) }
}

/**
 * Where everything stands, at every moment between a glance, a card and the whole screen. Each thing is measured once,
 * at one width, and only moved and scaled after, so no word wraps differently on the way and nothing is measured while
 * it moves. The copy in the tab ([scroll] null) and the one over the tabs share these places, so one takes over from the
 * other without a seam.
 */
@Composable
private fun RecLayout(topic: Topic, r: RecV, scroll: ScrollState?, ring: @Composable () -> Unit, above: @Composable () -> Unit, below: (@Composable () -> Unit)?) {
    val P = LocalPalette.current; val zc = P.zone(zoneOf(r.level)); val d = LocalDensity.current
    val roof = WindowInsets.statusBars.getTop(d); val floor = WindowInsets.navigationBars.getBottom(d)
    // Growing to the whole screen the words drop first and the ring slides over after, so neither crosses the other.
    fun early(k: Float) = if (k <= 0f) 2.2f * k else if (k >= 1f) 1f else 1f - (1f - k).pow(2.2f)
    fun late(k: Float) = if (k <= 0f) 0f else if (k >= 1f) 1f + 1.8f * (k - 1f) else k.pow(1.8f)
    Layout(contents = listOf<@Composable () -> Unit>(
        {
            // A wash of the day's colour around the ring, so the card says the day before it is read.
            Box(Modifier.drawBehind { val far = size.width * 2.4f; drawCircle(Brush.radialGradient(listOf(zc.copy(alpha = if (P.dark) 0.16f else 0.11f), Color.Transparent), center, far), far) }) { ring() }
        },
        { Txt("Recovery", 14.sp, P.soft, FontWeight.SemiBold, lines = 1) },
        { Txt(r.zone, 24.sp, P.ink, FontWeight.Bold, lines = 2) },
        { Txt(r.head, 17.sp, P.ink2, FontWeight.SemiBold, lines = 3) },
        { if (scroll != null) Txt(r.head, 17.sp, P.ink2, FontWeight.SemiBold, lines = 3, align = TextAlign.Center) },
        above,
        { below?.invoke() },
    )) { (ri, ey, wo, he, hf, ab, be), c ->
        val wide = if (scroll != null) topic.wide.roundToInt() else c.maxWidth
        if (wide <= 0) return@Layout layout(0, 0) { }
        val pad = 16.dp.toPx(); val inner = (wide - 2 * pad).roundToInt().coerceAtLeast(0)
        val big = BIG.toPx(); val rg = big * GLANCE; val rc = big * CARD
        val text = Constraints(maxWidth = (wide - 3 * pad - rc).roundToInt().coerceAtLeast(0)); val col = Constraints(minWidth = inner, maxWidth = inner)
        val ringP = ri.first().measure(Constraints()); val eyeP = ey.first().measure(text); val wordP = wo.first().measure(text); val headP = he.first().measure(text)
        // Wrapped beside the ring but not under it: there it is set again, centred, and one fades into the other on the way.
        val headW = hf.firstOrNull()?.measure(Constraints(maxWidth = (inner / 1.1f).roundToInt()))?.takeIf { it.height < headP.height }; val headH = (headW ?: headP).height
        val aboveP = ab.first().measure(col); val belowP = be.firstOrNull()?.measure(col)
        val hair = 2.dp.toPx(); val eye = 12f / 14f; val headG = 14f / 17f
        val blockG = eyeP.height * eye + wordP.height + hair + headP.height * headG
        val blockC = eyeP.height * eye + wordP.height + hair + headP.height
        // A glance, and a card.
        val rowG = maxOf(rg, blockG); val low = rowG + 28.dp.toPx(); val topG = 14.dp.toPx()
        val rowC = maxOf(rc, blockC); val aboveC = pad + rowC + 12.dp.toPx(); val tall = aboveC + aboveP.height + pad
        val textG = 14.dp.toPx() + rg + pad; val textC = pad + rc + pad
        val eyeG = topG + (rowG - blockG) / 2; val eyeC = pad + (rowC - blockC) / 2
        // The whole screen: the ring in the middle, what it means under it, then what it is made of.
        val w = c.maxWidth.toFloat(); val ringF = roof + 64.dp.toPx(); val wordF = ringF + big + 14.dp.toPx(); val headF = wordF + wordP.height * 1.25f + hair
        val aboveF = headF + headH * 1.1f + 16.dp.toPx(); val belowF = aboveF + aboveP.height + 8.dp.toPx()
        if (scroll == null) {
            if (topic.wide != wide.toFloat()) topic.wide = wide.toFloat()
            if (topic.low != low) topic.low = low
            if (topic.tall != tall) topic.tall = tall
        }
        val high = if (scroll == null) lerp(low, tall, if (topic.over) topic.t.at.coerceAtMost(1f) else topic.t.at).coerceAtLeast(0f)
            else belowF + (belowP?.height ?: 0) + floor + 28.dp.toPx()
        fun Placeable.PlacementScope.put(p: Placeable, x: Triple<Float, Float, Float>, y: Triple<Float, Float, Float>, s: Triple<Float, Float, Float>, seen: (Float) -> Float = { 1f }) = p.placeWithLayer(0, 0) {
            val at = topic.t.at; val ox = if (scroll != null) topic.home.x else 0f; val oy = if (scroll != null) topic.home.y else 0f
            fun mix(t: Triple<Float, Float, Float>, o: Float, up: Float, way: (Float) -> Float) = if (at <= 1f) o + lerp(t.first, t.second, at) + up else lerp(o + t.second + up, t.third, way(at - 1f))
            transformOrigin = TransformOrigin(0f, 0f); val k = mix(s, 0f, 0f, ::late); scaleX = k; scaleY = k; alpha = seen(at)
            translationX = mix(x, ox, 0f, ::late); translationY = mix(y, oy, (scroll?.value ?: 0).toFloat(), ::early)
        }
        layout(c.maxWidth, high.roundToInt()) {
            put(ringP, Triple(14.dp.toPx(), pad, (w - big) / 2), Triple(topG + (rowG - rg) / 2, pad + (rowC - rc) / 2, ringF), Triple(GLANCE, CARD, 1f))
            put(eyeP, Triple(textG, textC, (w - eyeP.width * 1.2f) / 2), Triple(eyeG, eyeC, roof + 30.dp.toPx() - eyeP.height * 0.6f), Triple(eye, eye, 1.2f))
            put(wordP, Triple(textG, textC, (w - wordP.width * 1.25f) / 2), Triple(eyeG + eyeP.height * eye, eyeC + eyeP.height * eye, wordF), Triple(1f, 1f, 1.25f))
            put(headP, Triple(textG, textC, (w - headP.width * 1.1f) / 2), Triple(eyeG + eyeP.height * eye + wordP.height + hair, eyeC + eyeP.height * eye + wordP.height + hair, headF), Triple(headG, 1f, 1.1f)) { if (headW == null) 1f else (1f - (it - 1f) / 0.3f).coerceIn(0f, 1f) }
            headW?.let { put(it, Triple(textG, textC, (w - it.width * 1.1f) / 2), Triple(headF, eyeC + eyeP.height * eye + wordP.height + hair, headF), Triple(1f, 1f, 1.1f)) { p -> ((p - 1.3f) / 0.3f).coerceIn(0f, 1f) } }
            // Uncovered by the card's own edge as it grows; as a glance they are not there at all.
            if (scroll != null || topic.t.at > 0f) put(aboveP, Triple(pad, pad, (w - inner) / 2), Triple(aboveC, aboveC, aboveF), Triple(1f, 1f, 1f)) { ((it - 0.1f) / 0.6f).coerceIn(0f, 1f) }
            belowP?.let { put(it, Triple(pad, pad, (w - inner) / 2), Triple(tall, tall, belowF), Triple(1f, 1f, 1f)) { p -> ((p - 1.2f) / 0.6f).coerceIn(0f, 1f) } }
        }
    }
}
private operator fun <T> List<T>.component6() = this[5]
private operator fun <T> List<T>.component7() = this[6]
