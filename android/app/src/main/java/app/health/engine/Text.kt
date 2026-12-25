@file:Suppress("UNCHECKED_CAST")

package app.health.engine

import java.time.LocalDate
import java.time.format.TextStyle
import java.util.Locale

/**
 * The app's longer words and lists (data.js, foods.js, exercises.js, flow.js), read from engine/text.json, which
 * test/parity.js writes from the web engine's own tables: the evidence sheets, the food categories, plates and shelf,
 * the other names a food goes by, the programmes, the paces and the gestures.
 */
object Text {
    private val o: J by lazy { Json.parse(Text::class.java.getResourceAsStream("/engine/text.json")!!.bufferedReader().use { it.readText() }) as J }
    private fun pairs(k: String) = (o[k] as List<List<Any?>>).map { (it[0] as String) to (it[1] as String) }

    /** An evidence sheet: its title, what the evidence is, how strong, the explanation (null: Evidence.kt writes it) and the studies. */
    class Sheet(val t: String, val g: String, val lv: Int, val body: String?, val refs: List<String>)
    val evid: Map<String, Sheet> by lazy {
        (o["evid"] as J).mapValues { (_, v) -> val e = v as J; Sheet(e["t"] as String, e["g"] as String, (e["lv"] as Double).toInt(), e["body"] as String?, e["refs"] as List<String>) }
    }
    val level by lazy { o["level"] as List<String> }
    /** The lists of Add food, [id, name], in order. */
    val cats by lazy { pairs("cats") }
    /** Ready plates: a name and its foods, each with how many. */
    val thali: List<Pair<String, List<Pair<String, Double>>>> by lazy {
        (o["thali"] as List<List<Any?>>).map { (it[0] as String) to (it[1] as List<List<Any?>>).map { x -> (x[0] as String) to (x[1] as Double) } }
    }
    val alias by lazy { (o["alias"] as Map<String, String>).mapValues { it.value.split(' ').filter { w -> w.isNotEmpty() } } }
    /** The Kirana shelf by heading: [barcode, name, grams]. */
    val kirana: List<Pair<String, List<List<Any?>>>> by lazy { (o["kirana"] as List<List<Any?>>).map { (it[0] as String) to (it[1] as List<List<Any?>>) } }
    val src by lazy { o["src"] as Map<String, String> }
    val gestures by lazy { o["gestures"] as List<List<String>> }
    val mealHours by lazy { (o["mealHours"] as Map<String, List<Double>>).mapValues { it.value[0].toInt() to it.value[1].toInt() } }
    /** What a clean-up can remove, by group: its name and the parts of the data it covers. */
    val streams: Map<String, Pair<String, List<String>>> by lazy { (o["streams"] as Map<String, List<Any?>>).mapValues { (it.value[0] as String) to (it.value[1] as List<String>) } }
    class Pace(val n: String, val rate: Double, val d: String)
    val pace: Map<String, Pace> by lazy { (o["pace"] as Map<String, List<Any?>>).mapValues { Pace(it.value[0] as String, it.value[1] as Double, it.value[2] as String) } }
    class Programme(val n: String, val short: String, val blurb: String)
    val programs: Map<String, Programme> by lazy { (o["programs"] as Map<String, Map<String, String>>).mapValues { Programme(it.value["n"]!!, it.value["short"]!!, it.value["blurb"]!!) } }

    // ---------- lifting (exercises.js, opengym-ids.js, body-data.js) ----------
    /** An exercise's name, the muscles it trains (1 for the ones it is for, ½ on the way) and whether it is held for time. */
    class Exercise(val n: String, val hits: Map<String, Double>, val hold: Boolean)
    private val exBits by lazy { o["ex"] as Map<String, J> }
    fun bodyweight(id: String) = exBits[id]?.get("bw") == true
    fun held(id: String) = exBits[id]?.get("hold") == true
    /** A muscle: its name, its anatomical name and the group it counts in. */
    val muscles by lazy { o["mus"] as Map<String, List<String>> }
    val groups by lazy { o["groups"] as List<String> }
    /** What the shoulder can answer: its id and its words. */
    val shoulder by lazy { o["sx"] as Map<String, String> }
    /** The shoulder routine: name, dose and why. */
    val prehab by lazy { o["prehab"] as List<List<String>> }
    /** The body's outline, front and back: each muscle ("" for what is drawn and never coloured) and its polygons. */
    val body by lazy { (o["body"] as Map<String, List<List<Any?>>>).mapValues { (_, g) -> g.map { (it[0] as String) to (it[1] as List<List<List<Double>>>) } } }
    /** openGym's own exercises by number. */
    val openGym: Map<String, Exercise> by lazy {
        val mus = o["ogMus"] as Map<String, String>; val bit = Regex("([a-z]{2})([12])")
        (o["og"] as String).split('\n').map { it.split('|') }.filter { it.size > 1 && it[1].isNotEmpty() }.associate { l ->
            val hits = LinkedHashMap<String, Double>(); for (m in bit.findAll(l.getOrElse(2) { "" })) mus[m.groupValues[1]]?.let { hits[it] = if (m.groupValues[2] == "2") 1.0 else 0.5 }
            l[0] to Exercise(l[1].replaceFirstChar { it.uppercase() }, hits, l.getOrNull(3) == "h")
        }
    }

    // ---------- dates, as en-IN writes them (lib.js dateLabel) ----------
    private fun day(k: String) = LocalDate.parse(k)
    private fun wd(d: LocalDate, long: Boolean) = d.dayOfWeek.getDisplayName(if (long) TextStyle.FULL else TextStyle.SHORT, Locale.ENGLISH)
    private fun mon(d: LocalDate) = Facts.MONTHS[d.monthValue - 1]
    fun monthLong(k: String): String = day(k).month.getDisplayName(TextStyle.FULL, Locale.ENGLISH)
    /** "Monday". */
    fun weekday(k: String): String = wd(day(k), true)
    /** "Mon, 23 Nov". */
    fun wdShort(k: String) = day(k).let { "${wd(it, false)}, ${it.dayOfMonth} ${mon(it)}" }
    /** "Monday, 23 November". */
    fun wdFull(k: String) = day(k).let { "${wd(it, true)}, ${it.dayOfMonth} ${monthLong(k)}" }
    /** "Mon 23". */
    fun wdDay(k: String) = day(k).let { "${wd(it, false)} ${it.dayOfMonth}" }
    /** "Monday, 23 Nov". */
    fun wdLong(k: String) = day(k).let { "${wd(it, true)}, ${it.dayOfMonth} ${mon(it)}" }
    /** "20 November 2025". */
    fun full(k: String) = day(k).let { "${it.dayOfMonth} ${monthLong(k)} ${it.year}" }
    /** "20 Nov 2025". */
    fun dmy(k: String) = day(k).let { "${it.dayOfMonth} ${mon(it)} ${it.year}" }
    /** "Nov 2025". */
    fun my(k: String) = day(k).let { "${mon(it)} ${it.year}" }
}
