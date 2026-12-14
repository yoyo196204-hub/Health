package app.health.engine

// A small JSON reader for the app's stored state and the parity fixtures: objects become maps, arrays lists, numbers
// Double. Plain Kotlin, so the engine and its tests run without Android's org.json.
object Json {
    fun parse(s: String): Any? = Reader(s).run { val v = value(); ws(); require(i == s.length) { "trailing text at $i" }; v }

    private class Reader(val s: String) {
        var i = 0
        fun ws() { while (i < s.length && s[i].isWhitespace()) i++ }
        fun value(): Any? {
            ws()
            require(i < s.length) { "unexpected end" }
            return when (s[i]) {
                '{' -> obj()
                '[' -> arr()
                '"' -> str()
                't' -> word("true", true)
                'f' -> word("false", false)
                'n' -> word("null", null)
                else -> num()
            }
        }
        fun word(w: String, v: Any?): Any? { require(s.startsWith(w, i)) { "bad token at $i" }; i += w.length; return v }
        fun obj(): Map<String, Any?> {
            val m = LinkedHashMap<String, Any?>(); i++; ws()
            if (s[i] == '}') { i++; return m }
            while (true) {
                ws(); val k = str(); ws(); require(s[i] == ':') { "expected : at $i" }; i++
                m[k] = value(); ws()
                if (s[i] == ',') { i++; continue }
                require(s[i] == '}') { "expected } at $i" }; i++; return m
            }
        }
        fun arr(): List<Any?> {
            val a = ArrayList<Any?>(); i++; ws()
            if (s[i] == ']') { i++; return a }
            while (true) {
                a.add(value()); ws()
                if (s[i] == ',') { i++; continue }
                require(s[i] == ']') { "expected ] at $i" }; i++; return a
            }
        }
        fun str(): String {
            require(s[i] == '"') { "expected string at $i" }; i++
            val b = StringBuilder()
            while (s[i] != '"') {
                val c = s[i++]
                if (c != '\\') { b.append(c); continue }
                when (val e = s[i++]) {
                    'n' -> b.append('\n'); 't' -> b.append('\t'); 'r' -> b.append('\r'); 'b' -> b.append('\b'); 'f' -> b.append('\u000c')
                    'u' -> { b.append(s.substring(i, i + 4).toInt(16).toChar()); i += 4 }
                    else -> b.append(e)
                }
            }
            i++
            return b.toString()
        }
        fun num(): Double {
            val st = i
            while (i < s.length && (s[i].isDigit() || s[i] in "+-.eE")) i++
            return s.substring(st, i).toDouble()
        }
    }

    // A number map ({"2026-01-05": 94.2, ...}) from a parsed object, skipping anything that is not a number.
    @Suppress("UNCHECKED_CAST")
    fun numbers(o: Any?): Map<String, Double> =
        (o as? Map<String, Any?>)?.mapNotNull { (k, v) -> (v as? Double)?.let { k to it } }?.toMap() ?: emptyMap()
}
