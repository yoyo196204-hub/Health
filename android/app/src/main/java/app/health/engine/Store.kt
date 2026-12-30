package app.health.engine

// The stored state, cleaned on every load and import: a port of store.js sanitize() and its clean*() helpers, with
// sane.js hold(). Whatever is on disk (a damaged file, an import from another app, a hostile backup) comes out as a
// state every reader can trust: only known keys, only numbers in range, only known ids, sizes bounded. A value that is
// possible to store but not plausible for a body is moved, as it was, into `held` (Data checks), never dropped.
// test/parity.js writes what the web engine's sanitize() makes of each state in src/test/resources/parity (store-*),
// and ParityTest.kt requires the same here, figure for figure.
//
// The state is kept as plain JSON values (maps, lists, Double, String, Boolean, null), the same shape as on disk, so
// it can be written back unchanged and compared with the web engine's directly.

typealias J = Map<String, Any?>
typealias MJ = LinkedHashMap<String, Any?>

/** The phone's own step counter, under whichever made-up id Health Connect gave it (store.js srcKey). */
const val THIS_PHONE = "This phone"
private val PHONE_ID = Regex("J[0-9a-f]{32}")
fun srcKey(x: String) = if (x == "Android" || PHONE_ID.matches(x)) THIS_PHONE else x

@Suppress("UNCHECKED_CAST")
object Store {
    private val DATE = Regex("\\d{4}-\\d{2}-\\d{2}")
    private val MS13 = Regex("\\d{13}")
    private val BAD = setOf("__proto__", "constructor", "prototype")
    private val R get() = Ref.get

    // ---------- the JSON values, read the way the web engine reads them ----------

    /** JavaScript's Number(v) for what JSON can hold: a number, or a string in number syntax; anything else, NaN (null). */
    internal fun jsNumber(v: Any?): Double? = when (v) {
        is Double -> v
        is String -> {
            val t = jsTrim(v)
            when {
                t.isEmpty() -> 0.0
                t == "Infinity" || t == "+Infinity" -> Double.POSITIVE_INFINITY
                t == "-Infinity" -> Double.NEGATIVE_INFINITY
                Regex("0[xX][0-9a-fA-F]+").matches(t) -> t.substring(2).toBigInteger(16).toDouble()
                Regex("0[oO][0-7]+").matches(t) -> t.substring(2).toBigInteger(8).toDouble()
                Regex("0[bB][01]+").matches(t) -> t.substring(2).toBigInteger(2).toDouble()
                Regex("[+-]?(\\d+\\.?\\d*|\\.\\d+)([eE][+-]?\\d+)?").matches(t) -> t.toDouble()
                else -> null
            }
        }
        else -> null
    }
    // String.prototype.trim: white space and line terminators as JavaScript has them.
    private const val WS = "\t\n\u000B\u000C\r                  　﻿"
    internal fun jsTrim(s: String): String = s.trim { it in WS }

    /** store.js num(): a finite number within [lo, hi], or null. Strings in number syntax count; booleans, objects and '' do not. */
    fun num(v: Any?, lo: Double, hi: Double): Double? {
        if (v == null || v == "" || v is Boolean || v is Map<*, *> || v is List<*>) return null
        val x = jsNumber(v) ?: return null
        return if (x.isFinite() && x >= lo && x <= hi) x else null
    }
    private fun num(v: Any?, b: List<Double>) = num(v, b[0], b[1])
    fun str(v: Any?, max: Int): String = if (v is String) v.take(max) else ""
    fun obj(v: Any?): J? = v as? J
    private fun isDay(v: Any?) = v is String && DATE.matches(v)
    /** Math.round: to the nearest whole number, halves up. */
    fun round(x: Double): Double = Math.round(x).toDouble()
    fun r1(x: Double): Double = round(x * 10) / 10
    private fun truthy(v: Any?) = when (v) { null -> false; is Boolean -> v; is Double -> v != 0.0 && !v.isNaN(); is String -> v.isNotEmpty(); else -> true }
    // Array.prototype.includes: the same value, with 0 and -0 the same.
    private fun includes(a: List<Any?>, v: Any?) = a.any { same(it, v) }
    private fun same(a: Any?, b: Any?) = a == b || (a is Double && b is Double && a + 0.0 == b + 0.0)

    /** dated(): the date-keyed entries of `o` (the newest `max`), each cleaned by fn; what fn turns into null is left out. */
    private fun dated(o: Any?, max: Int = 4000, fn: (Any?, String) -> Any?): MJ {
        val r = MJ()
        val m = obj(o) ?: return r
        for (k in m.keys.sorted().takeLast(max)) if (DATE.matches(k)) fn(m[k], k)?.let { r[k] = it }
        return r
    }
    private fun <T> list(a: Any?, max: Int, fn: (Any?) -> T?): List<T> = (a as? List<Any?>)?.take(max)?.mapNotNull(fn) ?: emptyList()
    private fun reading(v: Any?, @Suppress("UNUSED_PARAMETER") k: String = ""): Double? = num(v, 1e-3, 1e7)
    private fun mj(vararg p: Pair<String, Any?>) = MJ().apply { p.forEach { (k, v) -> put(k, v) } }

    // ---------- the parts ----------

    fun cleanTags(a: Any?): List<String>? {
        if (a !is List<*>) return null
        val t = R.dayTags.filter { a.contains(it) }
        return if (t.size > 1) t.filter { it != "none" } else if (t.isNotEmpty()) t else null
    }
    private fun knownId(set: Set<String>, id: Any?) = id is String && Regex("[a-z]{2,12}").matches(id) && id in set
    fun cleanExp(v: Any?): J? {
        val o = obj(v) ?: return null
        val n = num(o["n"], 7.0, 56.0)
        if (!knownId(R.expChanges, o["c"]) || !knownId(R.expOut, o["o"]) || n == null) return null
        val r = mj("c" to o["c"], "o" to o["o"], "n" to round(n))
        num(o["x"], -720.0, 30000.0)?.let { r["x"] = round(it) }
        if (isDay(o["end"])) r["end"] = o["end"]
        return r
    }
    fun cleanReview(v: Any?): J? {
        val o = obj(v) ?: return null
        if (num(o["at"], 1e12, 1e13) == null) return null
        fun line(x: Any?): J? {
            val m = obj(x) ?: return null
            val t = jsTrim(str(m["t"], 80)); if (t.isEmpty()) return null
            return mj("t" to t).apply { val ev = m["ev"]; if (ev is String && Regex("[a-zA-Z0-9]{1,16}").matches(ev)) put("ev", ev) }
        }
        val l = MJ()
        obj(o["l"])?.let { L -> for (k in listOf("food", "wt", "sl", "st", "hrv")) num(L[k], 0.0, 7.0)?.let { l[k] = round(it) } }
        return mj(
            "at" to round(jsNumber(o["at"])!!),
            "m" to ((o["m"] as? List<Any?>)?.take(4)?.map { jsTrim(str(it, 60)) }?.filter { it.isNotEmpty() } ?: emptyList()),
            "l" to l, "keep" to line(o["keep"]), "change" to line(o["change"]),
            "exp" to jsTrim(str(o["exp"], 120)).ifEmpty { null },
        )
    }

    fun cleanFood(e: Any?, logged: Boolean): J? {
        val o = obj(e) ?: return null
        val k = num(o["k"], 0.0, 5000.0); val id = str(o["id"], 40); val n = jsTrim(str(o["n"], 80))
        if (k == null || id.isEmpty() || n.isEmpty() || id in BAD) return null
        val f = mj("id" to id, "n" to n, "u" to str(o["u"], 40).ifEmpty { "1 serving" }, "k" to k,
            "p" to (num(o["p"], 0.0, 500.0) ?: 0.0), "fb" to (num(o["fb"], 0.0, 200.0) ?: 0.0), "cat" to str(o["cat"], 12))
        // Carbs and fat only as a pair: one without the other cannot give the day's split.
        val c = num(o["c"], 0.0, 1000.0); val ft = num(o["ft"], 0.0, 500.0)
        if (c != null && ft != null) { f["c"] = c; f["ft"] = ft }
        num(o["g"], 1.0, 5000.0)?.let { f["g"] = it }
        if (o["src"] in R.foodSrc) f["src"] = o["src"]
        val bc = o["bc"]; if (bc is String && Regex("\\d{8,14}").matches(bc)) f["bc"] = bc
        if (!logged) return f
        val q = num(o["q"], 0.01, 50.0) ?: return null
        num(o["t"], 1e12, 1e13)?.let { f["t"] = round(it) }
        f["q"] = q; f["m"] = if (o["m"] in R.meals) o["m"] else "lunch"
        return f
    }
    fun cleanPlate(x: Any?): J? {
        val o = obj(x) ?: return null
        val n = jsTrim(str(o["n"], 40)); val items = list(o["items"], 30) { cleanFood(it, true) }
        return if (n.isNotEmpty() && items.isNotEmpty()) mj("n" to n, "items" to items) else null
    }
    // An exercise: a library id, 'og:' and an openGym number, or 'x:' and a name the library does not know.
    fun liftId(name: Any?): String? {
        if (name !is String || name in BAD || name.isEmpty() || name.length > 64) return null
        if (name in R.exercises || Regex("x:.+", RegexOption.DOT_MATCHES_ALL).matches(name) || (Regex("og:\\d{1,6}").matches(name) && name.substring(3) in R.openGym)) return name
        return R.oldNames[name] ?: ("x:" + name.take(50))
    }
    fun cleanLift(v: Any?): J? {
        val o = obj(v) ?: return null
        val exIn = obj(o["ex"]) ?: return null
        val ex = MJ()
        for (name in exIn.keys.take(30)) {
            val id = liftId(name) ?: continue
            val a = exIn[name] as? List<Any?> ?: continue
            val sets = a.take(12).map { s -> if (s is List<*>) listOf(num(s.getOrNull(0), 0.0, 500.0), num(s.getOrNull(1), 0.0, 600.0)) else listOf(null, null) }
            if (sets.any { it[0] != null || it[1] != null }) ex[id] = (((ex[id] as? List<Any?>) ?: emptyList()) + sets).take(12)
        }
        if (ex.isEmpty()) return null   // an emptied session is not a session
        val prog = (o["prog"] as? String)?.takeIf { it in R.programs } ?: "hfb"
        val day = str(o["day"], 8); val days = R.programs[prog]!!
        val r = mj("prog" to prog, "day" to (if (day in days) day else days.first()), "ex" to ex)
        val sx = MJ()
        obj(o["sx"])?.let { S -> for (id in S.keys.take(30)) { val x = S[id]; if (ex.containsKey(id) && x is String && x in R.sx) sx[id] = x } }
        if (sx.isNotEmpty()) r["sx"] = sx
        val t0 = num(o["t0"], 1e12, 1e13); val t1 = num(o["t1"], 1e12, 1e13)
        if (t0 != null) r["t0"] = t0
        if (t1 != null && t0 != null && t1 >= t0) r["t1"] = t1
        if (o["src"] == "og") {
            r["src"] = "og"
            val ow = (o["ow"] as? List<Any?>)?.filter { it is String && it.isNotEmpty() && it.length <= 40 && it !in BAD }?.take(6) ?: emptyList()
            if (ow.isNotEmpty()) r["ow"] = ow
        }
        return r
    }
    fun cleanCardio(v: Any?): J? {
        val c = obj(v) ?: return null
        val dur = num(c["dur"], 1.0, 36000.0) ?: return null
        val t = num(c["t"], 1e12, 1e13); val kind = str(c["kind"], 12)
        val r = mj("dur" to dur)
        if (t != null) r["t"] = t
        if (kind in R.kinds) r["kind"] = kind
        if (same(c["m"], 1.0)) {
            val eff = if (c["eff"] == "vig") "vig" else "mod"
            r["m"] = 1.0; r["eff"] = eff
            r["z"] = listOf(0.0, if (eff == "mod") dur else 0.0, if (eff == "vig") dur else 0.0, 0.0)
            return r
        }
        val z = c["z"] as? List<Any?> ?: return null
        val avg = num(c["avg"], 30.0, 230.0); val max = num(c["max"], 30.0, 230.0)
        if (avg == null || max == null) return null
        r["avg"] = avg; r["max"] = max; r["z"] = (0..3).map { num(z.getOrNull(it), 0.0, 36000.0) ?: 0.0 }
        (c["tr"] as? List<Any?>)?.let { a -> val tr = a.take(1440).map { round(num(it, 30.0, 230.0) ?: 0.0) }; if (tr.any { it != 0.0 }) r["tr"] = tr }
        (c["a1"] as? List<Any?>)?.let { a ->
            val a1 = a.take(300).filter { x -> x is List<*> && num(x.getOrNull(0), 0.0, 36000.0) != null && num(x.getOrNull(1), 0.1, 2.5) != null && num(x.getOrNull(2), 30.0, 230.0) != null }
                .map { x -> x as List<Any?>; listOf(round(jsNumber(x[0])!!), round(jsNumber(x[1])!! * 1000) / 1000, round(jsNumber(x[2])!!)) }
            if (a1.isNotEmpty()) r["a1"] = a1
        }
        num(c["vt1"], 60.0, 220.0)?.let { r["vt1"] = round(it) }
        val hr0 = num(c["hr0"], 40.0, 230.0); val hrr = num(c["hrr"], -30.0, 120.0)
        if (hr0 != null && hrr != null) { r["hr0"] = round(hr0); r["hrr"] = round(hrr) }
        return r
    }
    private val HRVX = linkedMapOf("pnn" to listOf(0.0, 100.0), "sd1" to listOf(0.0, 400.0), "sd2" to listOf(0.0, 600.0), "hf" to listOf(0.0, 1e6), "lf" to listOf(0.0, 1e6), "br" to listOf(3.0, 40.0), "dur" to listOf(10.0, 1200.0))
    private fun hrvExtras(v: J, r: MJ): MJ { for ((k, b) in HRVX) num(v[k], b)?.let { r[k] = it }; return r }
    private const val RR_KEEP = 600; private const val RR_KEEP_LIVE = 4000
    private fun keepRR(a: Any?, max: Int): List<Double>? {
        val rr = (a as? List<Any?>)?.take(max)?.mapNotNull { num(it, 250.0, 2500.0) }?.map(::round) ?: emptyList()
        return if (rr.size >= 20) rr else null
    }
    private val POS = listOf("lying", "sitting", "standing")
    fun cleanHrv(v: Any?): J? {
        val o = obj(v) ?: return null
        if (num(o["rmssd"], 1.0, 300.0) == null || num(o["hr"], 25.0, 220.0) == null) return null
        val r = mj("rmssd" to jsNumber(o["rmssd"]), "hr" to jsNumber(o["hr"]))
        if (num(o["q"], 0.0, 100.0) != null) r["q"] = jsNumber(o["q"])
        if (num(o["sd"], 1.0, 400.0) != null) r["sd"] = jsNumber(o["sd"])
        if (num(o["t"], 1e12, 1e13) != null) r["t"] = jsNumber(o["t"])
        hrvExtras(o, r)
        if (o["pos"] in POS) r["pos"] = o["pos"]
        keepRR(o["rr"], RR_KEEP)?.let { r["rr"] = it }
        return r
    }
    private val LABN = linkedMapOf(
        "t" to listOf(1e12, 1e13), "dur" to listOf(10.0, 36000.0), "rate" to listOf(1.0, 30.0), "cyc" to listOf(0.0, 2000.0), "q" to listOf(0.0, 100.0),
        "hr" to listOf(25.0, 220.0), "rmssd" to listOf(1.0, 400.0), "sd" to listOf(1.0, 400.0), "rsa" to listOf(0.0, 120.0),
        "hr1" to listOf(25.0, 220.0), "hr2" to listOf(25.0, 220.0), "share" to listOf(0.0, 100.0), "best" to listOf(1.0, 30.0), "hrSup" to listOf(25.0, 220.0),
        "rmSup" to listOf(1.0, 400.0), "hrPeak" to listOf(25.0, 230.0), "hrStd" to listOf(25.0, 220.0), "rmStd" to listOf(1.0, 400.0), "a1" to listOf(0.1, 2.5), "fe" to listOf(1.0, 3.0),
    )
    fun cleanLab(v: Any?): J? {
        val o = obj(v) ?: return null
        val kind = o["kind"] as? String
        if (kind !in listOf("breathe", "rf", "ortho", "spot", "live") || num(o["t"], 1e12, 1e13) == null) return null
        val r = mj("kind" to kind)
        for ((k, b) in LABN) num(o[k], b)?.let { r[k] = it }
        if (kind == "breathe") { if (o["pat"] !in listOf("rf", "long", "sigh", "box", "sit")) return null; r["pat"] = o["pat"] }
        if (kind == "rf") {
            val seg = (o["seg"] as? List<Any?>)?.take(8)?.filter { it is List<*> && num(it.getOrNull(0), 1.0, 30.0) != null }
                ?.map { x -> x as List<Any?>; listOf(jsNumber(x[0]), num(x.getOrNull(1), 0.0, 120.0), num(x.getOrNull(2), 0.0, 1e7)) } ?: emptyList()
            if (seg.size < 3 || r["best"] == null) return null
            r["seg"] = seg
        }
        if (kind == "ortho" && (r["hrSup"] == null || r["hrStd"] == null || r["rmSup"] == null || r["rmStd"] == null)) return null
        if (kind == "spot") {
            if (r["rmssd"] == null || r["hr"] == null) return null
            hrvExtras(o, r)
            if (o["pos"] in POS) r["pos"] = o["pos"]
            keepRR(o["rr"], RR_KEEP)?.let { r["rr"] = it }
        }
        if (kind == "live") {
            if (r["rmssd"] == null || r["hr"] == null || r["dur"] == null) return null
            hrvExtras(o, r)
            keepRR(o["rr"], RR_KEEP_LIVE)?.let { r["rr"] = it }
            (o["ser"] as? List<Any?>)?.let { a ->
                val ser = a.take(720).filter { it is List<*> && num(it.getOrNull(0), 0.0, 36000.0) != null && num(it.getOrNull(1), 25.0, 230.0) != null }
                    .map { x -> x as List<Any?>; listOf(round(jsNumber(x[0])!!), round(jsNumber(x[1])!!), num(x.getOrNull(2), 1.0, 400.0)?.let { r1(it) }) }
                if (ser.isNotEmpty()) r["ser"] = ser
            }
            (o["seg"] as? List<Any?>)?.let { a ->
                val seg = a.take(16).filter { it is List<*> && it.getOrNull(0).let { t -> t is String && t in R.liveTags } && num(it.getOrNull(1), 0.0, 36000.0) != null && num(it.getOrNull(2), 1.0, 36000.0) != null }
                    .map { x -> x as List<Any?>; listOf(x[0], round(jsNumber(x[1])!!), round(jsNumber(x[2])!!), num(x.getOrNull(3), 25.0, 230.0), num(x.getOrNull(4), 1.0, 400.0), num(x.getOrNull(5), 3.0, 40.0), num(x.getOrNull(6), 0.0, 100.0), num(x.getOrNull(7), 0.1, 2.5)) }
                if (seg.isNotEmpty()) r["seg"] = seg
            }
        }
        return r
    }
    fun cleanSleepx(v: Any?): J? {
        val o = obj(v) ?: return null
        val r = mj("d" to (num(o["d"], 0.0, 1440.0) ?: 0.0), "l" to (num(o["l"], 0.0, 1440.0) ?: 0.0), "r" to (num(o["r"], 0.0, 1440.0) ?: 0.0),
            "w" to (num(o["w"], 0.0, 1440.0) ?: 0.0), "on" to num(o["on"], -720.0, 720.0))
        for ((k, lo, hi) in listOf(Triple("off", -720.0, 2160.0), Triple("bed", 0.0, 1440.0), Triple("nap", 0.0, 1440.0), Triple("hr", 25.0, 150.0), Triple("lo", 25.0, 150.0)))
            num(o[k], lo, hi)?.let { r[k] = it }
        (o["seg"] as? List<Any?>)?.let { a ->
            val seg = a.take(200).filter { it is List<*> && num(it.getOrNull(0), 0.0, 1440.0) != null && num(it.getOrNull(1), 1.0, 1440.0) != null && it.getOrNull(2).let { s -> s is Double && s in listOf(1.0, 2.0, 3.0, 4.0) } }
                .map { x -> x as List<Any?>; listOf(round(jsNumber(x[0])!!), round(jsNumber(x[1])!!), x[2] as Double + 0.0) }
            if (seg.isNotEmpty()) r["seg"] = seg
        }
        return r
    }
    private val WX = linkedMapOf(
        "sa" to listOf(1.0, 100000.0), "di" to listOf(0.0, 200000.0), "ak" to listOf(0.0, 10000.0), "tk" to listOf(0.0, 15000.0), "bf" to listOf(3.0, 70.0),
        "o2" to listOf(70.0, 100.0), "br" to listOf(4.0, 40.0), "vo" to listOf(10.0, 90.0), "hv" to listOf(1.0, 300.0), "wm" to listOf(0.0, 1440.0),
        "o2n" to listOf(70.0, 100.0), "o2c" to listOf(1.0, 5000.0), "o2l" to listOf(50.0, 100.0), "sk" to listOf(25.0, 42.0), "skd" to listOf(-5.0, 5.0),
        "skc" to listOf(1.0, 5000.0), "el" to listOf(0.0, 10000.0), "fl" to listOf(0.0, 1000.0), "bm" to listOf(0.0, 1440.0), "bt" to listOf(34.0, 43.0),
        "ss" to listOf(1.0, 100.0), "pai" to listOf(0.0, 1000.0), "pat" to listOf(0.0, 500.0),
    )
    private val FRESH_KINDS = listOf("steps", "distance", "active", "total", "sleep", "heart", "resting", "hrv", "weight", "bodyfat", "exercise", "spo2", "breathing", "vo2", "skin", "elevation", "floors", "cadence", "bodytemp")
    fun cleanFresh(v: Any?): J? {
        val o = obj(v) ?: return null
        val read = num(o["read"], 1e12, 1e13) ?: return null
        val k = MJ()
        val src = obj(o["k"]) ?: o
        for (name in FRESH_KINDS) {
            val x = obj(src[name]) ?: continue
            val w = num(x["w"], 1e12, 1e13); val e = num(x["e"], 1e12, 1e13)
            if (w != null || e != null) k[name] = mj("w" to w, "e" to e, "src" to str(x["src"], 30).ifEmpty { null })
        }
        return mj("read" to read, "watch" to str(o["watch"], 30).ifEmpty { null },
            "apps" to ((o["apps"] as? List<Any?>)?.take(12)?.map { str(it, 30) }?.filter { it.isNotEmpty() } ?: emptyList<String>()),
            "k" to k, "err" to ((o["err"] as? List<Any?>)?.take(8)?.map { str(it, 160) }?.filter { it.isNotEmpty() } ?: emptyList<String>()))
    }
    fun cleanScr(v: Any?): J? {
        val o = obj(v) ?: return null
        val b = o["b"] as? List<Any?> ?: return null
        if (b.size != 32) return null
        val a = MJ()
        obj(o["a"])?.let { A -> for (n in A.keys.take(5)) { val m = num(A[n], 0.0, 480.0); val nm = jsTrim(str(n, 30)); if (m != null && nm.isNotEmpty()) a[nm] = round(m) } }
        return mj("b" to b.map { round(num(it, 0.0, 15.0) ?: 0.0) }, "a" to a)
    }
    fun cleanWx(v: Any?): J? {
        val o = obj(v) ?: return null
        val r = MJ()
        for ((k, b) in WX) num(o[k], b)?.let { r[k] = it }
        if (o["rp"] == true) r["rp"] = true   // resting HR was estimated from the day's lowest readings
        return r.ifEmpty { null }
    }
    fun cleanEx(v: Any?): J? {
        val e = obj(v) ?: return null
        val s = num(e["s"], 1e12, 1e13); val en = num(e["e"], 1e12, 1e13)
        if (s == null || en == null || en <= s || en - s > 864e5) return null
        val h = (e["h"] as? List<Any?>)?.take(240)?.mapNotNull { x -> if (x is List<*>) listOf(num(x.getOrNull(0), 30.0, 230.0), num(x.getOrNull(1), 0.0, 86400.0)) else null }
            ?.filter { it[0] != null && it[1] != null } ?: emptyList()
        val r = mj("s" to s, "e" to en, "k" to str(e["k"], 24).ifEmpty { "Workout" }, "src" to str(e["src"], 30), "h" to h, "kcal" to num(e["kcal"], 0.0, 5000.0))
        if (e["og"] == true) { r["og"] = true; val ti = jsTrim(str(e["ti"], 60)); if (ti.isNotEmpty()) r["ti"] = ti }
        return r
    }
    fun cleanSettings(v: Any?): J {
        val o = obj(v) ?: emptyMap()
        val r = MJ()
        for ((k, s) in R.settings) r[k] = if (includes(s.allowed, o[k])) o[k].let { if (it is Double) it + 0.0 else it } else s.def
        r["stepSrc"] = jsTrim(str(o["stepSrc"], 40)).ifEmpty { "auto" }
        r["stepFixed"] = if (num(o["stepFixed"], 1000.0, 30000.0) != null) round(jsNumber(o["stepFixed"])!! / 100) * 100 else null
        return r
    }
    private val GONE = listOf("steps", "sleep", "rhr", "weights", "wx", "sleepx", "hrd", "sth", "ex")
    fun gone(v: Any?): J {
        val r = MJ()
        for (s in GONE) {
            val m = MJ(); r[s] = m
            val o = obj(v)?.let { obj(it[s]) } ?: continue
            for (k in o.keys.toList().takeLast(2000)) if ((if (s == "ex") MS13.matches(k) else DATE.matches(k)) && same(o[k], 1.0)) m[k] = 1.0
        }
        return r
    }
    private val PERSON_ID = Regex("p[a-z0-9]{4,12}")
    fun cleanPerson(v: Any?): J? {
        val p = obj(v) ?: return null
        val id = p["id"] as? String ?: return null
        if (!PERSON_ID.matches(id)) return null
        val n = jsTrim(str(p["n"], 30)); if (n.isEmpty()) return null
        val r = mj("id" to id, "n" to n)
        if (p["sex"] == "m" || p["sex"] == "f") r["sex"] = p["sex"]
        num(p["by"], 1900.0, 2030.0)?.let { r["by"] = round(it) }
        jsTrim(str(p["note"], 300)).takeIf { it.isNotEmpty() }?.let { r["note"] = it }
        return r
    }
    private fun cleanHeld(v: Any?): J = MJ().apply {
        for (s in R.held) {
            val o = obj(v)?.get(s)
            put(s, when (s) {
                "hrv" -> dated(o) { x, _ -> cleanHrv(x) }
                "food" -> dated(o) { a, _ -> list(a, 80) { cleanFood(it, true) }.ifEmpty { null } }
                else -> dated(o) { x, _ -> reading(x) }
            })
        }
    }
    private fun cleanOk(v: Any?): J = MJ().apply {
        for (s in R.held) put(s, dated(obj(v)?.get(s)) { x, _ -> if (s == "food") (if (same(x, 1.0) || same(x, 2.0)) (x as Double) + 0.0 else null) else reading(x) })
    }

    // ---------- the whole state ----------

    /** store.js sanitize(): any value in, a clean state out, with implausible readings moved to held (sane.js hold). */
    fun sanitize(raw: Any?): MJ {
        val rw = obj(raw) ?: emptyMap()
        val p = obj(rw["profile"]) ?: emptyMap(); val meta = obj(rw["meta"]) ?: emptyMap()
        val freq = MJ()
        for (m in R.meals) {
            val f = MJ(); freq[m] = f
            val src = obj(rw["freq"])?.let { obj(it[m]) } ?: continue
            for (id in src.keys.take(400)) if (id !in BAD && id.length <= 40) num(src[id], 1.0, 1e6)?.takeIf { it != 0.0 }?.let { f[id] = it }
        }
        val manual = MJ()
        for (s in R.manual) manual[s] = dated(obj(rw["manual"])?.get(s)) { v, _ -> if (same(v, 1.0) || v == true) 1.0 else null }
        val pairs = MJ()
        obj(rw["pairs"])?.let { P ->
            for (t in P.keys.toList().takeLast(400)) {
                val v = obj(P[t])
                if (MS13.matches(t) && v != null && num(v["a"], 30.0, 230.0) != null && num(v["n"], 1.0, 1e6) != null) pairs[t] = mj("a" to jsNumber(v["a"]), "n" to jsNumber(v["n"]))
            }
        }
        val calr = MJ()
        obj(rw["calr"])?.let { C ->
            for (t in C.keys.toList().takeLast(200)) {
                val v = obj(C[t]); val s = v?.let { num(it["s"], 30.0, 200.0) }
                if (!MS13.matches(t) || s == null) continue
                val x = mj("s" to round(s * 10) / 10, "d" to (num(v["d"], 60.0, 600.0) ?: 180.0), "q" to num(v["q"], 0.0, 100.0))
                val w = num(v["w"], 30.0, 200.0); val h = obj(v["h"]); val ha = h?.let { num(it["a"], 30.0, 200.0) }; val hn = h?.let { num(it["n"], 1.0, 1e5) }
                if (w != null) x["w"] = round(w)
                if (ha != null && hn != null) x["h"] = mj("a" to round(ha * 10) / 10, "n" to round(hn))
                else num(v["hn"], 0.0, 2.0)?.let { x["hn"] = round(it) }
                calr[t] = x
            }
        }
        val wmin = MJ()
        obj(rw["wmin"])?.let { W ->
            for (t in W.keys.toList().takeLast(300)) {
                val a = W[t] as? List<Any?> ?: continue
                if (MS13.matches(t) && a.isNotEmpty() && a.size <= 600) { val m = a.map { num(it, 30.0, 230.0) }; if (m.any { it != null }) wmin[t] = m.map { it?.let { x -> round(x * 10) / 10 } } }
            }
        }
        val h9 = obj(meta["h9"]); val tg = obj(meta["tgt"])
        fun ids(o: Any?): MJ { val r = MJ(); obj(o)?.let { m -> for (id in m.keys.take(60)) if (id in R.exercises && isDay(m[id])) r[id] = m[id] }; return r }
        val me = R.me
        val st = mj(
            "v" to R.version,
            "profile" to mj(
                "sex" to (if (p["sex"] == "f" || p["sex"] == "m") p["sex"] else me["sex"]), "dob" to (if (isDay(p["dob"])) p["dob"] else me["dob"]),
                "h" to (num(p["h"], 120.0, 230.0) ?: me["h"]), "w0" to (num(p["w0"], 30.0, 250.0) ?: me["w0"]), "waist0" to (num(p["waist0"], 40.0, 200.0) ?: me["waist0"]),
                "days" to (num(p["days"], 2.0, 6.0) ?: me["days"]), "equip" to (if (p["equip"] == "home" || p["equip"] == "gym") p["equip"] else me["equip"]),
                "shoulder" to (p["shoulder"] as? Boolean ?: me["shoulder"]),
            ),
            "settings" to cleanSettings(rw["settings"]),
            "weights" to dated(rw["weights"], fn = ::reading), "waist" to dated(rw["waist"], fn = ::reading),
            "steps" to dated(rw["steps"], fn = ::reading), "sleep" to dated(rw["sleep"], fn = ::reading),
            "rhr" to dated(rw["rhr"], fn = ::reading), "sleepx" to dated(rw["sleepx"]) { v, _ -> cleanSleepx(v) }, "manual" to manual,
            "wx" to dated(rw["wx"]) { v, _ -> cleanWx(v) },
            "scr" to dated(rw["scr"], 366) { v, _ -> cleanScr(v) },
            "ex" to dated(rw["ex"]) { a, _ -> list(a, 20, ::cleanEx).ifEmpty { null } },
            "food" to dated(rw["food"]) { a, _ -> list(a, 80) { cleanFood(it, true) }.ifEmpty { null } },
            "full" to dated(rw["full"]) { v, _ -> v as? Boolean },
            "skip" to dated(rw["skip"]) { v, _ -> (v as? List<Any?>)?.filter { it in R.mainMeals }?.distinct()?.ifEmpty { null } },
            "lifts" to dated(rw["lifts"]) { v, _ -> cleanLift(v) }, "prehab" to dated(rw["prehab"]) { v, _ -> if (v == true) true else null },
            "swaps" to dated(rw["swaps"], 30) { v, _ ->
                val r = MJ(); obj(v)?.let { m -> for (a in m.keys.take(12)) { val b = m[a]; if (a in R.exercises && b is String && b in R.exercises) r[a] = b } }; r.ifEmpty { null }
            },
            "cleared" to ids(rw["cleared"]),
            "hrv" to dated(rw["hrv"]) { v, _ -> cleanHrv(v) },
            "tags" to dated(rw["tags"]) { v, _ -> cleanTags(v) },
            "exps" to dated(rw["exps"], 200) { v, _ -> cleanExp(v) }, "reviews" to dated(rw["reviews"], 520) { v, _ -> cleanReview(v) },
            "lab" to dated(rw["lab"]) { a, _ -> list(a, 30, ::cleanLab).ifEmpty { null } },
            "hrd" to dated(rw["hrd"], 366) { a, _ -> (a as? List<Any?>)?.takeIf { it.size == 288 }?.map { round(num(it, 25.0, 230.0) ?: 0.0) } },
            "sth" to dated(rw["sth"], 366) { a, _ -> (a as? List<Any?>)?.takeIf { l -> l.size == 24 && l.any { num(it, 1.0, 30000.0) != null } }?.map { round(num(it, 0.0, 30000.0) ?: 0.0) } },
            "gone" to gone(rw["gone"]),
            "cardio" to dated(rw["cardio"]) { a, _ -> list(a, 10, ::cleanCardio).ifEmpty { null } },
            "pairs" to pairs, "calr" to calr, "wmin" to wmin,
            "stb" to dated(rw["stb"]) { v, _ ->
                val m = obj(v) ?: return@dated null
                val r = MJ(); for (a in m.keys.take(8)) { val n = num(m[a], 1.0, 1e6); val nm = srcKey(jsTrim(str(a, 40))); if (n != null && nm.isNotEmpty()) r[nm] = maxOf(r[nm] as? Double ?: 0.0, round(n)) }; r.ifEmpty { null }
            },
            "custom" to list(rw["custom"], 300) { cleanFood(it, false) }, "freq" to freq,
            "plates" to list(rw["plates"], 40, ::cleanPlate),
            "people" to list(rw["people"], 40, ::cleanPerson),
            "meta" to cleanMeta(meta, h9, tg),
            "held" to cleanHeld(rw["held"]), "ok" to cleanOk(rw["ok"]),
        )
        hold(st)
        return st
    }

    private fun cleanMeta(meta: J, h9: J?, tg: J?): MJ {
        fun day(v: Any?) = if (isDay(v)) v else null
        val bkv = obj(meta["bkv"])?.takeIf { num(it["at"], 1e12, 1e13) != null }
        val tn = obj(meta["tnote"]); val sp = obj(meta["stp"]); val bk = obj(meta["back"]); val og = obj(meta["og"]); val rf = obj(meta["rf"]); val op = obj(meta["ogplan"])
        return mj(
            "exported" to day(meta["exported"]), "watch" to day(meta["watch"]),
            "sync" to num(meta["sync"], 1e12, 1e13), "fresh" to cleanFresh(meta["fresh"]), "backup" to day(meta["backup"]),
            "bkv" to bkv?.let { mj("at" to jsNumber(it["at"]), "ok" to (it["ok"] == true), "where" to str(it["where"], 60), "sum" to str(it["sum"], 24)) },
            "h9" to h9?.takeIf { str(it["id"], 64).isNotEmpty() }?.let { h -> mj("id" to str(h["id"], 64), "name" to str(h["name"], 40)).apply { num(h["t"], 1e12, 1e13)?.takeIf { it != 0.0 }?.let { put("t", it) } } },
            "tgt" to tg?.takeIf { num(it["k"], 800.0, 6000.0) != null && isDay(it["at"]) }?.let { t ->
                mj("k" to jsNumber(t["k"]), "p" to (num(t["p"], 20.0, 400.0) ?: 0.0), "at" to t["at"], "sig" to str(t["sig"], 80)).apply { if (num(t["d"], 500.0, 9000.0) != null) put("d", jsNumber(t["d"])); if (truthy(t["e"])) put("e", 1.0) }
            },
            "tnote" to tn?.takeIf { num(it["from"], 800.0, 6000.0) != null && num(it["to"], 800.0, 6000.0) != null && isDay(it["at"]) }?.let { t ->
                mj("from" to jsNumber(t["from"]), "to" to jsNumber(t["to"]), "at" to t["at"], "why" to (if (t["why"] == "burn") "burn" else "steps"), "capped" to (t["capped"] == true), "seen" to (t["seen"] == true))
            },
            "stp" to sp?.takeIf { num(it["t"], 1000.0, 30000.0) != null && num(it["base"], 1000.0, 30000.0) != null && isDay(it["at"]) }?.let { s ->
                val last = obj(s["last"])?.takeIf { isDay(it["at"]) }?.let { l ->
                    mj("from" to (num(l["from"], 0.0, 30000.0) ?: 0.0), "hit" to (num(l["hit"], 0.0, 400.0) ?: 0.0), "of" to (num(l["of"], 0.0, 400.0) ?: 0.0), "raised" to (l["raised"] == true), "at" to l["at"])
                }
                mj("t" to jsNumber(s["t"]), "base" to jsNumber(s["base"]), "at" to s["at"], "last" to last)
            },
            "edit" to num(meta["edit"], 1e12, 1e13), "welcomed" to (meta["welcomed"] == true), "seq" to (num(meta["seq"], 0.0, 1e12) ?: 0.0),
            "ver" to str(meta["ver"], 12).ifEmpty { null }, "wk" to day(meta["wk"]), "imported" to str(meta["imported"], 40).ifEmpty { null },
            "back" to bk?.takeIf { isDay(it["to"]) }?.let { b -> mj("to" to b["to"], "empty" to (num(b["empty"], 0.0, 99.0) ?: 0.0), "done" to (b["done"] == true), "at" to num(b["at"], 1e12, 1e13)) },
            "og" to og?.takeIf { num(it["at"], 1e12, 1e13) != null }?.let { o -> mj("at" to jsNumber(o["at"]), "file" to str(o["file"], 60), "seen" to str(o["seen"], 90)) },
            "rf" to rf?.takeIf { num(it["rate"], 3.0, 10.0) != null && isDay(it["at"]) }?.let { r -> mj("rate" to jsNumber(r["rate"]), "at" to r["at"]) },
            "ogplan" to op?.takeIf { isDay(it["at"]) }?.let { o -> mj("sig" to str(o["sig"], 16), "at" to o["at"]) },
            "acts" to MJ().apply {
                obj(meta["acts"])?.entries?.filter { (k, v) -> Regex("[\\w-]{1,40}").matches(k) && num(v, 1e12, 1e13) != null }
                    ?.sortedByDescending { jsNumber(it.value) }?.take(60)?.forEach { (k, v) -> put(k, v) }
            },
            "hcw" to MJ().apply { obj(meta["hcw"])?.forEach { (k, v) -> if (DATE.matches(k) && num(v, 20.0, 400.0) != null) put(k, jsNumber(v)) } },
        )
    }

    // ---------- sane.js hold() ----------
    private const val JUMP_KG = 3.5; private const val JUMP_SHARE = 0.04; private const val JUMP_DAYS = 10; private const val JUMP_NEAR = 3
    private const val FOOD_Q = 20.0; private const val FOOD_ITEM = 6000.0

    /** sane.js weighOdd(): weigh-ins far from the median of the others within ±10 days (3 or more of them). */
    fun weighOdd(w: Map<String, Any?>, ok: Map<String, Any?>): List<String> {
        val ks = w.keys.sorted(); val n = ks.map(Days::numLoose); val out = ArrayList<String>()
        for (i in ks.indices) {
            if (same(ok[ks[i]], w[ks[i]])) continue
            val near = ArrayList<Double>()
            var j = i - 1; while (j >= 0 && n[i] - n[j] <= JUMP_DAYS) { near.add(w[ks[j]] as Double); j-- }
            j = i + 1; while (j < ks.size && n[j] - n[i] <= JUMP_DAYS) { near.add(w[ks[j]] as Double); j++ }
            if (near.size < JUMP_NEAR) continue
            val m = Stats.median(near)!!
            if (Math.abs(w[ks[i]] as Double - m) > maxOf(JUMP_KG, m * JUMP_SHARE)) out.add(ks[i])
        }
        return out
    }
    private fun saneItem(e: J) = (e["q"] as Double) <= FOOD_Q && (e["k"] as Double) * (e["q"] as Double) <= FOOD_ITEM
    private fun saneHrv(x: J) = Sane.ok("rmssd", x["rmssd"] as? Double) && Sane.ok("hrvHr", x["hr"] as? Double)

    /** sane.js hold(): moves every implausible value into held, unless ok says it is right. Returns how many moved. */
    fun hold(st: MJ): Int {
        val held = st["held"] as MJ; val ok = st["ok"] as MJ
        for (s in R.held) { held.getOrPut(s) { MJ() }; ok.getOrPut(s) { MJ() } }
        var n = 0
        fun put(s: String, k: String, v: Any?) { (held[s] as MJ)[k] = v; n++ }
        for (s in listOf("weights", "waist", "steps", "sleep", "rhr")) {
            val o = st[s] as MJ; val okS = ok[s] as J
            for (k in o.keys.toList()) if (!same(okS[k], o[k]) && !Sane.ok(s, o[k] as? Double)) { put(s, k, o[k]); o.remove(k) }
        }
        val w = st["weights"] as MJ
        for (k in weighOdd(w, ok["weights"] as J)) { put("weights", k, w[k]); w.remove(k) }
        val hrv = st["hrv"] as MJ; val okH = ok["hrv"] as J
        for (k in hrv.keys.toList()) { val x = hrv[k] as J; if (!same(okH[k], x["rmssd"]) && !saneHrv(x)) { put("hrv", k, x); hrv.remove(k) } }
        val food = st["food"] as MJ; val okF = ok["food"] as J; val heldF = held["food"] as MJ
        for (k in food.keys.toList()) {
            if (truthy(okF[k])) continue
            val day = food[k] as List<J>
            val bad = day.filter { !saneItem(it) }
            if (bad.isEmpty()) continue
            heldF[k] = (((heldF[k] as? List<Any?>) ?: emptyList()) + bad).takeLast(80); n += bad.size
            val keep = day.filter(::saneItem)
            if (keep.isEmpty()) food.remove(k) else food[k] = keep
        }
        for (s in R.held) { val h = held[s] as MJ; val ks = h.keys.sorted(); for (k in ks.take(maxOf(0, ks.size - 400))) h.remove(k) }
        return n
    }
}

/** The web engine's reference tables (src/main/resources/engine/ref.json, written by test/parity.js from the web engine). */
@Suppress("UNCHECKED_CAST")
class Ref private constructor(m: J) {
    class Setting(val allowed: List<Any?>, val def: Any?)
    val version = m["version"] as Double
    val me = m["me"] as J
    val meals = m["meals"] as List<String>
    val mainMeals = m["mainMeals"] as List<String>
    val programs = (m["programs"] as J).mapValues { it.value as List<String> }
    val exercises = (m["exercises"] as List<String>).toHashSet()
    val oldNames = (m["oldNames"] as J).mapValues { it.value as String }
    val sx = (m["sx"] as List<String>).toHashSet()
    val kinds = m["kinds"] as List<String>
    val kindNames = m["kindNames"] as List<String>
    val paceRate = (m["paceRate"] as J).mapValues { it.value as Double }
    val programPer = (m["programPer"] as J).mapValues { it.value as Double }
    val dayTags = m["dayTags"] as List<String>
    val liveTags = (m["liveTags"] as List<String>).toHashSet()
    val expChanges = (m["expChanges"] as List<String>).toHashSet()
    val expOut = (m["expOut"] as List<String>).toHashSet()
    val held = m["held"] as List<String>
    val manual = m["manual"] as List<String>
    val foodSrc = m["foodSrc"] as List<String>
    val settings = (m["settings"] as J).mapValues { (_, v) -> (v as J).let { Setting(it["allowed"] as List<Any?>, it["def"]) } }
    val openGym = (m["openGym"] as List<String>).toHashSet()
    /** The Kirana shelf, [barcode, name, grams] each. */
    val kirana = m["kirana"] as List<List<Any?>>
    /** Foods that close a protein gap, by kind (model.js CLOSERS), and the meals in the day's order. */
    val closers = (m["closers"] as J).mapValues { it.value as List<String> }
    val mealOrder = m["mealOrder"] as List<String>
    val pclose = (m["pclose"] as J).mapValues { it.value as Double }
    /** Health Connect's app names in friendly words, the watch apps, and the kinds of data only a watch sends. */
    val appNames = (m["appNames"] as J).mapValues { it.value as String }
    val watchApps = m["watchApps"] as List<String>
    val wornKinds = m["wornKinds"] as List<String>
    /** The thresholds that count as on target (data.js OK), and the words for your own usual band (words.js RANGE). */
    val ok = (m["ok"] as J).mapValues { it.value as Double }
    val range = m["range"] as String
    val usualWord = m["usualWord"] as String
    val verdictWord = (m["verdictWord"] as J).mapValues { it.value as String }
    /** What to do on each verdict, in the words every screen uses (words.js VERDICT_DO): the first is the short one. */
    val verdictDo = (m["verdictDo"] as J).mapValues { (it.value as List<String>) }
    val strapDays = m["strapDays"] as Double
    /** What each meal is called (data.js MEALS), and what a figure from inputs that look wrong shows instead (words.js NO_CLEAN). */
    val mealNames = (m["mealNames"] as J).mapValues { it.value as String }
    val noClean = m["noClean"] as String
    /** The words of the data checks, of days that barely differ, of the day tags and of BMI's cut-offs (words.js). */
    val checkWord = (m["checkWord"] as J).mapValues { it.value as String }
    val tooFew = m["tooFew"] as String
    val dayTagWords = (m["dayTagWords"] as List<List<String>>)
    val dayTagAsk = m["dayTagAsk"] as String
    val bmiCuts = m["bmiCuts"] as String
    /** The programmes' days (exercises.js PROGRAMS), each lift [id, sets, lo, hi, note?]; the exercises' kit, shoulder
     *  safety, demand and muscles (EXD); the home-kit and shoulder-care swaps; each meal's icon (ui.js MEAL_IC). */
    class PlanDay(val n: String, val focus: String, val lifts: List<List<Any?>>)
    class Ex(val n: String, val eq: String, val demand: Double, val sh: String, val hits: Map<String, Double>)
    val progDays = (m["progDays"] as J).mapValues { (_, p) -> (p as J).mapValues { (_, d) -> (d as J).let { PlanDay(it["n"] as String, it["focus"] as String, it["lifts"] as List<List<Any?>>) } } }
    val exd = (m["exd"] as J).mapValues { (_, e) -> (e as J).let { Ex(it["n"] as String, it["eq"] as String, it["demand"] as Double, it["sh"] as String, (it["hits"] as J).mapValues { h -> h.value as Double }) } }
    val home = (m["home"] as J).mapValues { it.value as String }
    val shoulderSub = (m["shoulderSub"] as J).mapValues { it.value as List<String> }
    val mealIcon = (m["mealIcon"] as J).mapValues { it.value as String }
    /** The foods each meal offers before you have your own (data.js USUAL), and the veg protein the coach reaches for, in order (GAP). */
    val usual = (m["usual"] as J).mapValues { it.value as List<String> }
    val gap = m["gap"] as List<String>
    /** Each evidence sheet's grade (data.js EVID: 1 trials or meta-analyses, 2 cohorts or validated methods, 3 smaller; 0 none),
     *  each pace's name (PACE) and each programme's short name (exercises.js PROGRAMS). */
    val evidLv = (m["evidLv"] as J).mapValues { (it.value as Double).toInt() }
    val paceNames = (m["paceNames"] as J).mapValues { it.value as String }
    val progShort = (m["progShort"] as J).mapValues { it.value as String }

    companion object {
        val get: Ref by lazy {
            val s = Ref::class.java.getResourceAsStream("/engine/ref.json")?.bufferedReader()?.use { it.readText() } ?: error("engine/ref.json is missing")
            Ref(Json.parse(s) as J)
        }
    }
}
