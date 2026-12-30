package app.health.engine

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.fail
import org.junit.Test
import java.io.File

// The Kotlin engine against the web engine: every fixture in src/test/resources/parity was written by test/parity.js
// from what the web engine works out on that state, and each figure here must match it.
@Suppress("UNCHECKED_CAST")
class ParityTest {
    private fun fixtures(prefix: String): List<Pair<String, Map<String, Any?>>> {
        val dir = listOf("src/test/resources/parity", "app/src/test/resources/parity", "android/app/src/test/resources/parity")
            .map(::File).firstOrNull { it.isDirectory } ?: error("no parity fixtures found")
        val files = dir.listFiles { f -> f.name.startsWith(prefix) && f.name.endsWith(".json") }!!.sortedBy { it.name }
        if (files.isEmpty()) fail("no $prefix fixtures")
        return files.map { it.name to (Json.parse(it.readText()) as Map<String, Any?>) }
    }

    // Same figure to 1e-9 (relative), or both absent.
    private fun near(what: String, want: Any?, got: Double?) {
        if (want == null) { assertNull(what, got); return }
        val w = want as Double
        if (got == null) fail("$what: expected $w, got null")
        assertEquals(what, w, got!!, 1e-9 * maxOf(1.0, Math.abs(w)))
    }

    // The same JSON value: maps by key whatever their order, lists in order, numbers exactly (0 and -0 alike).
    private fun same(path: String, want: Any?, got: Any?) {
        when (want) {
            is Map<*, *> -> {
                if (got !is Map<*, *>) fail("$path: expected an object, got $got")
                got as Map<*, *>
                if (want.keys != got.keys) fail("$path: keys differ, missing ${want.keys - got.keys}, extra ${got.keys - want.keys}")
                for (k in want.keys) same("$path.$k", want[k], got[k])
            }
            is List<*> -> {
                if (got !is List<*>) fail("$path: expected a list, got $got")
                got as List<*>
                if (want.size != got.size) fail("$path: ${want.size} items expected, ${got.size} given: $got")
                want.indices.forEach { same("$path[$it]", want[it], got[it]) }
            }
            is Double -> if (got !is Double || want + 0.0 != got + 0.0) fail("$path: expected $want, got $got")
            else -> assertEquals(path, want, got)
        }
    }

    // As same(), with numbers to 1e-9 (relative): sums the two engines add in the same order still round alike, but
    // figures that pass through the burn model's matrices are allowed the last few bits.
    private fun close(path: String, want: Any?, got: Any?) {
        when (want) {
            is Map<*, *> -> {
                if (got !is Map<*, *>) fail("$path: expected an object, got $got")
                got as Map<*, *>
                if (want.keys != got.keys) fail("$path: keys differ, missing ${want.keys - got.keys}, extra ${got.keys - want.keys}")
                for (k in want.keys) close("$path.$k", want[k], got[k])
            }
            is List<*> -> {
                if (got !is List<*>) fail("$path: expected a list, got $got")
                got as List<*>
                if (want.size != got.size) fail("$path: ${want.size} items expected, ${got.size} given: $got")
                want.indices.forEach { close("$path[$it]", want[it], got[it]) }
            }
            is Double -> if (got !is Double || Math.abs(want - got) > 1e-9 * maxOf(1.0, Math.abs(want))) fail("$path: expected $want, got $got")
            else -> assertEquals(path, want, got)
        }
    }

    // ---------- the day's model, as plain JSON values the way the web engine gives them ----------
    private fun o(vararg p: Pair<String, Any?>): Map<String, Any?> = linkedMapOf(*p)
    private fun n(i: Int) = i.toDouble()
    /** Plain JSON numbers, as the web engine's are: every Int and Long as a Double, through maps and lists. */
    private fun jv(v: Any?): Any? = when (v) {
        is Int -> v.toDouble(); is Long -> v.toDouble()
        is Map<*, *> -> v.entries.associate { it.key to jv(it.value) }
        is List<*> -> v.map(::jv)
        else -> v
    }

    // The day's session plan for today and tomorrow, every programme day, and the swap lists behind it.
    @Suppress("UNCHECKED_CAST")
    private fun train(name: String, M: Model, e: Map<String, Any?>) {
        val Tr = Train(M); val days = Tr.prog().keys.toList()
        val got = listOf(M.today, java.time.LocalDate.parse(M.today).plusDays(1).toString()).flatMap { k -> days.map { d ->
            val p = Tr.sessionPlan(k, d)
            o("day" to p.day, "name" to p.name, "focus" to p.focus, "retired" to p.retired, "lifts" to p.lifts.map {
                o("id" to it.id, "base" to it.base, "sets" to it.sets, "lo" to it.lo, "hi" to it.hi, "note" to it.note, "from" to it.from, "why" to it.why) })
        } }
        close("$name plans", e["plans"], got)
        close("$name alts", e["alts"], listOf("leg-press", "db-bench", "cable-row", "landmine-press", "face-pull", "plank").map { id ->
            listOf(Tr.altPool(id), Tr.altPool(id, free = true), Tr.altPool(id, safe = false)) })
    }

    // Today, Food and Heart as the shell draws them (native.js shellToday, shellFood, shellHeart), at times across the day: the same state, a clock at each time.
    private fun front(name: String, state: Any?, today: String, want: List<Map<String, Any?>>) {
        for (f in want) {
            val hm = f["hm"] as String; val min = hm.take(2).toInt() * 60 + hm.takeLast(2).toInt()
            val ms = java.time.LocalDate.parse(today).atStartOfDay(java.time.ZoneOffset.UTC).toInstant().toEpochMilli() + min * 60_000L
            val M = Model(Store.sanitize(state), today, ms, min)
            val Fc = Facts(Experiments(Insights(M, java.time.ZoneOffset.UTC)))
            val Fr = Front(Fc)
            close("$name front $hm", f["today"], jv(Fr.today()))
            // Food (native.js shellFood) for today and for yesterday, at the same clock.
            close("$name food $hm", f["food"], jv(Fr.food()))
            close("$name food past $hm", f["past"], jv(Fr.food(Days.shift(today, -1))))
            // Heart (native.js shellHeart) in a browser, then on the phone with the watch app, Health Connect and Usage access.
            val H = HeartView(Fc)
            close("$name heart $hm", f["heart"], jv(H.heart(HeartView.Dev())))
            val sync = (f["heartN"] as Map<String, Any?>?)?.get("sync") as Map<String, Any?>?
            close("$name heart phone $hm", f["heartN"], jv(H.heart(HeartView.Dev(native = true, zepp = true, granted = true, scr = "on", sync = sync))))
            // Insights and You (native.js shellInsights, shellYou) on the phone: a backup folder, Health Connect allowed, an
            // update due, data checks to look at; the last sync and backup at a different age each time (test/parity.js AGE).
            val age = mapOf("07:15" to (0.4 to 1), "10:00" to (25.0 to 0), "13:00" to (300.0 to 1), "19:30" to (4320.0 to 5), "22:45" to (90.0 to 5))[hm]
            val st2 = Store.sanitize(state).also { S2 -> if (age != null) { val meta = S2["meta"] as MJ; meta["sync"] = ms - age.first * 6e4
                if (age.second > 0) { meta["backup"] = Days.shift(today, -age.second); meta["exported"] = meta["backup"] } } }
            val IV = InsightsView(Facts(Experiments(Insights(Model(st2, today, ms, min), java.time.ZoneOffset.UTC))))
            val ck = if (hm < "12") InsightsView.Checks(bad = 1, look = 4, ok = 18, na = 3) else InsightsView.Checks(look = 2, ok = 21, na = 3)
            val phone = InsightsView.Dev(native = true, ck = ck, backupFolder = true, synced = true, version = "1.4.2", build = "0123456789", updateDue = true)
            close("$name insights $hm", f["insights"], jv(IV.insights(phone)))
            close("$name you $hm", f["you"], jv(IV.you(phone)))
            // And in a browser: no backup folder, no sync, every check passed.
            val web = InsightsView.Dev(ck = InsightsView.Checks(ok = 24, na = 2))
            close("$name you web $hm", f["youB"], jv(IV.you(web)))
            close("$name checks web $hm", f["checksB"], jv(IV.insights(web)?.get("checks")))
            // Late phone use beside each night (test/parity.js phoneNights), late in the day.
            if (f.containsKey("heartS")) {
                val scr = M.sec("sleepx").keys.sorted().withIndex().associate { (i, k) ->
                    k to mapOf("b" to List(32) { j -> ((i * 7 + j * 3) % 16).toDouble() }, "a" to mapOf((if (i % 2 == 1) "Instagram" else "YouTube") to (10 + i).toDouble())) }
                val M2 = Model(Store.sanitize((state as Map<String, Any?>) + ("scr" to scr)), today, ms, min)
                val S2 = HeartView(Facts(Experiments(Insights(M2, java.time.ZoneOffset.UTC)))).heart(HeartView.Dev(native = true, zepp = true, granted = true, scr = "on"))
                close("$name heart screen", f["heartS"], jv((S2?.get("sleep") as Map<String, Any?>?)?.get("screen")))
            }
        }
    }
    private fun tot(t: Model.Tot) = o("k" to t.k, "p" to t.p, "fb" to t.fb, "c" to t.c, "ft" to t.ft, "kn" to t.kn, "n" to n(t.n))
    private fun wear(w: Model.Wear?) = w?.let { o("min" to it.min, "src" to it.src, "today" to it.today) }
    private fun load(l: Model.Load) = if (l.noLoad != null) o("load" to l.load, "noLoad" to l.noLoad) else o("load" to l.load, "ez" to l.ez)
    private fun sess(s: Model.Session): Map<String, Any?> = if (s.src != "watch") linkedMapOf<String, Any?>().apply {
        put("src", s.src); put("i", n(s.i!!)); put("kind", s.kind); if (s.t != null) put("t", s.t); put("dur", s.dur); put("avg", s.avg); put("max", s.max); put("z", s.z)
        if (s.eff != null) put("eff", s.eff); putAll(load(s.load))
    } else o("src" to s.src, "kind" to s.kind, "app" to s.app, "og" to s.og, "t" to s.t, "dur" to s.dur, "avg" to s.avg, "max" to s.max, "z" to s.z,
        "noHr" to s.noHr, "corrected" to s.corrected, "strength" to s.strength) + load(s.load)
    private fun agree(a: Model.Agree) = if (a.bias == null) o("n" to n(a.n)) else o("n" to n(a.n), "bias" to a.bias, "sd" to a.sd, "lo" to a.lo, "hi" to a.hi, "mape" to a.mape)
    private fun line(l: Model.Line) = if (l.m == null) o("n" to n(l.n), "span" to l.span) else o("n" to n(l.n), "span" to l.span, "m" to l.m, "b" to l.b, "se" to l.se, "on" to l.on)
    private fun run(r: Model.Run) = o("vals" to r.vals, "out" to r.out, "valid" to n(r.valid))
    private fun plan(p: Model.StepPlan) = o("mode" to p.mode, "t" to p.t, "was" to p.was, "n" to n(p.n))
    private fun sleep(x: Model.SleepStats) = o("n" to n(x.n), "avg" to x.avg, "out" to n(x.out), "mid" to x.mid, "midSd" to x.midSd, "onSd" to x.onSd, "hr" to x.hr)

    @Test fun model() {
        for ((name, fx) in fixtures("model-")) {
            val today = fx["today"] as String
            val S = Store.sanitize(fx["state"])
            val M = Model(S, today, java.time.LocalDate.parse(today).atTime(12, 0).toInstant(java.time.ZoneOffset.UTC).toEpochMilli(), 720)
            val e = fx["expect"] as Map<String, Any?>
            close("$name settled", e["settled"], listOf(M.settleTargets(), M.settleProtein()))
            val meta = S["meta"] as Map<String, Any?>
            close("$name meta", e["meta"], o("tgt" to meta["tgt"], "tnote" to meta["tnote"], "pr" to meta["pr"]))
            for (d in e["days"] as List<Map<String, Any?>>) {
                val k = d["k"] as String
                close("$name day $k", d, o("k" to k, "tot" to tot(M.totals(k)), "meals" to Ref.get.meals.associateWith { tot(M.totals(k, it)) }, "full" to M.isComplete(k),
                    "miss" to M.mealsMissing(k), "usual" to M.usualMeals(k), "steps" to M.stepsOn(k), "valid" to M.validDay(k), "wear" to wear(M.wear(k)), "low" to M.stepsLow(k),
                    "sleep" to M.sleepOn(k), "worn" to M.nightWorn(k), "sess" to M.sessions(k).map(::sess), "lifted" to M.liftedOn(k),
                    "portions" to (((S["food"] as Map<String, Any?>)[k] as List<Map<String, Any?>>?) ?: emptyList()).map(M::portion)))
            }
            close("$name qtxt", e["qtxt"], listOf(0.25, 0.5, 0.75, 1.0, 1.5, 2.25, 2.75, 3.33, 9.5, 12.5, 0.1, 0.01).map(Model::qtxt))
            close("$name trainDays", e["trainDays"], M.trainDays()); close("$name ogOn", e["og"], M.ogOn())
            val H = M.hrProfile()
            close("$name hr", e["hr"], o("est" to H.est, "max" to H.max, "maxSrc" to H.maxSrc, "rest" to H.rest, "restSrc" to H.restSrc, "restDefault" to H.restDefault, "zones" to H.zones))
            val C = M.calibration()
            close("$name cal", e["cal"], o("rest" to agree(C.rest), "ex" to agree(C.ex), "line" to line(C.line), "restOn" to C.restOn, "exOn" to C.exOn, "lineOn" to C.lineOn))
            close("$name rhrMode", e["rhrMode"], M.rhrMode())
            val A = M.activityWeek()
            close("$name act", e["act"], o("mod" to A.mod, "vig" to A.vig, "who" to A.who, "n" to n(A.n), "strengthDays" to n(A.strengthDays)))
            val TL = M.trainingLoad()
            close("$name load", e["load"], o("week" to TL.week, "usual" to TL.usual, "n7" to n(TL.n7), "mono" to TL.mono, "span" to TL.span.toDouble(), "daily" to TL.daily,
                "out" to TL.out.map { o("k" to it.k, "why" to it.why, "kind" to it.kind) }, "out28" to n(TL.out28)))
            close("$name runs", e["runs"], listOf(run(M.stepRun(Days.range(7, today))), run(M.stepRun(Days.range(28, today)))))
            val L = M.liveTargets()
            close("$name live", e["live"], o("wt" to L.wt, "bmr" to L.bmr, "formula" to L.formula, "tdee" to L.tdee, "perWk" to L.perWk, "measured" to L.measured, "trust" to L.trust,
                "held" to L.held, "follow" to L.follow, "reliable" to L.reliable, "complete" to n(L.complete), "intake" to L.intake, "deficit" to L.deficit, "live" to L.live,
                "adj" to L.adj, "slope" to L.slope, "steps" to L.steps, "pf" to L.pf, "rho" to L.rho, "liveProtein" to L.liveProtein, "perMeal" to L.perMeal,
                "stepGoal" to L.stepGoal, "bmi" to L.bmi))
            // With nothing weighed the web engine gives no spread at all, not an empty one.
            close("$name model", e["M"], o("E" to L.model.e, "conf" to L.model.conf, "sd" to L.model.sd, "nI" to n(L.model.nI), "formula" to L.model.formula).filter { it.key != "sd" || L.model.sd != null })
            close("$name plan", e["plan"], plan(L.stepPlan))
            val T = M.targets()
            close("$name targets", e["T"], o("kcal" to T.kcal, "protein" to T.protein, "full" to T.full, "step" to T.step?.let { o("i" to n(it.i), "of" to n(it.of), "full" to it.full) }, "perMeal" to T.perMeal, "locked" to T.locked, "next" to T.next, "fibre" to T.fibre))
            val B = M.burnUsed()
            close("$name burn", e["burn"], o("v" to B.v, "label" to B.label, "note" to B.note))
            close("$name sleep", e["sleep"], listOf(sleep(M.sleepStats()), sleep(M.sleepStats(7))))
            later(name, M, S, e)
            front(name, fx["state"], today, e["front"] as List<Map<String, Any?>>)
            train(name, M, e)
        }
    }

    private fun rest(r: Model.Rest?) = r?.let { o("v" to it.v, "src" to it.src) + (if (it.adj) o("adj" to true) else o()) + (if (it.odd) o("odd" to true) else o()) }
    private fun skin(x: Model.Skin?) = x?.let { if (it.need != null) o("v" to it.v, "need" to n(it.need)) else o("v" to it.v, "m" to it.m, "s" to it.s, "dev" to it.dev, "up" to it.up) }
    private fun pick(p: Model.Pick) = o("id" to p.id, "n" to p.n, "kind" to p.kind, "q" to p.q, "p" to p.p, "k" to p.k, "score" to p.score, "own" to p.own)
    private fun protein(x: Model.Protein) = o("have" to x.have, "target" to x.target, "gap" to x.gap, "want" to x.want, "behind" to x.behind, "m" to x.m, "left" to n(x.left),
        "share" to x.share, "picks" to x.picks.map(::pick), "kcalLeft" to x.kcalLeft)
    private fun trend(t: Model.RhrTrend) = o("now" to t.now, "delta" to t.delta, "n" to n(t.n))
    private fun illRhr(r: Model.IllRhr?) = r?.let { if (it.m == null) o("v" to it.v, "src" to it.src, "need" to n(it.need!!)) else o("v" to it.v, "src" to it.src, "m" to it.m, "s" to it.s, "up" to it.up) }
    private fun illHrv(h: Model.IllHrv) = if (h.v == null) o("need" to n(h.need!!), "none" to h.none) else o("v" to h.v, "src" to h.src, "lo" to h.lo, "hi" to h.hi, "low" to h.low)
    private fun o2n(x: Model.O2Night) = o("k" to x.k, "v" to x.v, "n" to x.n, "lo" to x.lo)

    // The rules that come after the targets: resting heart rate, the day's verdict, illness, blood oxygen, sources,
    // protein, the trend's goals, and last the two that change the state.
    private fun later(name: String, M: Model, S: MJ, e: Map<String, Any?>) {
        for (d in e["nights"] as List<Map<String, Any?>>) {
            val k = d["k"] as String
            close("$name nights $k", d, o("k" to k, "rhr" to rest(M.restingHR(k)), "rhrShow" to rest(M.restingHR(k, true)), "skin" to skin(M.skinDev(k)), "pick" to M.stepPick(k),
                "lift" to M.liftHr(k)?.let(::sess)))
        }
        close("$name rhrTrend", e["rhrTrend"], trend(M.rhrTrend()))
        close("$name strap", e["strap"], M.strapInUse())
        close("$name sends", e["sends"], listOf("hrv" to "hv", "breathing" to "br", "spo2" to "o2n", "skin" to "sk").map { (a, b) -> M.watchSends(a, b) })
        val Rd = M.readiness(); val ready = e["ready"] as Map<String, Any?>
        close("$name ready", ready.filterKeys { it !in setOf("V", "WH", "BR") }, o("level" to Rd.level, "why" to Rd.why.map { listOf(it.w, it.text, it.kind) }, "R" to trend(Rd.R),
            "src" to o("strap" to Rd.strap, "week" to Rd.week, "night" to Rd.night)))
        close("$name ready V state", (ready["V"] as Map<String, Any?>)["state"], Rd.V.state)
        close("$name ready WH state", (ready["WH"] as Map<String, Any?>)["state"], Rd.WH.state)
        val I = M.illness()
        close("$name ill", e["ill"], o("on" to I.on, "nights" to I.nights.map { o("k" to it.k, "rhr" to illRhr(it.rhr), "hrv" to illHrv(it.hrv), "skin" to skin(it.skin)) },
            "missing" to I.missing, "ready" to I.ready, "skinUp" to I.skinUp))
        val O = M.spo2Nights()
        close("$name o2", e["o2"], o("nights" to O.nights.map(::o2n), "low" to O.low.map(::o2n), "left" to O.left, "ready" to O.ready, "need" to n(O.need), "on" to O.on))
        close("$name apps", e["apps"], listOf(M.wornWatch(), M.dataApps(), M.stepSources(),
            listOf("Zepp", "Fitness", "Shealth", "Polarflow", "My Scale", "com.x.y123", "abcdefghijklmnopqrstu", "", null).map(M::appLabel)))
        val today = M.today
        close("$name wear", e["wear"], listOf(M.wearNote(Days.range(28, today)), M.wearNote(Days.range(28, today), true)))
        close("$name usual", e["usual"], Ref.get.meals.flatMap { m -> listOf(0, 1, 5).map { n -> M.usualMeal(m, Days.shift(today, -n))?.let { U -> listOf(U.items.map { listOf(it["id"], it["q"]) }, U.k, M.usualMealWord(U)) } } })
        close("$name drift", e["drift"], M.drifts().map { x -> val D = M.driftRead(x.t)!!; listOf(x.k, x.d, x.hr, n(D.n), D.was, D.word, M.driftWords(D)) })
        close("$name due", e["due"], Ref.get.meals.map { M.mealDue(today, it) })
        close("$name meal", e["meal"], M.nextMeal())
        close("$name recent", e["recent"], M.recentFoods().map { it["id"] })
        close("$name protein", e["protein"], listOf(M.proteinClose(), M.proteinClose(today, 8), M.proteinClose(today, 20), M.proteinClose(Days.shift(today, -1), 21)).map(::protein))
        val P = M.projection()
        close("$name proj", e["proj"], o("perKg" to P.perKg, "n" to n(P.n), "rate" to P.rate, "waistNow" to P.waistNow, "cut" to P.cut, "items" to P.items.map {
            o("label" to it.label, "kg" to it.kg, "togo" to it.togo, "weeks" to it.weeks, "date" to it.date, "early" to it.early, "late" to it.late, "open" to it.open) }))
        // The evidence sheets with your own figures in them (Evidence.kt), word for word.
        val ev = Evidence(Facts(Experiments(Insights(M, java.time.ZoneOffset.UTC))))
        same("$name evidence", e["evid"], (e["evid"] as Map<String, Any?>).keys.associateWith { ev.body(it) })
        close("$name atwater", e["atw"], listOf("egg", "dal", "paneer", "whey", "rice", "c_chilla").map { M.food(it) }.map { f -> f?.let { listOf(it["id"], M.atwater(it), M.atwaterOff(it)) } })
        insights(name, M, e)
        val bf = M.backfillMacros()
        val rows = (S["food"] as Map<String, List<Map<String, Any?>>>).flatMap { (k, l) -> l.mapIndexed { i, x -> listOf(k, n(i), x["c"], x["ft"], x["g"], x["src"]) } }
        close("$name backfill", e["backfill"], listOf(n(bf), rows))
        (S["settings"] as MJ)["stepSrc"] = "Google Fit"; M.changed()
        val rp = M.stepsRepick()
        close("$name repick", e["repick"], listOf(n(rp), S["steps"]))
    }

    private fun assoc(A: Insights.Companion.Assoc?) = o("neff" to A?.neff, "r" to A?.r, "rlo" to A?.rlo, "rhi" to A?.rhi, "b" to A?.b, "lo" to A?.lo, "hi" to A?.hi, "sdx" to A?.sdx)
    private fun part(p: Insights.Part) = o("id" to p.id, "label" to p.label, "w" to p.w, "z" to p.z, "val" to p.v, "n" to p.n, "u" to p.u,
        "note" to p.note, "share" to p.share, "word" to p.word)
    private fun sri(x: Insights.Sri) = if (x.need != null) o("n" to n(x.n), "need" to n(x.need)) else o("n" to n(x.n), "v" to x.v, "band" to x.band)
    private fun row(r: Insights.MealRow) = o("m" to r.m, "label" to r.label, "cells" to r.cells, "logged" to n(r.logged), "hit" to n(r.hit), "gap" to r.gap)
    private fun pm(P: Insights.ProteinMeals) = o("days" to P.days, "target" to P.target, "rows" to P.rows.map(::row), "tot" to n(P.tot), "hit" to n(P.hit), "pct" to P.pct,
        "short" to P.short?.let(::row), "fix" to P.fix.map { o("id" to it.id, "n" to it.n, "u" to it.u, "p" to it.p, "k" to it.k) })

    // What the data says and the experiments (insights.js, experiments.js), on the same state.
    private fun insights(name: String, M: Model, e: Map<String, Any?>) {
        val I = Insights(M, java.time.ZoneOffset.UTC); val today = M.today
        val ins = e["ins"] as Map<String, Any?>
        close("$name ins stats", ins["stats"], listOf(Insights.t975(3.0), Insights.t975(10.5), Insights.t975(40.0), Insights.phi(-1.3), Insights.phi(0.4), Insights.phi(0.0),
            Insights.lnGamma(4.5), Insights.lnGamma(0.5), Insights.betaI(2.0, 3.0, 0.4), Insights.betaI(0.5, 7.0, 0.9), Insights.tP2(2.1, 9.0), Insights.tP2(0.3, 40.0),
            Insights.bhAdjust(listOf(0.01, 0.04, 0.03, 0.2, 0.04))))
        close("$name ins day", ins["day"], Days.range(30, today).map { k -> listOf(k, I.lastMealHour(k), I.onsetDev(k), I.setsOn(k), I.kcalOf(k), I.lnHrv(k),
            I.sleepWindow(k)?.let { listOf(it.first, it.second) }, I.linesUp(k)) })
        close("$name ins guide", ins["guide"], Days.range(30, today).map { k -> I.trainToday(k).let { listOf(it.kind, it.t, it.s) } })
        close("$name ins links", ins["links"], I.allLinks().map { l -> o("id" to l.L.id, "n" to n(l.n), "status" to l.status, "need" to l.need?.let(::n)) + assoc(l.A) +
            o("eff" to l.eff, "elo" to l.elo, "ehi" to l.ehi, "agrees" to l.agrees) })
        val D = I.hrvDrivers()
        close("$name ins drivers", ins["drivers"], o("factors" to D.factors.map { f -> o("id" to f.F.id, "yes" to f.F.yes, "n1" to n(f.n1), "n0" to n(f.n0), "status" to f.status,
            "d" to f.d, "df" to f.df, "se" to f.se, "p" to f.p, "eff" to f.eff, "lo" to f.lo, "hi" to f.hi, "q" to f.q, "holds" to f.holds) },
            "tested" to n(D.tested), "mornings" to n(D.mornings), "r" to D.r))
        close("$name ins sri", ins["sri"], listOf(sri(I.sri()), sri(I.sri(7)), sri(I.sri(28))))
        close("$name ins rec", ins["rec"], listOf(0, 1, 2, 5).map { d -> val R = I.recoveryScore(Days.shift(today, -d))
            o("level" to R.level, "parts" to R.parts.map(::part), "signals" to R.signals.map { o("label" to it.label, "on" to it.on) }, "score" to R.score, "Z" to R.Z, "only" to R.only?.id) })
        close("$name ins widget", ins["widget"], I.widgetData())
        close("$name ins extra", ins["extra"], listOf(I.widgetExtra(), I.widgetExtra(Days.shift(today, -1))))
        val P = I.intakePatterns()
        close("$name ins ip", ins["ip"], linkedMapOf<String, Any?>("days" to n(P.days), "logged" to n(P.logged), "full" to n(P.full), "avg" to P.avg, "sd" to P.sd, "flat" to P.flat,
            "on" to n(P.on)).apply {
            P.weekend?.let { w -> put("weekend", if (w.flat) o("flat" to true, "n" to n(w.n)) else o("d" to w.d, "lo" to w.lo, "hi" to w.hi, "n" to n(w.n))) }
            put("byWd", P.byWd); put("protein", P.protein?.let { o("hit" to n(it.first), "tot" to n(it.second), "pct" to it.third) }); put("pAvg", P.pAvg)
        })
        close("$name ins pm", ins["pm"], listOf(pm(I.proteinMeals()), pm(I.proteinMeals(today, 28))))
        close("$name ins dd", ins["dd"], n(I.dataDays()))

        val X = Experiments(I); val ex = e["exp"] as Map<String, Any?>
        val reads = ArrayList<Any?>()
        for (c in X.changes.keys) for (oc in X.outcomes.keys) for ((s, len, end) in listOf(Triple(Days.shift(today, -10), 14, null), Triple(Days.shift(today, -40), 28, null),
                Triple(Days.shift(today, -30), 21, Days.shift(today, -20)), Triple(today, 14, null))) {
            val x = if (c == "bed") -30.0 else if (c == "steps") 8000.0 else null
            val R = X.read(Experiments.Exp(s, c, oc, len, x, end))
            val C = R.R
            reads.add(listOf(c, oc, o("start" to R.start, "last" to R.last, "day" to n(R.day), "of" to n(R.of), "done" to R.done, "kept" to R.kept, "yes" to n(R.yes), "no" to n(R.no),
                "told" to n(R.told), "nA" to n(R.nA), "nB" to n(R.nB), "need" to n(R.need), "watch" to R.watch, "keptShare" to R.keptShare, "lowKept" to R.lowKept, "verdict" to R.verdict,
                "d" to C?.d, "lo" to C?.lo, "hi" to C?.hi, "es" to C?.es, "now" to C?.now, "was" to C?.was, "df" to C?.df, "good" to R.good, "size" to R.size),
                X.words(R), X.effect(R, false), X.changes[c]!!.how(x)))
        }
        close("$name exp reads", ex["reads"], reads)
        close("$name exp base", ex["base"], X.outcomes.keys.flatMap { oc -> listOf(X.baseline(oc), X.baseline(oc, Days.shift(today, -20))) }
            .map { o("n" to n(it.n), "need" to n(it.need), "ok" to it.ok, "watch" to it.watch) })
        close("$name exp bed", ex["bed"], X.changes["bed"]!!.x!!())
        close("$name exp now", ex["now"], X.now()?.verdict)

        facts(name, X, e)
    }

    // Every figure on more than one screen, its one wording and how sure it is (facts.js); the long game (markers.js) and
    // the headline findings (insights.js headline).
    private fun facts(name: String, X: Experiments, e: Map<String, Any?>) {
        val Fc = Facts(X); val K = Fc.K; val today = X.I.M.today
        val fx = e["facts"] as Map<String, Any?>
        close("$name facts", fx["facts"], Facts.KEYS.map { k -> val F = Fc.factOf(k)
            listOf(k, o("value" to F.value, "lo" to F.lo, "hi" to F.hi, "n" to n(F.n), "sources" to F.sources, "confidence" to F.confidence, "word" to F.word) + F.x, Fc.factText(k)) })
        close("$name sure", fx["sure"], Facts.SURE_KEYS.map { listOf(it, Fc.sureText(it)) })
        close("$name burnWords", fx["burnWords"], Fc.burnWords(X.I.M.energy.result))

        val lg = e["long"] as Map<String, Any?>
        val mk = { m: Markers.Marker -> o("id" to m.id, "t" to m.t, "v" to m.v, "u" to m.u, "st" to m.st?.let(::n), "at" to m.at, "ci" to m.ci, "raw" to m.raw, "s" to m.s, "ev" to m.ev) }
        close("$name markers", lg["markers"], K.markers().map(mk))
        val pa = { P: Markers.PA -> o("pa" to P.pa, "f" to P.f, "i" to P.i, "d" to P.d, "perWk" to P.perWk, "min" to P.min, "n" to n(P.n), "est" to P.est) }
        val F = K.fitness()
        close("$name fitness", lg["fit"], o("v" to F.v, "lo" to F.lo, "hi" to F.hi, "see" to F.see, "mets" to F.mets, "band" to F.band?.let(::n), "rhr" to F.rhr, "nR" to F.nR?.let(::n),
            "waist" to F.waist, "age" to F.age, "was" to F.was, "dv" to F.dv, "need" to F.need, "P" to pa(F.P),
            "levers" to F.levers.map { o("k" to it.k, "t" to it.t, "dv" to it.dv, "how" to it.how, "rr" to it.rr) }))
        val k8 = Days.shift(today, -56)
        close("$name paIndex", lg["pa"], listOf(pa(K.paIndex()), pa(K.paIndex(k8))))
        val J = K.socialJetlag()
        close("$name jetlag", lg["sjl"], if (J.v == null) o("v" to null, "nf" to n(J.nf), "nw" to n(J.nw))
            else o("v" to J.v, "later" to J.later, "msf" to J.msf, "msw" to J.msw, "nf" to n(J.nf), "nw" to n(J.nw)))
        val SM = K.strengthMin()
        close("$name strength", lg["sm"], o("perWk" to SM.perWk, "days" to SM.days, "est" to SM.est))
        close("$name waistOn", lg["waist"], listOf(K.waistOn(today), K.waistOn(k8)))
        close("$name rhr28", lg["rhr28"], listOf(K.rhr28(), K.rhr28(k8)).map { r -> r?.let { o("v" to it.v, "n" to n(it.n)) } })
        close("$name stepsHR", lg["hr"], listOf(0, 2000, 3553, 4000, 5801, 7000, 7842, 9000, 10901, 15000).map { Markers.stepsHR(it.toDouble()) })
        close("$name lever", lg["lever"], listOf(listOf(), listOf("steps"), listOf("steps", "str"), listOf("steps", "str", "sleep"), listOf("steps", "str", "sleep", "sjl"))
            .map { x -> K.bestLever(K.markers().filter { it.id !in x })?.let { o("w" to it.w, "t" to it.t, "s" to it.s) } })
        close("$name effText", lg["eff"], X.I.allLinks().map(Fc::effText))
        close("$name headline", lg["head"], Fc.headline().map { o("dom" to it.dom, "t" to it.t, "s" to it.s, "href" to it.href) })
        week(name, Week(Fc), e["week"] as Map<String, Any?>)
    }

    // The week in review (week.js) and the four-week brief it keeps from (view-review.js briefData).
    private fun week(name: String, Wk: Week, w: Map<String, Any?>) {
        val M = Wk.F.I.M
        // JSON writes NaN (no spread on either side) as null.
        val nn = { x: Double? -> x?.takeIf { !it.isNaN() } }
        val C = { c: Week.Cmp? -> c?.let { o("d" to nn(it.d), "lo" to nn(it.lo), "hi" to nn(it.hi), "es" to nn(it.es), "clear" to it.clear) } }
        val line = { x: Week.Line -> o("w" to x.w, "t" to x.t, "v" to x.v, "ev" to x.ev, "n" to x.n?.let { o("v" to it.v, "s" to it.s, "a" to it.a, "d" to it.d) }) }
        val br = { B: Week.Brief -> o("more" to B.more.map(line), "cut" to B.cut.map(line), "keep" to B.keep.map(line), "nMore" to n(B.nMore), "nCut" to n(B.nCut), "nKeep" to n(B.nKeep),
            "all" to B.all.values.map(line)) }
        val item = { x: Week.Item -> o("t" to x.t, "good" to x.good) }
        val focus = { F: Week.Focus -> o("t" to F.t, "b" to F.b, "why" to F.why) }
        val e0 = Wk.weekEnd()
        close("$name weekEnd", w["end"], e0)
        close("$name weekEnds", w["ends"], listOf("2026-11-22T17:00", "2026-11-22T16:59", "2026-11-23T08:00", "2026-11-22T00:00", "2026-11-28T23:00", "2026-11-29T18:30")
            .map { Week.weekEnd(java.time.LocalDateTime.parse(it)) })
        val ends = listOf(e0, Days.shift(e0, -7), Days.shift(e0, -14), Days.shift(e0, -28))
        close("$name weeks", w["weeks"], ends.map { e ->
            val R = Wk.rows(e); val Mv = Wk.moves(e); val V = Wk.ritual(e)
            o("end" to e, "foodDays" to n(R.foodDays), "focus" to focus(Wk.focus(R)), "text" to Wk.text(e),
                "rows" to R.rows.map { r -> o("key" to r.key, "now" to r.now, "was" to r.was, "n" to n(r.n), "need" to n(r.need), "C" to C(r.C)) },
                "W" to o("n" to n(R.W.n), "now" to R.W.now, "was" to R.W.was, "change" to R.W.change, "pct" to R.W.pct),
                "L" to o("lifts" to n(R.L.lifts), "liftsB" to n(R.L.liftsB), "per" to R.L.per, "who" to R.L.who, "whoB" to R.L.whoB),
                "moved" to Mv.moved.map(item), "held" to Mv.held.map(item),
                "rit" to o("moved" to V.moved.map(item), "logged" to V.logged.map { o("id" to it.id, "label" to it.label, "days" to it.days, "n" to n(it.n)) },
                    "keep" to V.keep?.let { o("t" to it.t, "ev" to it.ev) }, "change" to o("t" to V.change.t, "ev" to V.change.ev), "exp" to V.exp, "say" to V.say, "up" to V.up),
                "brief" to br(Wk.brief(e)))
        })
        close("$name brief", w["brief"], listOf(br(Wk.brief()), br(Wk.brief(Days.shift(M.today, -7)))))
        val T = M.targets(); val R = Wk.rows(e0); val ok = Ref.get.ok
        val okRows = mapOf("protein" to T.protein, "sleep" to 8.0, "kcal" to T.kcal, "steps" to T.live.stepGoal)
        fun set(o: Map<String, Double?>, per: Double? = R.L.per, lifts: Int = R.L.lifts) = Wk.focus(R.copy(foodDays = 7,
            rows = R.rows.map { r -> if (r.key in o) r.copy(now = o[r.key]) else r }, L = R.L.copy(per = per, lifts = lifts)))
        close("$name focus", w["focus"], listOf(set(emptyMap()), set(mapOf("protein" to T.protein * 0.5)), set(okRows + ("sleep" to 6.0)), set(okRows + ("kcal" to T.kcal * 1.3)),
            set(okRows + ("steps" to T.live.stepGoal * 0.5)),
            set(okRows + ("sleep" to ok["sleepAvg"]!!)), set(okRows + ("sleep" to ok["sleepAvg"]!! - 0.01)), set(okRows + ("kcal" to T.kcal * (1 + ok["kcal"]!!))), set(okRows + ("kcal" to T.kcal * 1.01)),
            set(okRows + ("steps" to T.live.stepGoal * ok["steps"]!!)), set(okRows + ("steps" to T.live.stepGoal * 0.99)), set(okRows, 4.0, 2), set(okRows, 4.0, 4), set(okRows, null),
            set(mapOf("protein" to null, "sleep" to null, "kcal" to null, "steps" to null), null)).map(focus))
        close("$name compare", w["cmp"], listOf(listOf(1, 2, 3) to listOf(2, 3, 4), listOf(5, 6, 9, 7) to listOf(1, 2, 2), listOf(1, 2, 3) to listOf(5, 5, 5),
            listOf(3, 1, 4, 1, 5, 9, 2) to listOf(6, 5, 3, 5), listOf(1, 2) to listOf(1, 2, 3)).map { (a, b) -> C(Week.compare(a.map(Int::toDouble), b.map(Int::toDouble))) })
        close("$name briefNum", w["num"], listOf("3/12 meals at 30 g", "1,840 · target 2,000 (+160)", "HRV −4% after x (95% −8 to −1)", "SRI 76 · median 81", "7.1 h a night", "no number",
            "+5 g", "<b>66</b> g", "0/0 meals", "5/0 x", ".5 h", "3/, x").map { v -> Week.briefNum(v)?.let { o("v" to it.v, "s" to it.s, "a" to it.a, "d" to nn(it.d)) } })
    }

    // The food database: the same foods by id from the same shipped files.
    @Test fun foods() {
        val root = listOf(".", "..", "../..", "../../..").map(::File).first { File(it, "products.js").isFile }
        val read = { f: String, v: String -> Foods.listText(File(root, f).readText(), v) }
        val db = Foods(read("products.js", "OFFDB"), read("whole.js", "ONDB"), read("indb.js", "INDBD"))
        val dir = listOf("src/test/resources/parity", "app/src/test/resources/parity", "android/app/src/test/resources/parity").map(::File).first { it.isDirectory }
        val rows = Json.parse(File(dir, "foods-db.json").readText()) as List<List<Any?>>
        for (row in rows) close("foods ${row[0]}", row[1], db.food(row[0] as String))
        // Before the lists are read, only the library is known, as on the page before Add food opens.
        assertNull(Foods().food("b8901262010023")); assertEquals("egg", Foods().food("egg")?.get("id"))
    }

    @Test fun store() {
        for ((name, fx) in fixtures("store-")) same(name, fx["expect"], Store.sanitize(fx["raw"]))
    }

    @Test fun weight() {
        for ((name, fx) in fixtures("weight-")) {
            val e = fx["expect"] as Map<String, Any?>
            val W = Weight(Json.numbers(fx["weights"]), fx["today"] as String)

            val gaps = e["gaps"] as List<Map<String, Any?>>
            assertEquals("$name gaps", gaps.map { Triple(it["from"], it["to"], (it["days"] as Double).toLong()) }, W.gaps.map { Triple(it.from, it.to, it.days) })
            assertEquals("$name segStart", e["segStart"], W.segStart())

            val ser = e["series"] as List<Map<String, Any?>>
            assertEquals("$name series length", ser.size, W.series.size)
            ser.zip(W.series).forEach { (s, p) ->
                assertEquals("$name series day", s["k"], p.k)
                near("$name weight ${p.k}", s["w"], p.w)
                near("$name trend ${p.k}", s["t"], p.t)
            }
            for (pr in e["trendOn"] as List<List<Any?>>) near("$name trendOn ${pr[0]}", pr[1], W.trendOn(pr[0] as String))

            near("$name slope", e["slope"], W.slope)
            val ci = e["slopeCI"] as Map<String, Any?>?
            if (ci == null) assertNull("$name slopeCI", W.slopeCI)
            else {
                val got = W.slopeCI ?: return fail("$name slopeCI: expected one, got null")
                near("$name slopeCI m", ci["m"], got.m); near("$name slopeCI lo", ci["lo"], got.lo); near("$name slopeCI hi", ci["hi"], got.hi)
            }
            for (c in e["check"] as List<List<Any?>>) near("$name check ${c[0]} ${c[1]}", c[2], W.check(c[0] as String, c[1] as Double))
        }
    }

    @Test fun energy() {
        for ((name, fx) in fixtures("energy-")) {
            val i = fx["input"] as Map<String, Any?>
            val pr = i["profile"] as Map<String, Any?>
            val M = Energy(Energy.Input(
                Energy.Profile(pr["sex"] as String, pr["h"] as Double, pr["w0"] as Double, pr["waist0"] as Double?, pr["age"] as Double),
                Json.numbers(i["weights"]), Json.numbers(i["waist"]), Json.numbers(i["intake"]), Json.numbers(i["steps"]),
                i["stepMean"] as Double, i["perWk"] as Double, fx["today"] as String,
            )).result
            val e = fx["expect"] as Map<String, Any?>
            near("$name formula", e["formula"], M.formula); near("$name bmr", e["bmr"], M.bmr)
            near("$name burn", e["E"], M.e); assertEquals("$name conf", e["conf"], M.conf); assertEquals("$name unclean", e["unclean"], M.unclean)
            for ((f, v) in listOf("sd" to M.sd, "lo" to M.lo, "hi" to M.hi, "W" to M.w, "sdW" to M.sdW, "noise" to M.noise, "gap" to M.gap,
                "rate" to M.rate, "rho" to M.rho, "fatShare" to M.fatShare, "fm" to M.fm)) near("$name $f", e[f], v)
            assertEquals("$name weigh-ins", (e["nW"] as Double).toInt(), M.nW)
            assertEquals("$name complete days", (e["nI"] as Double).toInt(), M.nI)
            assertEquals("$name days", (e["days"] as Double).toInt(), M.days)
            val wk = e["week"] as Map<String, Any?>?
            if (wk == null) assertNull("$name week", M.week)
            else {
                val got = M.week ?: return fail("$name week: expected one, got null")
                assertEquals("$name week n", (wk["n"] as Double).toInt(), got.n); near("$name week intake", wk["intake"], got.intake); near("$name week bal", wk["bal"], got.bal)
            }
            val bf = e["bf"] as Map<String, Any?>?
            if (bf == null) assertNull("$name bf", M.bf) else { near("$name bf", bf["pct"], M.bf?.pct); assertEquals("$name bf src", bf["src"], M.bf?.src) }
            val h = e["hist"] as List<Map<String, Any?>>
            assertEquals("$name hist length", h.size, M.hist.size)
            h.zip(M.hist).forEach { (x, d) ->
                assertEquals("$name hist day", x["k"], d.k)
                near("$name W ${d.k}", x["W"], d.w); near("$name E ${d.k}", x["E"], d.e)
                near("$name sdE ${d.k}", x["sdE"], d.sdE); near("$name sdW ${d.k}", x["sdW"], d.sdW)
            }
        }
    }

    @Test fun hrv() {
        for ((name, fx) in fixtures("hrv-")) {
            val checks = (fx["hrv"] as Map<String, Map<String, Any?>>).mapValues { (_, v) -> Hrv.Check(v["rmssd"] as Double, v["hr"] as Double) }
            val nights = (fx["wx"] as Map<String, Map<String, Any?>>).mapValues { (_, v) -> v.filterValues { it != null }.mapValues { it.value as Double } }
            val H = Hrv(checks, nights)
            for (p in fx["expect"] as List<Map<String, Any?>>) {
                val k = p["k"] as String
                val e = p["state"] as Map<String, Any?>
                val g = H.state(k)
                val now = e["now"] as Map<String, Any?>?
                if (now == null) assertNull("$name $k now", g.now) else { near("$name $k now", now["rmssd"], g.now?.rmssd); near("$name $k now hr", now["hr"], g.now?.hr) }
                assertEquals("$name $k n", (e["n"] as Double).toInt(), g.n)
                assertEquals("$name $k week", (e["week"] as Double).toInt(), g.week)
                assertEquals("$name $k need", (e["need"] as Double?)?.toInt(), g.need)
                assertEquals("$name $k provisional", e["provisional"], g.provisional)
                for ((f, v) in listOf("base" to g.base, "lo" to g.lo, "hi" to g.hi, "baseCv" to g.baseCv, "roll" to g.roll, "cv" to g.cv, "hrDelta" to g.hrDelta)) near("$name $k $f", e[f], v)
                assertEquals("$name $k day", e["day"], g.day)
                assertEquals("$name $k state", e["state"], g.state)
                for ((field, log) in listOf("hv" to true, "br" to false)) {
                    val w = p[field] as Map<String, Any?>
                    val n = H.nightly(field, k, log)
                    assertEquals("$name $k $field n", (w["n"] as Double).toInt(), n.n)
                    assertEquals("$name $k $field need", (w["need"] as Double?)?.toInt(), n.need)
                    for ((f, v) in listOf("now" to n.now, "base" to n.base, "sd" to n.sd, "lo" to n.lo, "hi" to n.hi, "roll" to n.roll, "z" to n.z)) near("$name $k $field $f", w[f], v)
                    assertEquals("$name $k $field state", w["state"], n.state)
                }
            }
        }
    }

    // ---------- the beat-to-beat maths (Beats.kt), as plain JSON values the way hrv.js gives them ----------
    // Numbers as JSON holds them: whole numbers as doubles, and what JSON cannot hold (infinities) as null.
    private fun j(x: Double?): Double? = x?.takeIf { it.isFinite() }
    private fun kinds(k: Beats.Kinds) = o("missed" to n(k.missed), "extra" to n(k.extra), "ectopic" to n(k.ectopic), "other" to n(k.other), "range" to n(k.range))
    private fun spec(S: Beats.Spectrum?) = S?.let { o("f" to it.f, "p" to it.p, "df" to it.df, "dur" to it.dur) }
    private fun peak(p: Beats.Peak?) = p?.let { o("f" to it.f, "prom" to j(it.prom)) }
    private fun metrics(m: Beats.Metrics?) = m?.let {
        val r = o("n" to n(it.n), "beats" to n(it.beats), "dur" to it.dur, "rr" to it.rr, "hr" to it.hr, "rmssd" to it.rmssd, "ln" to j(it.ln),
            "sdnn" to it.sdnn, "pnn50" to it.pnn50, "sd1" to it.sd1, "sd2" to it.sd2, "ratio" to it.ratio, "q" to it.q.toDouble(), "kinds" to kinds(it.kinds),
            "minHr" to it.minHr, "maxHr" to it.maxHr).toMutableMap()
        if (it.hf != null) r["hf"] = it.hf
        if (it.hasLf) { r["lf"] = it.lf; r["lfhf"] = it.lfhf; r["lfnu"] = it.lfnu }
        if (it.br != null) { r["br"] = it.br; r["brProm"] = j(it.brProm) }
        r
    }
    private fun window(w: Beats.Window?) = w?.let {
        o("n" to n(it.n), "dur" to it.dur, "rr" to it.rr, "hr" to it.hr, "rmssd" to it.rmssd, "ln" to j(it.ln), "sdnn" to it.sdnn, "pnn50" to it.pnn50,
            "sd1" to it.sd1, "sd2" to it.sd2, "minHr" to j(it.minHr), "maxHr" to j(it.maxHr))
    }

    @Test fun beats() {
        for ((name, fx) in fixtures("beats-")) {
            val raw = (fx["raw"] as List<Any?>).map { it as Double? }
            val fb = fx["fb"] as Double
            val C = Beats.rrClean(raw)
            close("$name clean", fx["clean"], o("rr" to C.rr, "bad" to C.bad, "n" to n(C.n), "kinds" to kinds(C.kinds), "fix" to C.fix.map(::n), "src" to C.src.map(::n)))
            close("$name metrics", fx["metrics"], metrics(Beats.hrvMetrics(raw)))
            close("$name plain", fx["plain"], metrics(Beats.hrvMetrics(raw, false)))
            val S = Beats.lombScargle(C.rr)
            close("$name spectrum", fx["spectrum"], spec(S))
            close("$name bands", fx["bands"], S?.let { s -> Beats.BAND.mapValues { Beats.bandPower(s, it.value) } })
            close("$name peaks", fx["peaks"], S?.let { s ->
                listOf(Beats.peakFreq(s, 0.1, 0.5), Beats.peakFreq(s, 0.04, 0.15, 1.5), Beats.peakFreq(s, 0.1, 0.5, 1e6), Beats.peakFreq(s, 0.0, 0.003), Beats.peakFreq(s, 0.6, 1.0), Beats.peakFreq(s, 0.0715, 0.0725, 1.0), Beats.peakFreq(s, 0.0795, 0.0805, 1.0)).map(::peak)
            })
            close("$name stats", fx["stats"], listOf(Beats.rrStats(C.rr), Beats.rrStats(C.rr, 5, minOf(40, C.rr.size)), Beats.rrStats(C.rr, 3, 12)).map(::window))
            close("$name rolling", fx["rolling"], listOf(Beats.rollingRmssd(C.rr), Beats.rollingRmssd(C.rr, 10)))
            val T = Beats.beatTimes(C.rr, 5e6)
            close("$name times", fx["times"], T.map { listOf(it.t, it.hr) })
            close("$name rsa", fx["rsa"], if (T.isEmpty()) null else Beats.rsaCycles(T, T[0].t - 300, 1000 / fb)?.let { o("amp" to it.amp, "n" to n(it.n), "all" to it.all) })
            close("$name share", fx["share"], listOf(Beats.rhythmShare(raw, fb), Beats.rhythmShare(raw, 0.0), Beats.rhythmShare(raw, 0.3)))
        }
    }

    @Test fun versus() {
        for ((name, fx) in fixtures("versus-")) {
            val cases = fx["cases"] as List<List<Any?>>
            val got = cases.map { (v, h) ->
                val r = Beats.versus(v as Double?, h as List<Any?>?)
                if (r.word == null) o("n" to n(r.n), "word" to null)
                else o("n" to n(r.n), "m" to r.m, "s" to r.s, "z" to r.z, "pct" to r.pct!!.toDouble(), "word" to r.word, "lo" to r.lo, "hi" to r.hi, "rec" to r.rec)
            }
            close(name, fx["expect"], got)
        }
    }

    // ---------- a whole strap recording (Analysis.kt), as plain JSON values the way analysis.js gives them ----------
    private fun rec(r: Map<String, Any?>): Analysis.Rec {
        val ed = r["edits"] as Map<String, Any?>? ?: emptyMap()
        val pair = { x: Any? -> (x as List<Double>).let { it[0] to it[1] } }
        return Analysis.Rec(
            rr = (r["rr"] as List<Double>?), ru = (r["ru"] as List<Double>?),
            pk = (r["pk"] as List<List<Double>>? ?: emptyList()).map { Analysis.Packet(it[0].toInt(), it[1]) },
            trim = ed["trim"]?.let(pair), ex = (ed["ex"] as List<Any?>? ?: emptyList()).map(pair),
            beat = (ed["beat"] as Map<String, String>? ?: emptyMap()).mapKeys { it.key.toInt() },
        )
    }
    private fun spans(l: List<Pair<Int, Int>>) = l.map { listOf(n(it.first), n(it.second)) }
    private fun runStats(m: Analysis.RunStats) = o("n" to n(m.n), "nd" to n(m.nd), "dur" to m.dur, "rr" to m.rr, "hr" to m.hr, "rmssd" to m.rmssd,
        "ln" to j(m.ln), "sdnn" to m.sdnn, "sdsd" to m.sdsd, "pnn50" to m.pnn50, "pnn20" to m.pnn20, "sd1" to m.sd1, "sd2" to m.sd2, "ratio" to m.ratio,
        "cv" to m.cv, "minHr" to m.minHr, "maxHr" to m.maxHr)
    private fun result(a: Analysis.Result?) = a?.let {
        val r = runStats(it.stats).toMutableMap()
        r["span"] = it.span; r["q"] = it.q.toDouble(); r["fixed"] = n(it.fixed); r["runs"] = n(it.runs)
        if (it.hasTri) r["tri"] = it.tri
        if (it.a1 != null) r["a1"] = it.a1
        if (it.a2 != null) r["a2"] = it.a2
        if (it.spec != null) { r["spec"] = spec(it.spec); r["hf"] = it.hf }
        if (it.hasLf) { r["lf"] = it.lf; r["lfhf"] = it.lfhf; r["lfnu"] = it.lfnu; r["hfnu"] = it.hfnu }
        if (it.hasVlf) { r["vlf"] = it.vlf; r["tp"] = it.tp }
        if (it.br != null) { r["br"] = it.br; r["hfPeak"] = it.hfPeak }
        if (it.lfPeak != null) r["lfPeak"] = it.lfPeak
        r
    }
    private fun point(p: Analysis.Point) = o("t" to p.t, "hr" to p.hr, "rmssd" to p.rmssd, "q" to p.q?.toDouble(), "a1" to p.a1, "br" to p.br)
    private fun cross(c: Analysis.Cross?) = c?.let { o("hr" to it.hr.toDouble(), "r" to it.r, "n" to n(it.n)) }

    @Test fun rec() {
        for ((name, fx) in fixtures("rec-")) {
            val X = Analysis.recSeries(rec(fx["r"] as Map<String, Any?>))
            if (fx["series"] == null && fx.containsKey("series")) assertNull("$name series", X)
            val max = fx["max"] as Double; val stand = fx["stand"] as Double?
            val TL = X?.let { Analysis.timeline(it) }
            close("$name timeline", fx["timeline"], TL?.map(::point))
            if (!fx.containsKey("series")) continue
            close("$name series", fx["series"], X?.let {
                val every = if (it.n > 600) 7 else 1
                fun <T> pick(l: List<T>) = l.filterIndexed { i, _ -> i % every == 0 }
                o("every" to n(every), "raw" to pick(it.raw), "E" to pick(it.E.toList()), "rr" to pick(it.rr), "T" to pick(it.T.toList()),
                    "fix" to pick(it.fix.map(::n)), "src" to pick(it.src.map(::n)), "inc" to pick(it.inc.map { b -> if (b) 1.0 else 0.0 }),
                    "runs" to spans(it.runs), "gaps" to it.gaps.map { g -> listOf(g.first, g.second) }, "dur" to it.dur, "n" to n(it.n))
            })
            close("$name whole", fx["whole"], X?.let { result(Analysis.analyse(it)) })
            close("$name plain", fx["plain"], X?.let { result(Analysis.analyse(it, 0, it.n, false)) })
            close("$name win", fx["win"], X?.let { val (a, b) = Analysis.idxAt(it, 30.0, 150.0); result(Analysis.analyse(it, a, b)) })
            close("$name part", fx["part"], X?.let { result(Analysis.analyse(it, 3, 9)) })
            close("$name idx", fx["idx"], X?.let { listOf(Analysis.idxAt(it, 0.0, 60.0), Analysis.idxAt(it, 59.5, 61.0), Analysis.idxAt(it, it.dur - 10, it.dur + 5)).let(::spans) })
            close("$name lowerBound", fx["lb"], X?.let { listOf(0.0, 100.0, 1e9).map { v -> n(Analysis.lowerBound(it.T, v)) } })
            close("$name perMinute", fx["perMinute"], X?.let { Analysis.perMinute(it).map { m ->
                o("m" to n(m.m), "a" to n(m.a), "b" to n(m.b), "n" to n(m.n), "out" to n(m.out), "hr" to m.hr, "minHr" to m.minHr, "maxHr" to m.maxHr,
                    "rmssd" to m.rmssd, "sdnn" to m.sdnn, "pnn50" to m.pnn50, "q" to m.q?.toDouble())
            } })
            close("$name quiet timeline", fx["quiet"], X?.let { Analysis.timeline(it, 10.0, 30.0, a1 = false, br = false).map(::point) })
            close("$name load", fx["load"], X?.let { Analysis.hrLoad(it, max).let { l -> o("z" to l.z, "trimp" to l.trimp) } })
            close("$name 30:15", fx["r3015"], if (X != null && stand != null) (listOf(-3, 0, 2, 3, 4, 5, 6, 7, 8, 10).map { Analysis.ratio3015(X, stand + it) } + Analysis.ratio3015(X, X.dur - 5)).map { r ->
                r?.let { o("r" to it.r, "short" to it.short, "long" to it.long) } } else null)
            close("$name chopped runs", fx["chop"], if (X != null && X.n >= 16) listOf(listOf(0 to 2, 3 to 5, 6 to 8, 9 to 11, 12 to 13, 14 to 15), listOf(0 to 6, 7 to 13))
                .map { Analysis.statsRuns(X.rr, it)?.let(::runStats) } else null)
            close("$name 245 s", fx["w245"], X?.let { val (a, b) = Analysis.idxAt(it, 0.0, 245.0); result(Analysis.analyse(it, a, b, false)) })
            close("$name dfa", fx["dfa"], if (X != null && X.n >= 70) listOf(Analysis.dfaAlpha(X.rr.subList(0, 70), 4, 16), Analysis.dfaAlpha(X.rr.subList(0, 63), 4, 15),
                Analysis.dfaAlpha(X.rr.subList(0, 59), 4, 14)) else null)
            close("$name a1 crossings", fx["cross"], TL?.let { listOf(cross(Analysis.a1Cross(it, 0.75)), cross(Analysis.a1Cross(it, 0.5))) })
        }
    }

    @Test fun recCases() {
        for ((name, fx) in fixtures("reccases-")) {
            val a1 = fx["a1"] as Map<String, Any?>
            close("$name a1Cross", a1["expect"], (a1["cases"] as List<List<Any?>>).map { (_, pts, level) ->
                cross(Analysis.a1Cross((pts as List<Map<String, Any?>>).map { Analysis.Point(0.0, it["hr"] as Double?, null, null, it["a1"] as Double?, null) }, level as Double))
            })
            val own = fx["own"] as Map<String, Any?>
            close("$name ownRef", own["expect"], (own["cases"] as List<List<Any?>>).map { (v, h) ->
                val r = Analysis.ownRef(v as Double?, h as List<Any?>?)
                if (r.word == null) o("n" to n(r.n))
                else o("n" to n(r.n), "m" to r.m, "s" to r.s, "swc" to r.swc, "z" to r.z, "lo" to r.lo, "hi" to r.hi, "word" to r.word, "cv" to r.cv)
            })
            close("$name norms", fx["norms"], Analysis.NORMS.mapValues { listOf(it.value.first, it.value.second) })
        }
    }

    // ---------- strap reading (rec.js read side, strap-read.js, strap-trends.js) ----------
    private fun own(r: Analysis.Own) = if (r.word == null) o("n" to n(r.n))
        else o("n" to n(r.n), "m" to r.m, "s" to r.s, "swc" to r.swc, "z" to r.z, "lo" to r.lo, "hi" to r.hi, "word" to r.word, "cv" to r.cv)
    private fun take(t: Strap.Take?) = t?.let { o("tone" to it.tone, "head" to it.head, "why" to it.why, "act" to it.act) }
    private fun dir(d: Strap.Dir) = if (d.m == null) o("n" to n(d.n)) else o("n" to n(d.n), "m" to d.m, "lo" to d.lo, "hi" to d.hi, "clear" to d.clear)
    private fun pts(l: List<Pair<String, Double>>) = l.map { listOf(it.first, it.second) }
    private fun pair(p: Strap.CalPair) = linkedMapOf<String, Any?>("k" to p.k).apply { if (p.t != null) put("t", p.t); put("w", p.w); put("s", p.s); if (p.src != null) put("src", p.src); if (p.n != null) put("n", p.n) }
    private fun agreeOf(a: Model.Agree) = linkedMapOf<String, Any?>("n" to n(a.n)).apply { a.bias?.let { put("bias", it) }; a.sd?.let { put("sd", it) }; a.lo?.let { put("lo", it) }; a.hi?.let { put("hi", it) }; a.mape?.let { put("mape", it) } }

    @Test fun strap() {
        for ((name, fx) in fixtures("strap-")) {
            val today = fx["today"] as String; val now = (fx["now"] as Double).toLong()
            val M = Model(Store.sanitize(fx["state"]), today, java.time.LocalDate.parse(today).atTime(12, 0).toInstant(java.time.ZoneOffset.UTC).toEpochMilli(), 720)
            val recs = fx["recs"] as List<Map<String, Any?>>
            val St = Strap(M, recs, java.time.ZoneOffset.UTC)
            val e = fx["expect"] as Map<String, Any?>
            same("$name clean", e["clean"], (fx["bad"] as List<Any?>).map { Strap.cleanRec(it, now) })
            same("$name kept", recs, recs.map { Strap.cleanRec(it, now) })
            close("$name people", e["people"], listOf("me", "pasha1", "pravi22", "pgone99").map { w -> listOf(w, St.personName(w), St.personName(w, "Me"), St.personAge(w), St.hrMaxOf(w)) })
            same("$name lists", e["lists"], listOf(St.recList(), St.recList("me"), St.recList(kind = "morning"), St.recList("pasha1", "cardio")).map { l -> l.map { it["id"] } })
            close("$name each", e["each"], St.recList().map { r ->
                val R = St.recRead(r)!!
                o("id" to r["id"], "peers" to St.recPeers(r).map { it["id"] }, "peers20" to St.recPeers(r, 20).map { it["id"] }, "edited" to St.recEdited(r), "title" to St.recTitle(r),
                    "dur" to R.dur, "q" to R.A?.q?.toDouble(), "take" to take(St.takeaway(r, R)))
            })
            close("$name latest", e["latest"], listOf("me", "pasha1", "pravi22").map { w -> St.latestData(w)?.let { L ->
                val W = St.latestWord(L)
                o("r" to L.r?.get("id"), "day" to L.day, "title" to L.title, "when" to L.whenMs, "rmssd" to L.rmssd, "ln" to L.ln, "hr" to L.hr, "ref" to own(L.ref), "hrRef" to own(L.hrRef),
                    "prev" to (if (L.prevRmssd == null && L.prevHr == null) null else o("rmssd" to L.prevRmssd, "hr" to L.prevHr)), "n" to n(L.n), "word" to listOf(W.head, W.tone, W.act))
            } })
            val H = St.hrvTrend()
            close("$name hrv", e["hrv"], if (H.got < 7) o("got" to n(H.got)) else o("got" to n(H.got), "lo" to H.lo, "hi" to H.hi, "roll" to H.roll, "cvs" to H.cvs, "dots" to H.dots,
                "last7" to n(H.last7), "wk" to H.wk, "cvNow" to H.cvNow, "cvUsual" to H.cvUsual, "where" to H.where, "T" to H.take?.let { listOf(it.tone, it.head, it.why[0], it.act) }))
            val C = St.cardioTrend()
            close("$name cardio", e["cardio"], o("since" to C.since, "vt" to pts(C.vt), "mid" to C.mid, "hrr" to pts(C.hrr), "vtDir" to dir(C.vtDir), "hrrDir" to dir(C.hrrDir)))
            val P = St.calPairs
            close("$name pairs", e["pairs"], o("rest" to P.rest.map(::pair), "ex" to P.ex.map(::pair), "same" to P.same.map(::pair)))
            val K = St.calState
            close("$name cal", e["cal"], o("lastEx" to K.lastEx, "lastRest" to K.lastRest, "age" to K.age?.toDouble(),
                "drift" to K.drift?.let { o("off" to it.off, "lim" to it.lim, "meanLim" to it.meanLim, "beyond" to n(it.beyond), "out" to it.out) }, "due" to K.due))
            close("$name bands", e["bands"], St.calBands.map { b -> linkedMapOf<String, Any?>("id" to b.id, "label" to b.label).apply { if (b.pct != null) put("pct", b.pct)
                put("range", b.range); put("n", n(b.n)); put("sessions", n(b.sessions)); put("A", agreeOf(b.A)); put("enough", b.enough); put("verdict", b.verdict); put("blo", b.blo); put("bhi", b.bhi) } })
            same("$name nudge", e["nudge"], St.calNudge())
            same("$name minutes", e["minutes"], listOf(emptyList(), List(11) { 100.0 }, List(12) { 100.0 } + List(3) { 0.0 } + List(9) { 120.0 } + listOf(1.0, 2.0)).map { Strap.strapMinutes(it) })
        }
    }

    // ---------- timeline.js ----------
    private fun ev(e: Timeline.Ev): Map<String, Any?> = linkedMapOf<String, Any?>("kind" to e.kind, "t" to e.t).apply {
        fun opt(k: String, v: Any?) { if (v != null) put(k, v) }
        when (e.kind) {
            "night" -> { put("end", e.end); put("h", e.h); put("seg", e.seg) }
            "check" -> { put("rmssd", e.rmssd); put("hr", e.hr) }
            "meal" -> { put("m", e.m); put("kcal", e.kcal); put("p", e.p); put("n", n(e.n!!)); put("names", e.names); put("approx", e.approx) }
            "lift" -> { put("end", e.end); opt("day", e.day); put("sets", n(e.sets!!)); put("approx", e.approx) }
            "workout" -> { put("end", e.end); put("k", e.k); put("kcal", e.kcal) }
            "cardio" -> { put("end", e.end); put("ck", e.ck); put("avg", e.avg); put("max", e.max) }
            "lab" -> { put("end", e.end); opt("lk", e.lk) }
        }
    }
    private fun read(r: Timeline.Read) = o("t" to r.t, "hr" to r.hr?.let { o("t" to it.t, "v" to it.v) }, "steps" to r.steps?.let { o("t" to it.t, "v" to it.v) },
        "on" to r.on.map(::ev), "kcal" to r.kcal, "p" to r.p, "meals" to n(r.meals))
    private fun line(l: Timeline.Companion.Line?) = l?.let { o("t" to it.t, "v" to it.v) }
    private fun tlDay(D: Timeline.Day) = o("k" to D.k, "t0" to D.t0, "t1" to D.t1, "hours" to n(D.hours), "a" to D.a, "b" to D.b, "wake" to D.wake, "bed" to D.bed,
        "ev" to D.ev.map(::ev), "untimed" to D.untimed.map { u -> linkedMapOf<String, Any?>("kind" to u.kind).apply { when (u.kind) { "lift" -> { if (u.day != null) put("day", u.day) }; "tag" -> put("tag", u.tag); else -> put("v", u.v) } } },
        "hr" to line(D.hr), "steps" to D.steps?.map { o("t" to it.t, "v" to it.v) },
        "insight" to D.insight?.let { o("kind" to it.kind, "t" to it.t, "end" to it.end, "text" to it.text, "usual" to it.usual) })

    @Test fun timeline() {
        for ((name, fx) in fixtures("timeline-")) {
            val today = fx["today"] as String; val zone = java.time.ZoneId.of(fx["zone"] as String)
            val M = Model(Store.sanitize(fx["state"]), today, (fx["now"] as Double).toLong(), 720)
            val TL = Timeline(M, zone)
            val e = fx["expect"] as Map<String, Any?>
            val back = { i: Int -> Days.shift(today, -i) }
            val ks = (if (name.contains("edges")) (0..9).toList() else listOf(0, 1, 2, 3, 5, 9, 16, 17, 18, 25)).map(back) + when (today) { "2026-03-30" -> listOf("2026-03-29"); "2026-10-25", "2026-10-26" -> listOf("2026-10-25"); else -> emptyList() }
            close("$name at", e["at"], (ks.take(4) + ks.takeLast(1)).map { k -> listOf(-90.0, 0.0, 59.6, 62.5, 1439.0, 1500.0, 2000.0).map { TL.at(k, it) } })
            close("$name bounds", e["bounds"], ks.map { TL.bounds(it).let { B -> o("t0" to B.t0, "t1" to B.t1, "hours" to n(B.hours)) } })
            close("$name mealAt", e["mealAt"], Timeline.MEALS.map { TL.mealAt(it, today) })
            val days = e["days"] as List<Any?>
            for ((i, k) in ks.withIndex()) {
                val D = TL.day(k); val L = TL.day(k, true)
                if (D == null) { assertNull("$name $k", days[i]); continue }
                val xs = listOfNotNull(D.a, D.a + 1, D.wake, D.a + 3 * 36e5 + 1234, D.a + 7.5 * 36e5, D.b - 36e5, D.b)
                close("$name $k", days[i], o("D" to tlDay(D), "rawN" to n(D.raw.t.size), "raw" to (if (k == back(3)) line(D.raw) else null), "lite" to tlDay(L!!),
                    "reads" to xs.map { read(TL.read(D, it)) },
                    "snaps" to xs.map { x -> TL.snap(D, x, 20 * 60000.0)?.let { o("t" to it.t, "e" to ev(it.e)) } },
                    "gap" to TL.proteinGap(D)?.let { o("len" to it.len, "t" to it.t) }, "still" to TL.still(D)?.let { o("t" to it.t, "last" to it.last, "n" to n(it.n)) },
                    "at" to D.ev.take(4).map { read(TL.read(D, it.t)) },
                    "near" to D.raw.t.take(3).flatMap { t -> listOf(t - 6e5, t + 6e5, t + 6e5 + 1).map { x -> TL.hrAt(D, x)?.let { o("t" to it.t, "v" to it.v) } } }))
            }
            close("$name down", e["down"], listOf(100000 to 300, 500 to 300, 600 to 300, 601 to 300, 700 to 5, 9 to 2).map { (N, k) ->
                val t = List(N) { i -> i * 1000.0 + (if (i % 3 == 0) 0 else 500) }
                val v = List(N) { i -> if (i == 54321) 222.0 else if (i == 7) 1.0 else 60.0 + i % 13 + (if (i % 7 == 0) 5 else 0) }
                val D = Timeline.down(t, v, k)
                listOf(n(D.t.size), D.t.take(40), D.v.take(40), D.t.takeLast(20), D.v.takeLast(20), D.v.sum(), D.t.sum())
            })
            same("$name find", e["find"], listOf(listOf(1.0, 2.0, 2.0, 3.0), emptyList(), listOf(5.0)).flatMap { a -> (0..6).map { x -> n(Timeline.find(a, x.toDouble())) } })
            same("$name words", e["words"], listOf(Timeline.dur(0.0), Timeline.dur(59 * 6e4), Timeline.dur(4 * 36e5 + 5 * 6e4), Timeline.dur(10 * 36e5), listOf(0, 7, 14, 20, 21).map(Timeline::sure)))
        }
    }

    @Test fun words() {
        val e = fixtures("words-")[0].second["expect"] as Map<String, Any?>
        same("words checks", e["checks"], listOf(listOf(5, 0, 0, 0), listOf(5, 0, 0, 2), listOf(3, 1, 0, 0), listOf(3, 0, 2, 1), listOf(0, 1, 1, 0), listOf(4, 2, 1, 3))
            .map { (ok, bad, look, na) -> listOf(Words.checksLine(ok, bad, look, na), Words.checksLine(ok, bad, look, na, true)) })
        same("words bmi", e["bmi"], listOf(17.0, 18.49, 18.5, 22.99, 23.0, 24.99, 25.0, 31.26).map { listOf(Words.bmiLabel(it), Words.bmiNote(it)) })
        same("words upper", e["upper"], listOf("", "a", "your usual", "Ready").map(Words::upper1))
    }
}
