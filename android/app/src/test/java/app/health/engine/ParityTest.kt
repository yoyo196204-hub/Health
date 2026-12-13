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
}
