package app.health.core

import app.health.engine.*
import app.health.engine.Lifts.Companion.kg
import app.health.engine.Model.Companion.fmt
import app.health.engine.Model.Companion.jsStr
import app.health.engine.Model.Companion.plural
import app.health.engine.Model.Companion.r1
import app.health.engine.Model.Companion.signed
import kotlin.math.max

/**
 * Lifting and cardio (view-training.js): the next session, what you lifted, one session, cardio typed by hand, and Heart's
 * Cardio part. A session running with the strap is still the page's, so while one runs or has just ended the page draws it.
 */
@Suppress("UNCHECKED_CAST")
class TrainSheets(private val c: Core) {
    private val M get() = c.M
    private var liftsOf: Pair<Model, Lifts>? = null
    private val L: Lifts get() { val m = M; return liftsOf?.takeIf { it.first === m }?.second ?: Lifts(m).also { liftsOf = m to it } }
    private val open = HashSet<String>()
    private fun Blocks.more(k: String, l: String, f: Blocks.() -> Unit) { val on = k in open; fold(l, on) { if (!open.add(k)) open.remove(k); c.buzz("tick") }; if (on) f() }
    private fun rnd(x: Double) = Math.round(x).toString()
    private fun sheet(key: String, title: String, eyebrow: String, body: Blocks.() -> Unit) = c.drawn(key, title, eyebrow, true, body)

    // ---------- next in openGym ----------
    private val ease = mapOf("go" to "Recovery is normal. openGym’s loads are Health’s progression; go by them.", "care" to "Not every recovery signal is at your usual. Do the session as written and skip added sets.",
        "easy" to "In openGym: leave out the last set of each exercise and keep last time’s weights, or walk instead. In the HRV-guided trials, easy days on a low week were what made the difference.",
        "unknown" to "Do the session as written; recovery adjusts it once it has data.")
    private fun next(): Map<String, Any?> {
        val k = c.today; val T = Train(M); val tm = Days.shift(k, 1); val plan = T.sessionPlan(tm, T.nextDay(tm)); val R = M.readiness()
        val done = (c.sec("lifts")[k] as? J)?.takeIf { it["prog"] == c.str("prog") }?.let { T.prog()[it["day"]] }
        return sheet("next", "${plan.name} ${plan.focus}", "${if (done != null) "Today: ${done.n} done · next" else "Next session"} in openGym") {
            small(Ref.get.verdictDo[R.level]!![0])
            p(ease[R.level]!! + (R.why.firstOrNull()?.let { " <a href=\"#recovery-rec\">${Front.plainText(it.text)}</a>." } ?: ""))
            table(*plan.lifts.map { x -> val G = L.progression(x, tm)
                listOf(L.name(x.id), if (L.hold(x.id)) "${jsStr(x.sets)} × ${jsStr(G.reps[0].takeIf { it != 0.0 } ?: x.lo)} s" else "${jsStr(x.sets)} × ${jsStr(x.lo)}–${jsStr(x.hi)}${G.kg?.takeIf { it != 0.0 }?.let { " · ${kg(it)} kg" } ?: ""}", "",
                    if (G.kind == "raise") "load up" else if (G.kind == "deload") "step back" else "") }.toTypedArray())
            if (c.sec("profile")["shoulder"] == true) {
                val did = c.sec("prehab")[k] == true
                more("prehab", "Shoulder routine · 5 min${if (did) " · done today" else ""}") { Text.prehab.forEach { (n, dose, w) -> p("<b>$n</b>, $dose"); text(w, "small") } }
                toggle("Shoulder routine done today", "", did) { if (did) c.sec("prehab").remove(k) else c.sec("prehab")[k] = true; c.save(); c.buzz(if (did) "tick" else "ok") }
            }
            if (plan.retired.isNotEmpty()) { text("Out of the plan after pain twice: ${plan.retired.joinToString(", ") { L.name(it) }}", "flag")
                buttons(*plan.retired.map { id -> Blocks.Btn("Bring back") { bringBack(id) } }.toTypedArray()) }
            buttons(if (c.ph.call("ogApp") == true) Blocks.Btn("Open openGym", "solid") { c.ph.call("ogOpen") } else null, Blocks.Btn("The plan") { c.nav("set-train") })
        }
    }
    private fun bringBack(id: String) { c.sec("cleared")[id] = c.today; c.save(); c.buzz("ok"); c.toast("${L.name(id)} is back in the plan") }

    // ---------- what you lifted ----------
    private fun train(): Map<String, Any?> {
        val A = M.activityWeek(); val per = Ref.get.programPer[c.str("prog")]!!
        return sheet("train", "Training", "What you lifted") {
            meters("Active minutes", listOf(rnd(A.who), "/ 150"), A.who / 150, if (A.who >= 150) "good" else "", "Strength days", listOf("${A.strengthDays}", "/ ${jsStr(per)}"), A.strengthDays / per, if (A.strengthDays >= per) "good" else "")
            week(Days.range(7, c.today).map { k -> val x = c.sec("lifts")[k] as? J; val mark = x?.get("day") as? String ?: if (M.sessions(k).any { it.strength != true }) "♥" else ""
                Triple(Text.weekday(k).take(1), mark, k == c.today) to if (x != null) ({ session(k) }) else null })
            load(); head("Sessions"); sessions()
            head("Strength, 12 weeks", "e1rm", "Best estimates"); strength()
            more("muscles", "Muscles, last 7 days") { muscles() }
            buttons(Blocks.Btn("The plan") { c.nav("set-train") })
        }
    }
    /** This week's zone load against the usual week, and what was left out and why. */
    private fun Blocks.load() {
        val T = M.trainingLoad(); if (T.n7 == 0 && T.out.isEmpty() && T.usual == null) return
        head("Training load", "trimp", "How it is counted")
        stats(listOf(fmt(T.week) to "last 7 days", (T.usual?.let { fmt(it) } ?: Facts.DASH) to if (T.usual != null) "usual week" else "usual after 4 weeks", (T.mono?.let { jsStr(r1(it)) } ?: Facts.DASH) to "monotony"))
        if (T.out.isNotEmpty()) text("${plural(T.out.size, "session")} left out: ${T.out.map { it.why }.distinct().joinToString("; ")}.", "small")
    }
    private fun Blocks.sessions() {
        val now = c.today; val ks = c.sec("lifts").keys.filter { Days.gap(it, now) < 21 }.sorted().reversed()
        // openGym sessions Health Connect already has, whose sets have not arrived yet (openGym's backup comes later).
        val pending = Days.range(7, now).filter { c.sec("lifts")[it] == null }.flatMap { k -> M.sessions(k).filter { it.og == true }.map { k to it } }
        if (ks.isEmpty() && pending.isEmpty()) { text(if (c.meta["og"] != null || c.ph.call("ogFolder") != null) "No lifting in the last three weeks." else "Sessions you log in openGym appear here with every set. Link openGym in You › Data sources."); return }
        for ((k, s) in pending) table(listOf(s.kind, "watch", "muted", "${Text.wdShort(k)} · ${dur(s.dur / 60)}${s.avg?.takeIf { it != 0.0 }?.let { " · avg ${rnd(it)} bpm" } ?: ""} · sets arrive with openGym’s next backup"))
        fun row(b: Blocks, k: String) { val x = L.sum(k); val og = (c.sec("lifts")[k] as J)["src"] == "og"
            b.link("", L.dayName(k), "${if (og) "openGym · " else ""}${Text.wdShort(k)} · ${plural(x.sets, "set")} · ${fmt(x.load)} kg${x.mins?.takeIf { it != 0.0 }?.let { " · ${dur(it)}" } ?: ""}${x.h?.avg?.takeIf { it != 0.0 }?.let { " · ${rnd(it)} bpm avg" } ?: ""}${if (x.prs > 0) " · ${plural(x.prs, "best")}" else ""}", gone = { dropSession(k) }) { session(k) } }
        ks.take(4).forEach { row(this, it) }
        if (ks.size > 4) more("earlier", "Earlier · ${ks.size - 4}") { ks.drop(4).forEach { row(this, it) } }
    }
    private fun Blocks.strength() {
        val T = L.trends(); if (T.isEmpty()) { text("Each lift needs three sessions in the last 12 weeks before its trend shows."); return }
        L.strength()?.let { (pct, n) -> p("Across ${plural(n, "lift")}, the best estimates of the last two sessions are <b>${signed(pct, 0)}%</b> against the first two in 12 weeks.${if (c.str("pace") != "maintain") " Holding strength while the weight falls is the sign the loss is fat." else ""}") }
        for (x in T) spark(L.name(x.id), "${plural(x.pts.size, "session")} · now ${rnd(x.pts.last().v)} kg est. 1RM", "${signed(x.ch, 0)}%", if (x.ch >= 0) "good" else "bad", x.pts.map { it.v })
    }
    private var sel: String? = null
    private fun Blocks.muscles() {
        val v = L.volume; val m = sel
        fun lv(x: Double) = if (x <= 0) 0 else if (x < 2) 1 else if (x < 4) 2 else if (x < 10) 3 else 4
        body(listOf("anterior" to "Front", "posterior" to "Back").map { (s, l) -> l to Text.body[s]!!.map { (id, p) -> Blocks.Muscle(p, if (id.isEmpty()) -1 else lv(v[id] ?: 0.0), id.isNotEmpty() && id == m, m != null && id != m, if (id.isEmpty()) null else ({ sel = if (sel == id) null else id; c.buzz("tick") })) } })
        marks("move:25" to "under 4", "move:80" to "4–10", "good" to "10+")
        if (m == null) text("Tap a muscle for its sets. 4 a week keeps muscle in a deficit; about 10 builds it.") else { val x = v[m]!!; val T = Text.muscles[m]!!; val tm = Days.shift(c.today, 1)
            p("<b>${T[0]}</b> ${jsStr(r1(x))} sets · ${if (x >= 10) "enough to build" else if (x >= 4) "enough to keep" else if (x > 0) "below the 4 that keep muscle in a deficit" else "not trained this week"}")
            val ids = Train(M).let { it.sessionPlan(tm, it.nextDay(tm)) }.lifts.map { it.id }.filter { (L.hits(it)[m] ?: 0.0) > 0 }
            text("${T[1]}. ${if (ids.isNotEmpty()) "In the next session: ${ids.joinToString(", ") { L.name(it) }}." else "Not in the next session."}", "small") }
        for ((g, x) in L.groups) meter(g, jsStr(r1(x)), x / 10, if (x >= 10) "good" else if (x >= 4) "move" else "mid")
    }

    // ---------- one session ----------
    private fun session(k: String) = c.open("sess") {
        val x = c.sec("lifts")[k] as? J; if (x == null) null else { val og = x["src"] == "og"; val s = L.sum(k); val h = s.h
            sheet("sess-$k", L.dayName(k), "${Text.wdFull(k)}${if (og) " · logged in openGym" else ""}") {
                stats(listOf("${s.sets}" to "sets", fmt(s.load) to "kg lifted", (s.mins?.takeIf { it != 0.0 }?.let { dur(it) } ?: Facts.DASH) to "duration"))
                if ((h?.avg ?: 0.0) != 0.0) p("Heart rate from ${h!!.app ?: "the watch"}: average ${rnd(h.avg!!)}, max ${rnd(h.max!!)} bpm${if (h.corrected == true) ", corrected to the strap" else ""}. Wrist readings drift during lifting, so this is a rough guide. <a href=\"#why-devices\">Why</a>")
                table(*L.sets(k).map { (id, ss) -> val b = L.bestBefore(id, k); val e = Lifts.e1rm(ss); val sx = (x["sx"] as? J)?.get(id) as? String
                    listOf(L.name(id), listOfNotNull(if (b > 0 && e > b * 1.001) "★ best" else null, sx?.let { Text.shoulder[it] }).joinToString(" · "), if (sx == null || sx == "ok") "good" else "note",
                        ss.filter { it.reps > 0 }.joinToString("  ") { "${if (it.kg != 0.0) "${kg(it.kg)}×" else ""}${jsStr(it.reps)}${if (L.hold(id)) "s" else ""}" } + if (e > 0) " · est. 1RM ${rnd(e)} kg" else "") }.toTypedArray())
                if (og) text("Edits made in openGym come through on the next read; change it there.")
                else buttons(Blocks.Btn("Hold to delete", "hold") { c.close(); dropSession(k) })
            } }
    }

    // ---------- cardio ----------
    private class Add(var kind: String, var min: Int, var eff: String)
    private var add = Add("walk", 30, "mod")
    /** The last one you typed in: the same kind, length and effort, so the usual one is a single Save. */
    private fun last(): Add {
        val x = c.sec("cardio").let { m -> m.keys.sorted().reversed().firstNotNullOfOrNull { k -> (m[k] as List<J>).lastOrNull { it["m"] != null } } } ?: return Add("walk", 30, "mod")
        return Add((x["kind"] as? String)?.takeIf { it in Ref.get.kinds } ?: "walk", (Math.round((x["dur"] as Double) / 300) * 5).toInt().coerceIn(5, 300), if (x["eff"] == "vig") "vig" else "mod")
    }
    private fun cardioAdd() = sheet("cardioadd", "Log cardio", Text.wdLong(c.day)) {
        seg(Ref.get.kinds.zip(Ref.get.kindNames), add.kind) { add.kind = it; c.buzz("tick") }
        fun by(n: Int) { val was = add.min; add.min = (was + n).coerceIn(5, 300); if (add.min != was) c.buzz("tick") }
        amount("${add.min} min", { by(-5) }, { by(5) })
        seg(listOf("mod" to "Moderate · can talk", "vig" to "Vigorous · few words"), add.eff) { add.eff = it; c.buzz("tick") }
        text("Without a strap or watch the app cannot see your heart rate, so effort decides how it counts: vigorous minutes count double toward the WHO 150.")
        buttons(Blocks.Btn("Save", "solid", wide = true) { save() })
    }
    private fun save() {
        val k = c.day; val a = add; val end = if (k == c.today) c.nowMs else java.time.LocalDate.parse(k).atTime(18, 0).atZone(c.zone).toInstant().toEpochMilli().toDouble()
        val x = Store.cleanCardio(linkedMapOf("t" to end - a.min * 6e4, "kind" to a.kind, "dur" to a.min * 60.0, "m" to 1.0, "eff" to a.eff)) ?: return
        c.sec("cardio")[k] = ((c.sec("cardio")[k] as? List<J>).orEmpty() + x).takeLast(10); c.save(); c.close()
        c.done("${a.min} min ${Ref.get.kindNames[Ref.get.kinds.indexOf(a.kind)].lowercase()} logged") { put(k, (c.sec("cardio")[k] as? List<J>).orEmpty() - x) }
    }
    private fun put(k: String, l: List<J>) { if (l.isEmpty()) c.sec("cardio").remove(k) else c.sec("cardio")[k] = l }
    private fun who(s: Model.Session) = rnd((s.z[1] + 2 * (s.z[2] + s.z[3])) / 60)
    private var pick: String? = null
    /** What a strap session starts as: the kind picked here, else your last one's (h9.js strapKind). */
    private fun strapKind() = pick ?: c.sec("cardio").let { m -> m.keys.sorted().reversed().firstNotNullOfOrNull { k -> (m[k] as List<J>).lastOrNull { it["m"] == null }?.get("kind") as? String } }?.takeIf { it in Ref.get.kinds } ?: "walk"
    /** Heart's Cardio part: the week against the WHO aim, every session of two weeks, and the aerobic threshold. */
    internal fun cardio(): Map<String, Any?> = c.drawn("p-recovery", "", "") {
        val A = M.activityWeek(); val H = M.hrProfile(); val met = A.who >= 150
        val kinds = Ref.get.kinds.zip(Ref.get.kindNames); val kind = strapKind()
        val G = c.F.I.trainToday(); head(G.t, "guided", "Why"); text(G.s)
        head("Record with the H9")
        seg(kinds, kind) { pick = it; c.buzz("tick") }
        buttons(Blocks.Btn("Start ${kinds.first { it.first == kind }.second.lowercase()}", "solid", wide = true) { c.toWeb(); c.ask("hrworkout", "k" to kind) })
        text("Wet the strap and put it on. Recording starts with the first heartbeat. Close Polar Beat and Zepp first.", "small")
        c.dev.heart.said.let { if (it.isNotBlank()) text(it, if (it.startsWith("Saved")) "" else "flag") }
        buttons(Blocks.Btn("Log cardio by hand") { act("cardioadd", emptyMap()) })
        head("Cardio, 14 days", "zones", "Zones")
        kpi(rnd(A.who), "of 150 active min this week"); text("${rnd(A.mod)} moderate + ${rnd(A.vig)} vigorous ×2", "small"); bar(A.who / 150, if (met) "good" else "move")
        p(if (met) "<b>The WHO aim is met</b> for this week. More still helps, up to about 300." else "<b>${rnd(150 - A.who)} min to go:</b> ${if (150 - A.who <= 30) "one brisk ${Math.ceil((150 - A.who) / 5).toInt() * 5}-minute walk" else "about ${Math.ceil((150 - A.who) / 30).toInt()} brisk 30-minute walks"} above ${jsStr(H.zones[0])} bpm.")
        val list = Days.range(14, c.today).flatMap { k -> M.sessions(k).filter { it.strength != true }.map { k to it } }.reversed()
        if (list.isEmpty()) text("No cardio in the last 14 days. Workouts the watch records arrive here by themselves.")
        fun rows(l: List<Pair<String, Model.Session>>) { for ((k, s) in l) link("", s.kind, "${if (s.src == "strap") "H9" else if (s.src == "manual") "typed" else if (s.corrected == true) "watch, corrected" else "watch"} · ${Text.wdShort(k)}${s.t?.takeIf { it != 0.0 }?.let { " · ${c.clock(it)}" } ?: ""} · ${dur(s.dur / 60)}${
            s.avg?.takeIf { it != 0.0 }?.let { " · avg ${rnd(it)}, max ${rnd(s.max!!)} bpm" } ?: ""}${if (s.noHr == true) " · no heart rate, counted as moderate" else ""}", who(s), "min", z = if (s.noHr != true && s.z.any { it != 0.0 }) s.z else null, gone = if (s.src == "watch") null else ({ dropCardio(k, s.i ?: 0) })) { info(k, s.t, s.src) } }
        rows(list.take(4)); if (list.size > 4) more("cardio", "Earlier · ${list.size - 4}") { rows(list.drop(4)) }
        head("Aerobic threshold", "dfa", "From your beats"); threshold(H)
        head("Heart-rate drift", "drift", "What it says"); val D = M.drifts().firstOrNull()?.let { M.driftRead(it.t) }
        if (D == null) text("Not read yet. Keep one pace with the strap on for 20 minutes or more.") else {
            stats(listOf("${signed(D.x.d, 1)}%" to "drift, minutes 5 to 20", rnd(D.x.hr) to "bpm meanwhile", (D.was?.let { "${signed(it, 1)}%" } ?: Facts.DASH) to "your usual")); text(M.driftWords(D)) }
        val K = Strap(M, emptyList(), c.zone).calState; val C = M.calibration(); fun pairs(n: Int, one: String) = "$n $one${if (n == 1) "" else "s"}"
        head("Watch against strap"); link("#strap-cal", when (K.due) { "never" -> "Not calibrated"; "due" -> "Check overdue"; "drift" -> "Drifted: recalibrate"; else -> "Calibrated" },
            "${pairs(C.rest.n, "morning pair")}${C.rest.bias?.let { " (watch ${signed(it, 1)} bpm)" } ?: ""} · ${pairs(C.ex.n, "shared workout")}${C.ex.bias?.let { " (${signed(it, 1)} bpm)" } ?: ""}", tone = when (K.due) { "ok" -> "good"; "never" -> "soft"; else -> "bad" })
    }
    private fun Blocks.threshold(H: Model.HrProfile) {
        val T = c.sec("cardio").let { m -> m.keys.sorted().reversed().flatMap { k -> (m[k] as List<J>).mapNotNull { x -> (x["vt1"] as? Double)?.takeIf { it != 0.0 }?.let { k to it } } } }.take(12)
        if (T.isEmpty()) { p("Not found yet. Wear the H9 for 15–20 minutes of cardio that starts easy and builds. <a href=\"#why-dfa\">How it works</a>"); return }
        val m = Math.round(Stats.median(T.take(3).map { it.second })!!)
        stats(listOf("$m" to "bpm, aerobic threshold", "${Math.round((m - H.rest) / (H.max - H.rest) * 100)}%" to "of heart-rate reserve", "${T.size}" to if (T.size == 1) "session" else "sessions"))
        p("Below about $m bpm is easy aerobic work you can do a lot of; above it, effort and fatigue climb faster. The WHO zones still count your minutes (moderate from ${jsStr(H.zones[0])}, vigorous from ${jsStr(H.zones[1])}).${if (T.size < 3) " One estimate can be off by several beats; three that agree are worth trusting." else ""} <a href=\"#why-dfa\">How it works</a>")
        if (T.size > 1) more("vt", "Every estimate · ${T.size}") { table(*T.map { (k, v) -> listOf(Text.wdShort(k), "${jsStr(v)} bpm", "", "") }.toTypedArray()) }
    }
    private fun info(k: String, t: Double?, src: String) = c.open("cardioinfo") {
        val s = M.sessions(k).firstOrNull { it.t == t && it.src == src }; if (s == null) null else { val x = if (src == "strap") (c.sec("cardio")[k] as? List<J>)?.getOrNull(s.i ?: -1) else null
            sheet("cardio-$k-${t ?: ""}", s.kind, "${Text.wdFull(k)}${s.t?.takeIf { it != 0.0 }?.let { " · ${c.clock(it)}" } ?: ""}") {
                stats(listOf(dur(s.dur / 60) to "duration", (s.avg?.takeIf { it != 0.0 }?.let { "${rnd(it)} / ${rnd(s.max!!)}" } ?: Facts.DASH) to "avg / max bpm", who(s) to "WHO minutes"))
                if (x != null) trace(x)
                if (s.src != "manual" && s.z.sum() > 0) { share(s.z.zip(ZC)); marks(*s.z.indices.filter { s.z[it] != 0.0 }.map { ZC[it] to "${ZONES[it]} ${mmss(s.z[it])}" }.toTypedArray()) }
                (x?.get("hrr") as? Double)?.let { p("Heart-rate recovery: <b>${jsStr(it)} bpm</b> in the first minute, from ${jsStr(x["hr0"])}. <a href=\"#why-hrr\">Why</a>") }
                (if (x != null) M.driftRead(x["t"] as? Double) else null)?.let { p("Drift from minute 5 to 20: <b>${signed(it.x.d, 1)}%</b>. ${M.driftWords(it)} <a href=\"#why-drift\">What it says</a>") }
                val vt = (x?.get("vt1") as? Double)?.takeIf { it != 0.0 }; val a1 = (x?.get("a1") as? List<List<Double>>).orEmpty().map { it[1] }
                if (vt != null) p("Aerobic threshold estimate from this session: <b>${jsStr(vt)} bpm</b>. <a href=\"#why-dfa\">How</a>")
                else if (a1.isNotEmpty()) text("α1 in ${a1.size} windows, from ${Experiments.fixed(a1.min(), 2)} to ${Experiments.fixed(a1.max(), 2)}: it did not cross 0.75 cleanly, so no threshold from this one.")
                if (src == "watch") text("Recorded by ${s.app ?: "the watch"}. Delete it there; the next sync removes it here too.") else if (src == "manual") text("Typed in, ${if (s.eff == "vig") "vigorous" else "moderate"}.")
                if (src != "watch") buttons(Blocks.Btn("Hold to delete", "hold") { c.close(); dropCardio(k, s.i ?: 0) })
            } }
    }
    private fun dropCardio(k: String, i: Int) { val l = (c.sec("cardio")[k] as? List<J>).orEmpty(); val was = l.getOrNull(i) ?: return
        put(k, l.filterIndexed { j, _ -> j != i }); c.save(); c.undoable("Cardio session deleted") { put(k, (c.sec("cardio")[k] as? List<J>).orEmpty().toMutableList().apply { add(minOf(i, size), was) }) } }
    private fun dropSession(k: String) { val was = c.sec("lifts").remove(k) ?: return; c.save(); c.undoable("Lifting session deleted") { c.sec("lifts")[k] = was } }
    /** A saved session's heart rate over time, with the zone edges and its α1 windows marked where they fell. */
    private fun Blocks.trace(x: J) {
        val tr = (x["tr"] as? List<Double>).orEmpty(); val ok = tr.filter { it != 0.0 }; if (ok.size < 4) return
        val W = 300.0; val H = 90.0; val lo = ok.min() - 5; val hi = ok.max() + 5; val n = max(1, tr.size - 1)
        fun Y(v: Double) = H - 4 - (v - lo) / (hi - lo) * (H - 8)
        val P = Pic(W, H, "Heart rate through the session"); for (z in M.hrProfile().zones) if (z > lo && z < hi) P.line(0.0, Y(z), W, Y(z), "line", 1.0, dash = true)
        val vt = (x["vt1"] as? Double)?.takeIf { it > lo && it < hi }; if (vt != null) P.line(0.0, Y(vt), W, Y(vt), "good", 1.6)
        P.path(tr.mapIndexed { i, v -> if (v == 0.0) null else i.toDouble() / n * W to Y(v) }, "heart", 2.0)
        val a1 = (x["a1"] as? List<List<Double>>).orEmpty(); for ((t, a) in a1) P.dot(t / 5 / n * W, H - 2, 2.2, if (a < 0.75) "accent" else "good")
        pics(P)
        marks(*listOfNotNull("heart" to "heart rate", "soft" to "zone edges", if (vt != null) "good" to "aerobic threshold" else null, if (a1.isNotEmpty()) "good" to "α1 above 0.75" else null, if (a1.isNotEmpty()) "accent" to "below" else null).toTypedArray())
    }

    // ---------- taps ----------
    /** Does what a tap that opens one of these, or answers the shoulder check, asks; false when it is not one of these. */
    internal fun act(a: String, d: Map<String, String>): Boolean {
        when (a) {
            "nextgo" -> c.open("next") { next() }
            "trainlog" -> c.open("train") { train() }
            "sessinfo" -> session(d["k"] ?: return true)
            "cardioadd" -> { add = last(); c.open("cardioadd") { cardioAdd() } }
            "cardioinfo" -> info(d["k"] ?: return true, d["t"]?.toDoubleOrNull(), d["src"] ?: "")
            "clear" -> bringBack(d["id"] ?: return true)
            // A niggle holds the load next time, pain swaps the exercise, pain twice takes it out of the plan.
            "sxk" -> { val k = d["k"] ?: return true; val id = d["id"] ?: return true; val v = d["v"] ?: return true; if (c.sec("lifts")[k] !is Map<*, *>) return true
                val x = c.sub("lifts", k); val was = x["sx"] as? J ?: emptyMap(); val sx = if (was[id] == v) was - id else was + (id to v)
                if (sx.isEmpty()) x.remove("sx") else x["sx"] = sx
                c.save(); c.buzz(if (v == "pain") "warn" else "ok")
                if (v == "pain" || v == "niggle") c.toast("${L.name(id)}: ${if (v == "pain") "swapped for a gentler one next time" else "same load next time"}", 3500) }
            else -> return false
        }
        return true
    }
    companion object {
        internal val ZONES = listOf("Light", "Moderate", "Vigorous", "Near max")
        internal val ZC = listOf("track", "good", "accent", "bad")
        internal fun dur(m0: Double): String { val m = Math.round(m0); return if (m < 60) "$m min" else "${m / 60} h ${(m % 60).toString().padStart(2, '0')}" }
        internal fun mmss(s0: Double): String { val s = max(0L, Math.round(s0)); return "${s / 60}:${(s % 60).toString().padStart(2, '0')}" }
    }
}
