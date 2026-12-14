package app.health.engine

import java.text.Normalizer

/**
 * The food database the app's figures read (foods.js): a food by its id, from the built-in library (engine/foods.json,
 * written by test/parity.js from the web engine's FOODIDX), your own foods, the Kirana shelf, the packed foods of Open
 * Food Facts (products.js), and the whole foods and Indian recipes (whole.js, indb.js).
 *
 * The three lists are the same files the app ships with its pages; they are read in only when given (`packs`, `whole`,
 * `indb`: the text of each file), as the page reads them only once Add food opens. Until then a pack or whole food is
 * not known here, and the rules that use a food leave it out rather than guess, exactly as the page does.
 */
@Suppress("UNCHECKED_CAST")
class Foods(packs: String? = null, whole: String? = null, indb: String? = null) {
    companion object {
        /** The built-in library, in the web engine's order. */
        val library: Map<String, J> by lazy {
            val text = Foods::class.java.getResourceAsStream("/engine/foods.json")!!.bufferedReader().use { it.readText() }
            (Json.parse(text) as List<J>).associateBy { it["id"] as String }
        }

        /** A name for matching: lower case, no accents, words only (foods.js fnorm). */
        fun fnorm(x: String): String = Normalizer.normalize(x.lowercase(), Normalizer.Form.NFD)
            .replace(Regex("[̀-ͯ]"), "").replace(Regex("[^a-z0-9]+"), " ").trim()

        private fun r1(x: Double) = Math.round(x * 10) / 10.0
        /** A field as the page reads it: empty is null, anything else the number it says (+s). */
        private fun x(s: String?): Double? = when {
            s == null -> Double.NaN
            s.isEmpty() -> null
            else -> s.trim().let { t -> if (t.isEmpty()) 0.0 else t.toDoubleOrNull() ?: Double.NaN }
        }
        /** +s: empty is 0, a number is itself, anything else NaN. */
        private fun num(s: String) = s.trim().let { if (it.isEmpty()) 0.0 else it.toDoubleOrNull() ?: Double.NaN }
        private fun Double?.or0() = if (this == null || this.isNaN()) 0.0 else this

        /** The text inside `self.NAME = "…";` in one of the shipped list files. */
        fun listText(file: String, name: String): String {
            val at = file.indexOf("self.$name = ")
            require(at >= 0) { "no $name in the file" }
            val start = file.indexOf('"', at)
            var i = start + 1
            while (true) { val c = file[i]; if (c == '\\') i += 2 else if (c == '"') break else i++ }
            return Json.parse(file.substring(start, i + 1)) as String
        }
        private fun index(text: String?): Map<String, String>? {
            if (text == null) return null
            val map = HashMap<String, String>()
            for (line in text.split('\n')) { val i = line.indexOf('|'); if (i > 0) map[line.substring(0, i)] = line }
            return map
        }

        /** A panel that cannot be right as printed or as typed (scan.js panelOdd). */
        fun panelOdd(P: Map<String, Double?>): String? {
            val k = P["k"] ?: return null
            val p = P["p"].or0(); val c = P["c"]; val ft = P["ft"]; val sug = P["sug"]
            if (k > 950) return "more energy than pure fat"
            if (k >= 20 && 4 * p > k * 1.05) return "more energy in protein than in total"
            if (sug != null && c != null && sug > c + 0.5) return "more sugar than carbs"
            if (p + c.or0() + ft.or0() > 102) return "over 100 g of nutrients in 100 g"
            return null
        }

        private val ML = Regex("\\bml\\b|\\bl\\b|litre", RegexOption.IGNORE_CASE)
        private val GRAM = Regex("\\bg\\b|kg", RegexOption.IGNORE_CASE)
        private val FIRST_LETTER = Regex("(^|\\s)\\p{L}")
        private fun cap(s: String) = if (s.isNotEmpty() && s == s.lowercase()) FIRST_LETTER.replace(s) { it.value.uppercase() } else s
    }

    private val off = index(packs)
    private val on = index(whole)
    private val ind = index(indb)
    private val kirana: Map<String, Pair<String, Double>> by lazy {
        Ref.get.kirana.associate { (it[0] as String) to ((it[1] as String) to (it[2] as Double)) }
    }

    /** A food by its id: the library, your own foods, the shelf, the packs, the whole foods (model.js food). */
    fun food(id: String?, custom: List<J> = emptyList()): J? {
        if (id == null) return null
        return library[id] ?: custom.firstOrNull { it["id"] == id } ?: kiranaFood(id) ?: offFood(id) ?: wholeFood(id)
    }

    private val BARCODE = Regex("^b\\d{8,14}$")
    /** A product line as a food: one serving as the pack prints it when it gives one in grams, else 100 g or ml. */
    fun offFood(id: String): J? {
        val map = off ?: return null
        if (!BARCODE.matches(id)) return null
        val line = map[id.substring(1)] ?: return null
        val f = line.split('|')
        val g0 = f.getOrNull(5); val sg = x(g0)
        val code = f[0]; val n = f.getOrNull(1) ?: ""; val brand = f.getOrNull(2) ?: ""; val pack = f.getOrNull(3) ?: ""
        val k = x(f.getOrNull(6)); val p = x(f.getOrNull(7)); val c = x(f.getOrNull(8)); val ft = x(f.getOrNull(9)); val fb = x(f.getOrNull(10))
        val ml = ML.containsMatchIn(pack) && !GRAM.containsMatchIn(pack); val unit = if (ml) "ml" else "g"
        val g = if (sg == null || sg.isNaN() || sg == 0.0) 100.0 else sg; val m = g / 100
        val withBrand = brand.isNotEmpty() && !fnorm(n).contains(fnorm(brand).split(' ')[0])
        val name = cap(if (withBrand) "$brand $n" else n)
        val per100 = linkedMapOf("k" to k, "p" to p, "c" to c, "ft" to ft, "fb" to fb, "sug" to x(f.getOrNull(11)), "salt" to x(f.getOrNull(12)))
        val food = linkedMapOf<String, Any?>(
            "id" to id, "n" to name.take(80), "u" to if (!g0.isNullOrEmpty()) "1 serving (${Math.round(g)} $unit)" else "100 $unit", "g" to g,
            "k" to Math.round(k.or0() * m * 10) / 10.0, "p" to r1(p.or0() * m), "fb" to r1(fb.or0() * m), "cat" to "pack", "src" to "label",
            "bc" to code, "per100" to per100, "pack" to pack, "nova" to x(f.getOrNull(13)), "ns" to f.getOrNull(14), "unit" to unit,
        )
        if (c != null && ft != null) { food["c"] = r1(c * m); food["ft"] = r1(ft * m) }
        panelOdd(per100)?.let { food["odd"] = it }
        return food
    }

    /** A pack at a portion you name, from its panel per 100 g: the shelf's plain names and usual amounts. */
    fun offPortion(code: String, n: String, g: Double): J? {
        val f = offFood("b$code") ?: return null
        val P = f["per100"] as Map<String, Double?>
        val k = P["k"] ?: return null
        val m = g / 100
        val o = LinkedHashMap(f)
        o["n"] = n; o["g"] = g; o["u"] = "${Model.jsStr(g)} ${f["unit"]}"
        o["k"] = Math.round(k * m * 10) / 10.0; o["p"] = r1(P["p"].or0() * m); o["fb"] = r1(P["fb"].or0() * m)
        val c = P["c"]; val ft = P["ft"]
        if (c != null && ft != null) { o["c"] = r1(c * m); o["ft"] = r1(ft * m) }
        return o
    }
    /** A shelf pack by its id, as the shelf shows it. */
    fun kiranaFood(id: String): J? {
        if (!BARCODE.matches(id)) return null
        val (n, g) = kirana[id.substring(1)] ?: return null
        return offPortion(id.substring(1), n, g)
    }

    private val INDB_ID = Regex("^i(ASC|BFP|OSR)\\d{3}$")
    private val WHOLE_ID = Regex("^n[A-Za-z0-9]{6,20}$")
    /** A whole food from OpenNutrition, or an Indian recipe, by its id. */
    fun wholeFood(id: String): J? {
        if (on == null) return null
        if (INDB_ID.matches(id)) return indbFood(id)
        if (!WHOLE_ID.matches(id)) return null
        val line = on[id.substring(1)] ?: return null
        val f = line.split('|')
        val g = num(f[3]); val m = g / 100
        val k = x(f.getOrNull(4)); val p = x(f.getOrNull(5)); val c = x(f.getOrNull(6)); val ft = x(f.getOrNull(7)); val fb = x(f.getOrNull(8))
        val u = f[2]
        val food = linkedMapOf<String, Any?>(
            "id" to id, "n" to f[1], "u" to u, "g" to g, "k" to Math.round(k.or0() * m * 10) / 10.0, "p" to r1(p.or0() * m), "fb" to r1(fb.or0() * m),
            "cat" to "whole", "src" to "on",
        )
        if (f.size > 10) food["tabs"] = f[10]
        food["per100"] = linkedMapOf("k" to k, "p" to p, "c" to c, "ft" to ft, "fb" to fb, "sug" to x(f.getOrNull(9)))
        food["unit"] = if (u.contains(" ml)")) "ml" else "g"
        if (c != null && ft != null) { food["c"] = r1(c * m); food["ft"] = r1(ft * m) }
        return food
    }
    private fun indbFood(id: String): J? {
        val line = ind?.get(id.substring(1)) ?: return null
        val f = line.split('|')
        val g = num(f[3]); val m = g / 100
        val k = x(f.getOrNull(4)); val p = x(f.getOrNull(5)); val c = x(f.getOrNull(6)); val ft = x(f.getOrNull(7)); val fb = x(f.getOrNull(8))
        return linkedMapOf(
            "id" to id, "n" to f[1], "u" to f[2], "g" to g, "k" to Math.round(k.or0() * m * 10) / 10.0, "p" to r1(p.or0() * m), "c" to r1(c.or0() * m),
            "ft" to r1(ft.or0() * m), "fb" to r1(fb.or0() * m), "cat" to "whole", "src" to "indb",
            "per100" to linkedMapOf("k" to k, "p" to p, "c" to c, "ft" to ft, "fb" to fb, "sug" to x(f.getOrNull(9))), "unit" to "g",
        )
    }
}
