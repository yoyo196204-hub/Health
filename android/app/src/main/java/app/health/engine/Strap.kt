package app.health.engine

import java.math.BigDecimal
import java.math.RoundingMode
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.round
import kotlin.math.sign
import kotlin.math.sqrt

// Strap recordings, read: a port of the reading side of rec.js (what a recording may hold, people, the list, peers, the
// cached series and analysis), strap-read.js (what one recording means, in plain words) and the figures behind
// strap-trends.js (the newest resting reading, morning HRV and cardio trends, and the watch's calibration against the
// strap). Writing recordings (the vault, IndexedDB, moving and syncing summaries) stays with the web app until the
// strap screens are native. Words and rules are the web engine's, line for line; test/parity.js checks every figure.
@Suppress("UNCHECKED_CAST")
class Strap(val M: Model, recs: List<J>, private val zone: ZoneId = ZoneId.systemDefault()) {
    companion object {
        /** rec.js REC_KINDS: each kind and its name. */
        val KINDS = linkedMapOf("morning" to "Morning check", "spot" to "Spot check", "live" to "Live", "cardio" to "Cardio", "hrr" to "Heart-rate recovery",
            "breathe" to "Breathe", "rf" to "Resonance finder", "ortho" to "Stand-up test", "raw" to "Recording")
        val POS = setOf("lying", "sitting", "standing", "moving")
        const val CAL_DUE = 42
        private val ID = Regex("r\\d{13}[a-z0-9]{0,4}")
        private val PERSON_ID = Regex("p[a-z0-9]{4,12}")
        private val DATE = Regex("\\d{4}-\\d{2}-\\d{2}")
        private val BEAT = Regex("\\d{1,6}")
        private val BAD = setOf("__proto__", "constructor", "prototype")
        private fun num(v: Any?, lo: Double, hi: Double) = Store.num(v, lo, hi)
        private fun rnd(x: Double) = Math.round(x).toDouble()
        private fun r1(x: Double) = Model.r1(x)
        private fun s(v: Any?) = Model.jsStr(v)
        private fun truthy(v: Any?) = when (v) { null -> false; is Boolean -> v; is Double -> v != 0.0 && !v.isNaN(); is String -> v.isNotEmpty(); else -> true }

        /** rec.js plain(): numbers, short strings, booleans and lists and objects of those, to a bounded depth and size. */
        fun plain(v: Any?, depth: Int = 0): Any? = when (v) {
            null, is Boolean -> v
            is Double -> if (v.isFinite()) v else null
            is String -> v.take(200)
            is List<*> -> if (depth > 3) null else v.take(2000).map { plain(it, depth + 1) }
            is Map<*, *> -> if (depth > 3) null else MJ().apply { for (k in v.keys.take(60)) if (k is String && k !in BAD && k.length <= 24) put(k, plain(v[k], depth + 1)) }
            else -> null
        }
        private fun intArr(a: Any?, lo: Double, hi: Double, max: Int): List<Double> =
            (a as? List<Any?>)?.take(max)?.mapNotNull { num(it, lo, hi) }?.map(::rnd) ?: emptyList()

        /** rec.js cleanRec(): one recording as it may be kept, or null. `nowMs` stands in for a missing edit time. */
        fun cleanRec(v: Any?, nowMs: Long): J? {
            val o = Store.obj(v) ?: return null
            val id = Store.str(o["id"], 24); val t0 = num(o["t0"], 1e12, 1e13)
            if (!ID.matches(id) || t0 == null) return null
            val who = o["who"].let { if (it == "me" || (it is String && PERSON_ID.matches(it))) it as String else "me" }
            val r = MJ(); r["id"] = id; r["v"] = 1.0; r["kind"] = if (o["kind"] is String && o["kind"] in KINDS) o["kind"] else "raw"; r["who"] = who; r["t0"] = rnd(t0)
            val ru = intArr(o["ru"], 1.0, 65535.0, 60000); val rr = if (ru.isNotEmpty()) emptyList() else intArr(o["rr"], 195.0, 2600.0, 60000)
            if (ru.isNotEmpty()) r["ru"] = ru else if (rr.isNotEmpty()) r["rr"] = rr
            val beats = (r["ru"] ?: r["rr"]) as List<Double>?
            if (o["pk"] is List<*> && beats != null) {
                val n = beats.size; val pk = ArrayList<List<Double>>()
                for (p in (o["pk"] as List<Any?>).take(40000)) {
                    if (p !is List<*>) continue
                    val i = num(p.getOrNull(0), 0.0, n - 1.0) ?: continue; val ms = num(p.getOrNull(1), -5000.0, 864e5) ?: continue
                    val c = p.getOrNull(3)
                    pk.add(listOf(rnd(i), rnd(ms), rnd(num(p.getOrNull(2), 0.0, 255.0) ?: 0.0), if (c == 0.0 || c == 1.0 || c == 2.0) c as Double else 2.0))
                }
                if (pk.isNotEmpty()) r["pk"] = pk
            }
            (o["tr"] as? List<Any?>)?.let { a -> val tr = a.take(4320).map { rnd(num(it, 30.0, 230.0) ?: 0.0) }; if (tr.any { it != 0.0 }) r["tr"] = tr }
            if (r["ru"] == null && r["rr"] == null && r["tr"] == null) return null
            (o["marks"] as? List<Any?>)?.let { a ->
                val m = a.take(200).mapNotNull { x ->
                    if (x !is List<*>) return@mapNotNull null
                    val t = num(x.getOrNull(0), 0.0, 86400.0) ?: return@mapNotNull null; val l = x.getOrNull(1) as? String ?: return@mapNotNull null
                    if (Store.jsTrim(l).isEmpty()) null else listOf(r1(t), Store.jsTrim(l).take(30))
                }
                if (m.isNotEmpty()) r["marks"] = m.sortedBy { it[0] as Double }
            }
            Store.obj(o["edits"])?.let { ed ->
                val e = MJ()
                fun span(x: Any?): List<Double>? {
                    if (x !is List<*>) return null
                    val a = num(x.getOrNull(0), 0.0, 864e5) ?: return null; val b = num(x.getOrNull(1), 0.0, 864e5) ?: return null
                    return if (b > a) listOf(r1(a), r1(b)) else null
                }
                span(ed["trim"])?.let { e["trim"] = it }
                (ed["ex"] as? List<Any?>)?.let { a -> val ex = a.take(200).mapNotNull(::span); if (ex.isNotEmpty()) e["ex"] = ex }
                Store.obj(ed["beat"])?.let { bt -> val b = MJ(); for (k in bt.keys.take(5000)) if (BEAT.matches(k) && (bt[k] == "keep" || bt[k] == "drop")) b[k] = bt[k]; if (b.isNotEmpty()) e["beat"] = b }
                if (e.isNotEmpty()) r["edits"] = e
            }
            if (o["pos"] is String && o["pos"] in POS) r["pos"] = o["pos"]
            for ((k, n) in listOf("note" to 2000, "title" to 60, "dev" to 40)) { val t = Store.jsTrim(Store.str(o[k], n)); if (t.isNotEmpty()) r[k] = t }
            if (o["inc"] == true) r["inc"] = true
            if (o["live"] == true) r["live"] = true
            if (o["rcv"] == true) r["rcv"] = true
            Store.obj(o["ref"])?.let { f ->
                val k = f["k"]
                if (f["s"] in listOf("hrv", "lab", "cardio") && k is String && DATE.matches(k)) r["ref"] = MJ().apply { put("s", f["s"]); put("k", k); num(f["t"], 1e12, 1e13)?.let { put("t", it) } }
            }
            Store.obj(o["x"])?.let { r["x"] = plain(it) }
            r["at"] = num(o["at"], 1e12, 1e13) ?: nowMs.toDouble()
            return r
        }

        /** A kept recording as the analysis reads it (analysis.js recSeries's input). */
        fun toRec(r: J): Analysis.Rec {
            val ed = r["edits"] as J? ?: emptyMap()
            val pair = { x: Any? -> (x as List<Double>).let { it[0] to it[1] } }
            return Analysis.Rec(
                rr = r["rr"] as List<Double>?, ru = r["ru"] as List<Double>?,
                pk = (r["pk"] as List<List<Double>>? ?: emptyList()).map { Analysis.Packet(it[0].toInt(), it[1]) },
                trim = ed["trim"]?.let(pair), ex = (ed["ex"] as List<Any?>? ?: emptyList()).map(pair),
                beat = (ed["beat"] as Map<String, String>? ?: emptyMap()).mapKeys { it.key.toInt() },
            )
        }
        /** A usual band in ms, as whole numbers unless that would make it look like one number (59–59). */
        fun bandTxt(O: Analysis.Own): String {
            val a = exp(O.lo!!); val b = exp(O.hi!!)
            return if (rnd(a) == rnd(b)) "${fixed(a, 1)}–${fixed(b, 1)}" else "${s(rnd(a))}–${s(rnd(b))}"
        }
        /** JS toFixed: the exact value rounded half away from zero. */
        fun fixed(x: Double, d: Int): String = (if (x < 0) "-" else "") + BigDecimal(abs(x)).setScale(d, RoundingMode.HALF_UP).toPlainString()
        /** lib.js clock: m:ss. */
        fun clock(sec: Double): String { val t = max(0.0, rnd(sec)).toLong(); return "${t / 60}:${(t % 60).toString().padStart(2, '0')}" }
        /** strap-trends.js strapMinutes: the strap's 5-second readings as minute means, null for a minute under 9 readings. */
        fun strapMinutes(tr: List<Double>): List<Double?> {
            val out = ArrayList<Double?>()
            var i = 0
            while (i * 12 + 12 <= tr.size) { val v = tr.subList(i * 12, i * 12 + 12).filter { it != 0.0 }; out.add(if (v.size >= 9) Stats.mean(v) else null); i++ }
            return out
        }
    }

    private val S get() = M.S
    private val R get() = Ref.get
    private val today get() = M.today
    private val all: List<J> = recs
    private fun sec(name: String): J = (S[name] as? J) ?: emptyMap()
    private fun J.d(k: String): Double? = this[k] as? Double
    private fun gap(a: String, b: String) = Days.gap(a, b)
    private fun dayOf(ms: Double) = Instant.ofEpochMilli(ms.toLong()).atZone(zone).toLocalDate().toString()

    // ---------- people ----------
    fun people(): List<J> = (S["people"] as? List<J>) ?: emptyList()
    fun personOf(who: String): J? = if (who == "me") null else people().firstOrNull { it["id"] == who }
    fun personName(who: String, me: String = "You"): String = if (who == "me") me else personOf(who)?.get("n") as? String ?: "Someone removed"
    fun personAge(who: String): Double? {
        if (who == "me") return floor(M.ageYears())
        val by = personOf(who)?.d("by"); return if (by != null && by != 0.0) LocalDate.parse(today).year - by else null
    }
    /** Maximum heart rate: yours from the app's profile; anyone else's from age (Tanaka 2001: 208 − 0.7 × age). */
    fun hrMaxOf(who: String): Double? {
        if (who == "me") return M.hrProfile().max
        val a = personAge(who); return if (a != null && a != 0.0) rnd(208 - 0.7 * a) else null
    }

    // ---------- the list ----------
    fun recList(who: String? = null, kind: String? = null): List<J> =
        all.filter { (who == null || it["who"] == who) && (kind == null || it["kind"] == kind) && it["live"] != true }.sortedByDescending { it.d("t0")!! }
    fun recGet(id: String): J? = all.firstOrNull { it["id"] == id }
    /** The same person's earlier recordings of the same kind and position, newest first; a cardio recording under five minutes is no usual session. */
    private val PEER_CARDIO = 300.0
    fun recPeers(r: J, n: Int = 30): List<J> =
        recList(r["who"] as String, r["kind"] as String).filter { it["id"] != r["id"] && it.d("t0")!! < r.d("t0")!! && (it["pos"] ?: "") == (r["pos"] ?: "") && it["inc"] != true && (r["kind"] != "cardio" || (recRead(it)?.dur ?: 0.0) >= PEER_CARDIO) }.take(n)
    data class Read(val X: Analysis.Series?, val A: Analysis.Result?, val dur: Double)
    private val reads = HashMap<String, Read>()
    /** The series and the whole-recording analysis, worked out once per recording. */
    fun recRead(r: J?): Read? {
        if (r == null) return null
        return reads.getOrPut(r["id"] as String) {
            val X = if (r["ru"] != null || r["rr"] != null) Analysis.recSeries(toRec(r)) else null
            val A = X?.let { Analysis.analyse(it, 0, it.n, it.dur <= 3600) }
            Read(X, A, X?.dur ?: (((r["tr"] as List<*>?)?.size ?: 0) * 5.0))
        }
    }
    /** Whether you changed anything: the trim a session sets for itself (its settling part) does not count. */
    fun recEdited(r: J): Boolean {
        val e = r["edits"] as J? ?: return false
        return e["ex"] != null || e["beat"] != null || (e["trim"] != null && e["trim"] != (r["x"] as J?)?.get("trim0"))
    }
    fun recTitle(r: J): String = r["title"] as String? ?: KINDS[r["kind"]]!!

    // ---------- what one recording means (strap-read.js) ----------
    // tone: good | ok | warn | bad | none.
    data class Take(var tone: String, var head: String, val why: MutableList<String>, var act: String)
    private fun out(tone: String, head: String, why: List<String>, act: String) = Take(tone, head, why.filter { it.isNotEmpty() }.toMutableList(), act)

    /** One verdict, two or three sentences on why, and one thing to do; null when there is nothing honest to say. */
    fun takeaway(r: J, Rd: Read? = recRead(r)): Take? {
        val A = Rd?.A; val x = r["x"] as J? ?: emptyMap(); val whoId = r["who"] as String; val kind = r["kind"] as String
        val who = if (whoId == "me") "you" else personName(whoId); val your = if (whoId == "me") "your" else "${personName(whoId)}'s"
        val loose = if (A != null && A.q < 90) "Only ${A.q}% of the beats came through clean, so read this loosely; wet the electrodes and keep still next time." else ""

        if (kind == "morning" || kind == "spot") {
            if (A == null) return out("none", "Too few clean beats to read", listOf("The strap lost contact or the beats were too irregular to measure HRV."), "Wet the electrodes, tighten the strap and take it again lying still.")
            val peers = recPeers(r).mapNotNull { recRead(it)?.A }
            val O = Analysis.ownRef(A.stats.ln, peers.map { it.stats.ln }); val H = Analysis.ownRef(A.stats.hr, peers.map { it.stats.hr })
            val ms = "${s(r1(A.stats.rmssd))} ms"; val bpm = "${s(rnd(A.stats.hr))} bpm"
            val breath = if (A.br != null && A.br < 9) "Breathing was slow (${s(r1(A.br))} a minute), which raises HRV on its own; breathe normally for a fair reading." else ""
            val spot = if (kind == "spot") "A spot check depends on what you were just doing; a morning check on waking is the one to steer training by." else ""
            if (O.m == null) {
                val (nm, ns) = Analysis.NORMS["rmssd"]!!; val z = (A.stats.rmssd - nm) / ns
                val pop = if (z < -1) "on the low side of" else if (z > 1) "on the high side of" else "inside"
                val need = 7 - O.n
                return out("none", "Learning $your usual", listOf(
                    "HRV $ms at $bpm. That is $pop the range for healthy adults (about ${s(nm - ns)}–${s(nm + ns)} ms), but people differ so much that this says little about ${if (who == "you") "you" else "them"}.",
                    "What matters is change against $your own usual, which needs $need more ${KINDS[kind]!!.lowercase()}${if (need == 1) "" else "s"}.", loose, breath),
                    if (kind == "morning") "Take one each morning on waking, lying still, before coffee." else "Take a morning check on waking to start a baseline.")
            }
            val band = "${bandTxt(O)} ms"; val hrUp = H.word == "above"; val hrDown = H.word == "below"
            // The reading before, against the same band: two low ones in a row say more than one.
            val prevLow = peers.isNotEmpty() && peers[0].stats.ln < O.lo!!
            val t = if (O.word == "within") out(if (hrUp) "ok" else "good", "In ${R.range}", listOf(
                "HRV $ms is inside $your usual band of $band${if (hrUp) ", though heart rate is a little higher than usual ($bpm)" else " and heart rate is ${if (hrDown) "lower than" else "about"} usual ($bpm)"}.",
                if (hrUp) "Heart rate up on its own is a weak signal: caffeine, a warm room or getting up quickly can do it." else "Day-to-day wobble inside this band is noise, not a change."),
                "${R.verdictDo["go"]!![0]}.")
            else if (O.word == "above") out(if (hrUp) "ok" else "good", if (hrUp) "Higher than usual" else "Recovered", listOf(
                "HRV $ms is above $your usual band of $band, with heart rate ${if (hrUp) "higher than usual ($bpm)" else if (hrDown) "lower than usual ($bpm)" else "about usual ($bpm)"}.",
                if (hrUp) "High HRV with a raised heart rate is an unusual mix; it can follow a very hard block or poor sleep, so go by how you feel." else "Your body is showing it has recovered from recent load."),
                if (hrUp) "Train as planned, and ease off if you feel flat." else "A good day for a hard session if one is planned.")
            else if (hrUp) out("bad", "Under strain", listOf(
                "HRV $ms is below $your usual band of $band and heart rate is up ($bpm). Together that is the clearest sign the body has not recovered: hard training, short sleep, alcohol, stress or an illness starting.",
                if (prevLow) "It is the second low reading in a row, which makes it more than a one-off." else ""),
                "Keep today easy: rest, a walk or easy cardio. Move any hard session to a day this comes back.")
            else out("warn", if (prevLow) "Low two days running" else "A little low", listOf(
                "HRV $ms is below $your usual band of $band, with heart rate about usual ($bpm).",
                if (prevLow) "Two low readings in a row are worth acting on even without a raised heart rate." else "One low reading with a normal heart rate is a weak signal on its own."),
                if (prevLow) "Make today easier than planned and protect tonight's sleep." else "Train as planned but add nothing extra, and check again tomorrow.")
            t.why.addAll(listOf(loose, breath, spot).filter { it.isNotEmpty() })
            return dayCall(t, r)
        }

        if (kind == "cardio") {
            val max = hrMaxOf(whoId); val L = if (Rd?.X != null && max != null && max != 0.0) Analysis.hrLoad(Rd.X, max) else null
            val avg: Any? = x["avg"] ?: A?.let { rnd(it.stats.hr) }
            if (L == null && avg == null) return null
            val why = ArrayList<String>(); val tot = L?.z?.sum() ?: 0.0
            var tone = "ok"; var head = "Session logged"
            if (tot > 60) {
                L!!; val easy = (L.z[0] + L.z[1]) / tot; val hard = (L.z[3] + L.z[4]) / tot; val mid = L.z[2] / tot
                head = if (hard >= 0.4) "A hard session" else if (easy >= 0.7) "An easy, aerobic session" else if (mid >= 0.4) "A steady, moderate session" else "A mixed session"
                why.add("${s(rnd(easy * 100))}% of the time was easy, ${s(rnd(mid * 100))}% moderate, ${s(rnd(hard * 100))}% hard.")
                // Load against the same person's own earlier cardio, the only fair comparison for TRIMP.
                val prev = recPeers(r, 20).mapNotNull { p -> recRead(p)?.X?.let { Analysis.hrLoad(it, max!!).trimp } }.filter { it.isFinite() }
                if (prev.size >= 3) {
                    val m = Stats.median(prev)!!; val f = L.trimp / m
                    why.add(if (f > 1.3) "Its load (TRIMP ${s(rnd(L.trimp))}) is well above $your usual session (${s(rnd(m))})." else if (f < 0.7) "Its load (TRIMP ${s(rnd(L.trimp))}) is lighter than $your usual session (${s(rnd(m))})." else "Its load (TRIMP ${s(rnd(L.trimp))}) is about $your usual (${s(rnd(m))}).")
                    if (f > 1.3 || hard >= 0.4) tone = "warn"
                }
                tone = if (tone == "warn") "warn" else "good"
            } else if (avg != null) why.add("Average ${s(avg)} bpm${if (truthy(x["max"])) ", highest ${s(x["max"])}" else ""}.${if (max != null && max != 0.0) "" else " Add a year of birth to see zones."}")
            if (truthy(x["vt1"])) why.add("α1 put $your aerobic threshold near ${s(x["vt1"])} bpm today: below it is truly easy, fat-burning work.")
            (x["hrr"] as? Double)?.let { h -> why.add(if (h < 12) "Heart rate fell only ${s(h)} bpm in the minute after stopping; under 12 is slower than it should be (Cole 1999). If it repeats, mention it to a doctor." else "Heart rate fell ${s(h)} bpm in the minute after stopping${if (h >= 20) ", a strong recovery" else ", a normal recovery"}.") }
            if (loose.isNotEmpty()) why.add(loose)
            val hardDay = head.contains("hard", ignoreCase = true) || tone == "warn"
            return out(tone, head, why, if (hardDay) "Keep the next day or two easy."
                else if (truthy(x["vt1"])) "Keep easy sessions under about ${s(x["vt1"])} bpm." else "Fine to train again tomorrow.")
        }

        if (kind == "ortho" && Rd?.X != null) {
            val st = (r["marks"] as List<List<Any?>>? ?: emptyList()).firstOrNull { (it[1] as String).contains("stand", ignoreCase = true) }?.get(0) as Double? ?: return null
            val X = Rd.X
            val (a0, a1) = Analysis.idxAt(X, max(0.0, st - 90), st - 5); val (c0, c1) = Analysis.idxAt(X, max(st + 30, X.dur - 60), X.dur)
            val Ly = Analysis.statsRuns(X.rr, Analysis.runsIn(X, a0, a1)); val Sd = Analysis.statsRuns(X.rr, Analysis.runsIn(X, c0, c1)); val R30 = Analysis.ratio3015(X, st)
            if (Ly == null || Sd == null) return null
            val rise = rnd(Sd.hr - Ly.hr); val big = rise >= 30; val ok = R30 != null && R30.r >= 1.04
            return out(if (big) "warn" else if (ok) "good" else "ok", if (big) "A big jump on standing" else if (ok) "A normal response to standing" else "A muted response to standing", listOf(
                "Heart rate went from ${s(rnd(Ly.hr))} lying to ${s(rnd(Sd.hr))} standing, a rise of ${s(rise)} bpm${if (R30 != null) ", and the 30:15 ratio was ${fixed(R30.r, 2)}" else ""}.",
                if (big) "A rise of 30 or more can come from dehydration, a hard day before, or illness; with dizziness on standing, over 10 minutes, it is something a doctor checks."
                else if (ok) "The nerves that steady heart rate when you stand reacted as expected." else "A smaller bounce than typical; it falls with age and after hard training, so compare with your own next tests.", loose),
                if (big) "Drink, take it easy today, and repeat the test tomorrow." else "Repeat it now and then, same time of day, to see your own pattern.")
        }

        if (kind == "rf" && truthy(x["best"])) return out("good", "${s(x["best"])} breaths a minute is $your rate", listOf(
            "At this pace heart rate swung most with each breath, which is where slow breathing calms the nervous system best (Lehrer & Gevirtz 2014).", loose),
            "Use ${s(x["best"])} a minute in Breathe, 10 minutes a day.")
        if (kind == "breathe" && x["rsa"] is Double) {
            val rsa = x["rsa"] as Double; val strong = rsa >= 10
            return out(if (strong) "good" else "ok", if (strong) "Heart and breath in sync" else "Some sync with the breath", listOf(
                "Heart rate rose and fell about ${s(r1(rsa))} bpm with each breath${(x["share"] as? Double)?.let { ", with ${s(rnd(it))}% of the rhythm at the breath" } ?: ""}. Bigger swings mean slow breathing is doing its job.", loose),
                if (strong) "Keep the habit; a few minutes before sleep helps most." else "Breathe a little slower and deeper, through the nose, with a longer out-breath.")
        }
        if (kind == "hrr" && x["hrr"] is Double) {
            val h = x["hrr"] as Double
            return out(if (h < 12) "warn" else "good", if (h < 12) "Slow to come down" else "Healthy recovery", listOf(
                "Heart rate fell ${s(h)} bpm in 60 seconds from ${x["hr0"]?.let(::s) ?: "—"} bpm. ${if (h < 12) "Under 12 is slower than expected after effort (Cole 1999); one reading can be off, so repeat it." else "Over 12 is normal; it rises as fitness improves."}"),
                if (h < 12) "Repeat it after your next session; if it stays under 12, mention it to a doctor." else "Compare it with sessions stopped at a similar heart rate.")
        }
        if (A != null && (kind == "live" || kind == "raw")) return out("none", "A free recording", listOf(
            "${clock(A.stats.dur)} at an average ${s(rnd(A.stats.hr))} bpm, HRV ${s(r1(A.stats.rmssd))} ms. Readings like this depend on what you were doing, so they are not set against your usual.", loose),
            if (((r["marks"] as List<*>?)?.size ?: 0) > 1) "Compare the stretches you marked below." else "Add marks next time to compare what you were doing.")
        return null
    }
    // Your morning check is one of the things the day's verdict reads, with resting heart rate and sleep. So what it tells
    // you to do is the verdict's own words, never a second call that could disagree with Today.
    private fun dayCall(t: Take, r: J): Take {
        val ref = r["ref"] as J?
        val k = if (r["who"] == "me" && ref?.get("s") == "hrv") ref["k"] as String else return t
        val Rd = M.readiness(k)
        if (Rd.level == "unknown") return t
        val act = "${R.verdictDo[Rd.level]!![0]}."
        if (act != t.act && Rd.why.isNotEmpty()) t.why.add("The day's verdict also reads resting heart rate and sleep: ${Rd.why[0].text.replaceFirstChar { it.lowercaseChar() }}.")
        t.act = act
        return t
    }

    // ---------- the newest resting reading (strap-trends.js latestData, latestCard's words) ----------
    data class Latest(
        val r: J?, val day: String?, val title: String, val whenMs: Double, val rmssd: Double, val ln: Double, val hr: Double,
        val ref: Analysis.Own, val hrRef: Analysis.Own, val prevRmssd: Double?, val prevHr: Double?, val n: Int,
    )
    fun latestData(who: String = "me"): Latest? {
        val r = recList(who).firstOrNull { (it["kind"] == "morning" || it["kind"] == "spot") && it["inc"] != true }
        val A = r?.let { recRead(it)?.A }
        // Your morning checks are also kept day by day: when the newest of those is newer than the newest recording, it is the latest reading.
        val hrv = sec("hrv"); val ks = if (who == "me") hrv.keys.sorted() else emptyList(); val k = ks.lastOrNull()
        val kt = if (k == null) 0.0 else ((hrv[k] as J).d("t")?.takeIf { it != 0.0 } ?: LocalDate.parse(k).atTime(7, 0).atZone(zone).toInstant().toEpochMilli().toDouble())
        if (k != null && (A == null || kt > r!!.d("t0")!! + 60000)) {
            val x = hrv[k] as J; val prev = ks.dropLast(1).takeLast(30).map { hrv[it] as J }
            val rm = x.d("rmssd")!!; val hr = x.d("hr")!!
            return Latest(null, k, "Morning check", kt, rm, ln(rm), hr, Analysis.ownRef(ln(rm), prev.map { ln(it.d("rmssd")!!) }), Analysis.ownRef(hr, prev.map { it.d("hr") }),
                prev.lastOrNull()?.d("rmssd"), prev.lastOrNull()?.d("hr"), prev.size)
        }
        if (A == null) return null
        val peers = recPeers(r!!, 30).mapNotNull { recRead(it)?.A }
        return Latest(r, null, recTitle(r), r.d("t0")!!, A.stats.rmssd, A.stats.ln, A.stats.hr, Analysis.ownRef(A.stats.ln, peers.map { it.stats.ln }),
            Analysis.ownRef(A.stats.hr, peers.map { it.stats.hr }), peers.firstOrNull()?.stats?.rmssd, peers.firstOrNull()?.stats?.hr, peers.size)
    }
    /** The newest reading in one word, its tone (good, warn, bad or none as ""), and what to do: latestCard's three. */
    data class Word(val head: String, val tone: String, val act: String)
    fun latestWord(L: Latest): Word {
        val ref = L.ref; val hrUp = L.hrRef.word == "above"
        var w = when (ref.word) {
            null -> Word("Learning your usual", "", "${L.n} earlier of this kind; a band appears from 7")
            "within" -> Word("In ${R.range}", "good", R.verdictDo["go"]!![0])
            "above" -> if (hrUp) Word("Higher than usual", "good", "Train as planned, and ease off if you feel flat") else Word("Recovered", "good", "A good day for a hard session if one is planned")
            else -> if (hrUp) Word("Under strain", "bad", "Keep today easy: rest, a walk or easy cardio") else Word("A little low", "warn", "Train as planned but add nothing extra; check again tomorrow")
        }
        // Your own morning check feeds the day's verdict, so what to do is the verdict's.
        if (L.day != null && ref.word != null) { val Rd = M.readiness(L.day); if (Rd.level != "unknown") w = w.copy(act = R.verdictDo[Rd.level]!![0]) }
        // A recording says it in the same words as its own page.
        if (L.r != null) takeaway(L.r)?.let { T -> w = Word(T.head, if (T.tone == "bad") "bad" else if (T.tone == "warn") "warn" else if (T.tone == "none") "" else "good", T.act.removeSuffix(".")) }
        return w
    }

    // ---------- trends (strap-trends.js stuTrends) ----------
    data class HrvTrend(
        val got: Int, val lo: Double? = null, val hi: Double? = null, val dots: Map<String, Double> = emptyMap(), val roll: Map<String, Double> = emptyMap(),
        val cvs: Map<String, Double> = emptyMap(), val last7: Int = 0, val wk: Double? = null, val cvNow: Double? = null, val cvUsual: Double? = null,
        val where: String? = null, val take: Take? = null,
    )
    /** Morning HRV over 60 days: the 7-day mean as ln RMSSD against your own normal (±½ SD), its day-to-day variation, and
     *  the week's verdict (null without 3 mornings this week). */
    fun hrvTrend(): HrvTrend {
        val now = today; val d60 = Days.range(60, now); val hrv = sec("hrv")
        val ln = HashMap<String, Double>(); for (k in Days.range(120, now)) { val v = (hrv[k] as J?)?.d("rmssd"); if (v != null && v != 0.0) ln[k] = ln(v) }
        val got = d60.filter { ln[it] != null }
        if (got.size < 7) return HrvTrend(got.size)
        val vals = got.map { ln[it]!! }; val m = Stats.mean(vals)!!; val sd = Stats.sd(vals) ?: 0.0; val lo = exp(m - 0.5 * sd); val hi = exp(m + 0.5 * sd)
        val roll = LinkedHashMap<String, Double>(); val cvs = LinkedHashMap<String, Double>()
        for (k in d60) {
            val w = Days.range(7, k).mapNotNull { ln[it] }
            if (w.size >= 3) roll[k] = exp(Stats.mean(w)!!)
            if (w.size >= 4) cvs[k] = Stats.sd(w)!! / Stats.mean(w)!! * 100
        }
        val dots = got.associateWith { exp(ln[it]!!) }
        val last7 = Days.range(7, now).filter { ln[it] != null }; val wk = if (last7.size >= 3) exp(Stats.mean(last7.map { ln[it]!! })!!) else null
        val cvNow = cvs[now] ?: cvs[Days.shift(now, -1)]; val cvUsual = Stats.median(cvs.values.toList())
        val where = if (wk == null) null else if (wk < lo) "below" else if (wk > hi) "above" else "inside"
        val RANGE = R.range; fun r(x: Double) = s(rnd(x))
        val take = if (wk == null) null
        else if (cvNow != null && cvUsual != null && cvNow > cvUsual * 1.5) Take("warn", "Unsettled", mutableListOf("Mornings swung more than usual (${s(r1(cvNow))}% against ${s(r1(cvUsual))}%), often a few days before HRV drops."), "Hold training steady and protect sleep.")
        else if (where == "inside") Take("good", "Steady", mutableListOf("${r(wk)} ms this week, inside $RANGE (${r(lo)}–${r(hi)})."), "Keep the plan.")
        else if (where == "above") Take("good", "Trending up", mutableListOf("${r(wk)} ms this week, above $RANGE (${r(lo)}–${r(hi)})."), "A good week to push, if you want to.")
        else Take("bad", "Trending down", mutableListOf("${r(wk)} ms this week, below $RANGE (${r(lo)}–${r(hi)})."), "Make the next few days easier and sleep more.")
        return HrvTrend(got.size, lo, hi, dots, roll, cvs, last7.size, wk, cvNow, cvUsual, where, take)
    }
    /** A direction once there are 5 points: Theil–Sen per month and its 95% interval; clear when the interval misses 0. */
    data class Dir(val n: Int, val m: Double? = null, val lo: Double? = null, val hi: Double? = null, val clear: Boolean? = null)
    fun dir(pts: List<Pair<String, Double>>): Dir {
        if (pts.size < 5) return Dir(pts.size)
        val T = Stats.theilSenCI(pts.map { (k, v) -> gap(pts[0].first, k) / 30.4 to v }) ?: return Dir(pts.size)
        return Dir(pts.size, T.m, T.lo, T.hi, T.lo > 0 || T.hi < 0)
    }
    data class CardioTrend(val vt: List<Pair<String, Double>>, val hrr: List<Pair<String, Double>>, val mid: Double?, val vtDir: Dir, val hrrDir: Dir, val since: String?)
    /** The aerobic threshold and heart-rate recovery over a year; recovery only from sessions stopped near your usual heart rate. */
    fun cardioTrend(): CardioTrend {
        val now = today; val cardio = sec("cardio"); val yr = ArrayList<Pair<String, J>>()
        for (k in cardio.keys.sorted()) for (c in cardio[k] as List<J>) if (!truthy(c["m"]) && gap(k, now) <= 365) yr.add(k to c)
        val vt = yr.filter { truthy(it.second["vt1"]) }.map { it.first to it.second.d("vt1")!! }
        val mid = Stats.median(yr.filter { it.second["hrr"] != null }.map { it.second.d("hr0")!! })
        val hrr = yr.filter { it.second["hrr"] != null && abs(it.second.d("hr0")!! - mid!!) <= 10 }.map { it.first to it.second.d("hrr")!! }
        return CardioTrend(vt, hrr, mid, dir(vt), dir(hrr), yr.firstOrNull()?.first)
    }

    // ---------- calibration (strap-trends.js calPairs, calState, calBands, calNudge) ----------
    data class CalPair(val k: String, val w: Double, val s: Double, val t: String? = null, val src: String? = null, val n: Double? = null)
    data class Pairs(val rest: List<CalPair>, val ex: List<CalPair>, val same: List<CalPair>)
    /** Every pair of a strap reading and the watch's for the same thing, with its date. */
    val calPairs: Pairs by lazy {
        val now = today; val hrv = sec("hrv"); val rhr = sec("rhr")
        val rest = hrv.keys.filter { M.rhrBase(it) != null && gap(it, now) <= 180 }.sorted().map { CalPair(it, rhr.d(it)!!, (hrv[it] as J).d("hr")!!) }
        val ex = ArrayList<CalPair>(); val pairs = sec("pairs"); val cardio = sec("cardio")
        for (k in cardio.keys.sorted()) for (c in cardio[k] as List<J>) {
            val t = c.d("t") ?: continue; val p = pairs[s(t)] as J? ?: continue
            if ((p.d("n") ?: 0.0) >= 20) ex.add(CalPair(k, p.d("a")!!, c.d("avg") ?: continue))
        }
        // Resting pairs taken on purpose: the watch's own minutes from Health Connect win over a number typed from the watch face.
        val calr = sec("calr")
        val same = calr.keys.sorted().mapNotNull { t ->
            val x = calr[t] as J; val h = x["h"] as J?; val w = h?.d("a") ?: x.d("w") ?: return@mapNotNull null
            CalPair(dayOf(t.toDouble()), w, x.d("s")!!, t, if (h != null) "hc" else "typed", h?.d("n"))
        }.filter { gap(it.k, now) <= 365 }
        Pairs(rest, ex, same)
    }
    data class Drift(val off: Double, val lim: Double, val meanLim: Double, val beyond: Int, val out: Boolean)
    data class CalState(val P: Pairs, val lastEx: String?, val lastRest: String?, val age: Long?, val drift: Drift?, val due: String)
    /** When to check the watch again, and whether the latest three shared workouts have moved away from the correction in use. */
    val calState: CalState by lazy {
        val P = calPairs; val now = today
        val lastEx = P.ex.lastOrNull()?.k; val lastRest = P.rest.lastOrNull()?.k
        val age = lastEx?.let { gap(it, now) }
        var drift: Drift? = null
        if (P.ex.size >= Model.LINE_N + 3) {
            val old = P.ex.dropLast(3).map { it.w to it.s }; val L = M.exLine(old); val E = M.agreement(old)
            val fix = { w: Double -> if (L.on == true) L.m!! * w + L.b!! else w - E.bias!! }
            val res = P.ex.takeLast(3).map { it.s - fix(it.w) }; val off = Stats.mean(res)!!
            // Drift needs both: the three together outside what chance allows for a mean of three, and two of them each
            // outside the 95% limits on the same side, so one odd session never flags it.
            val sd = if (L.on == true) L.se!! else (E.sd ?: 0.0); val lim = 1.96 * sd
            if (sd > 0) {
                val side = sign(off); val beyond = res.count { abs(it) > lim && sign(it) == side }
                drift = Drift(off, lim, 1.96 * sd / sqrt(3.0), beyond, abs(off) > 1.96 * sd / sqrt(3.0) && beyond >= 2)
            }
        }
        val due = if (P.ex.isEmpty()) "never" else if (drift?.out == true) "drift" else if (age!! > CAL_DUE) "due" else "ok"
        CalState(P, lastEx, lastRest, age, drift, due)
    }
    data class Band(val id: String, val label: String, val pct: String?, val range: String, val n: Int, val sessions: Int, val A: Model.Agree,
                    val enough: Boolean, val verdict: String, val blo: Double?, val bhi: Double?)
    private val BAND_DEF = listOf(Triple("rest", "Rest", null), Triple("easy", "Easy", "< 60%"), Triple("mod", "Moderate", "60–80%"), Triple("hard", "Hard", "> 80%"))
    /** How far the watch agrees with the strap at rest and at each effort (heart-rate reserve under 60%, 60–80%, over 80%). */
    val calBands: List<Band> by lazy {
        val H = M.hrProfile(); val Rr = max(20.0, H.max - H.rest)
        data class Pt(val w: Double, val s: Double, val g: String)
        val by = linkedMapOf("rest" to ArrayList<Pt>(), "easy" to ArrayList(), "mod" to ArrayList(), "hard" to ArrayList())
        for (x in calPairs.same) by["rest"]!!.add(Pt(x.w, x.s, x.t!!))
        val wmin = sec("wmin"); val cardio = sec("cardio")
        for (k in cardio.keys) for (c in cardio[k] as List<J>) {
            val t = c.d("t") ?: continue; val W = wmin[s(t)] as List<Double?>? ?: continue; val tr = c["tr"] as List<Double>? ?: continue
            val Mn = strapMinutes(tr)
            for (i in 0 until minOf(Mn.size, W.size)) {
                val m = Mn[i]; val w = W[i]
                if (m == null || w == null || i == 0 || Mn[i - 1] == null || abs(m - Mn[i - 1]!!) > 10) continue
                val f = (m - H.rest) / Rr
                by[if (f < 0.6) "easy" else if (f <= 0.8) "mod" else "hard"]!!.add(Pt(w, m, s(t)))
            }
        }
        fun bpm(f: Double) = s(rnd(H.rest + f * Rr))
        BAND_DEF.map { (id, label, pct) ->
            val pts = by[id]!!; val A = M.agreement(pts.map { it.w to it.s })
            val groups = LinkedHashMap<String, ArrayList<Double>>(); for (p in pts) groups.getOrPut(p.g) { ArrayList() }.add(p.w - p.s)
            val gm = groups.values.map { Stats.mean(it)!! }; val ng = gm.size
            val enough = if (id == "rest") pts.size >= 5 else pts.size >= 20 && ng >= 3
            val bse = if (ng >= 2) Stats.sd(gm)!! / sqrt(ng.toDouble()) else null; val tc = if (ng >= 2) Insights.t975(ng - 1.0) else null
            val range = when (id) { "rest" -> ""; "easy" -> "under ${bpm(0.6)}"; "mod" -> "${bpm(0.6)}–${bpm(0.8)}"; else -> "over ${bpm(0.8)}" }
            val worst = if (A.lo == null) null else max(abs(A.lo), abs(A.hi!!))
            val verdict = if (!enough) "need" else if (worst!! <= 10 && abs(A.bias!!) <= 3) "trust" else if (worst <= 15) "rough" else "off"
            Band(id, label, pct, range, pts.size, if (id == "rest") pts.size else ng, A, enough, verdict,
                if (bse != null && id != "rest") A.bias!! - tc!! * bse else null, if (bse != null && id != "rest") A.bias!! + tc!! * bse else null)
        }
    }
    /** The one line on the strap's Live part when a check is due (the screen leaves it out while a session runs), or null. */
    fun calNudge(): String? {
        val K = calState
        if (K.due == "ok" || (K.due == "never" && sec("rhr").isEmpty())) return null
        return if (K.due == "drift") "The watch has drifted from the strap." else if (K.due == "never") "Calibrate the watch to the strap." else "Time to check the watch against the strap."
    }
}
