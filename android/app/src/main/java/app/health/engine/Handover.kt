package app.health.engine

import java.io.File
import java.io.FileOutputStream
import java.security.MessageDigest

/**
 * The native side taking over your data from the web side, done once and checked, never assumed.
 *
 * The data already lives in the app's own files (Vault.kt). What changes hands is who reads it. Before the native
 * engine may, it has to read the saved state exactly as the web engine does:
 *  1. A copy of the saved text is kept first (vault/handover/), and read back to be sure it is whole.
 *  2. The native engine cleans the text (Store.sanitize); the web engine cleans the same text and hands its result over.
 *  3. The two are compared value by value. Cleaning twice must also change nothing.
 *  4. Only when all of that holds is the handover marked done. A failure marks nothing, keeps the web side in charge,
 *     and records where the two disagreed, so it can be fixed and tried again at the next start.
 * Nothing here changes the saved state itself.
 */
class Handover(private val dir: File) {
    data class Result(val ok: Boolean, val step: String, val diffs: List<String> = emptyList(), val bytes: Int = 0, val sha: String = "") {
        fun json(): String = buildString {
            append("{\"ok\":").append(ok).append(",\"step\":").append(quote(step)).append(",\"bytes\":").append(bytes)
            append(",\"sha\":").append(quote(sha)).append(",\"diffs\":[").append(diffs.joinToString(",") { quote(it) }).append("]}")
        }
    }

    private val home = File(dir, "handover")
    val marker = File(home, "done.json")
    private val failure = File(home, "failed.json")

    /** The last attempt as written (done or failed), or null before the first. */
    fun last(): String? = listOf(marker, failure).filter { it.exists() }.maxByOrNull { it.lastModified() }?.let { try { it.readText() } catch (e: Exception) { null } }

    /** Done once for this version of the app: a new version checks again, as its engine may read differently. */
    fun due(version: String): Boolean = !marker.exists() || !marker.readText().contains("\"version\":${quote(version)}")

    /**
     * [raw] is the saved text as the web side read it; [web] is the web engine's own cleaned state of that text.
     * [now] is when, in ms; [version] the app's version.
     */
    fun run(raw: String, web: String, version: String, now: Long): Result {
        home.mkdirs()
        val bytes = raw.toByteArray()
        val sha = sha256(bytes)
        val r = attempt(raw, bytes, sha, web)
        val line = "{\"at\":$now,\"version\":${quote(version)},\"result\":${r.json()}}"
        if (r.ok) { atomic(marker, line); failure.delete() } else atomic(failure, line)
        return r
    }

    private fun attempt(raw: String, bytes: ByteArray, sha: String, web: String): Result {
        // 1. The copy, kept before anything else and read back byte for byte. One copy per distinct text.
        val copy = File(home, "state-${sha.take(16)}.json")
        try {
            if (!copy.exists() || !copy.readBytes().contentEquals(bytes)) atomic(copy, raw)
            if (!copy.readBytes().contentEquals(bytes)) return Result(false, "copy", listOf("the copy read back differs"), bytes.size, sha)
            prune()
        } catch (e: Exception) { return Result(false, "copy", listOf(e.message ?: "copy failed"), bytes.size, sha) }
        // 2. Both engines' reading of the same text.
        val mine = try { Store.sanitize(Json.parse(raw)) } catch (e: Exception) { return Result(false, "read", listOf("saved text: ${e.message}"), bytes.size, sha) }
        val theirs = try { Json.parse(web) } catch (e: Exception) { return Result(false, "read", listOf("web state: ${e.message}"), bytes.size, sha) }
        // 3. They agree, and cleaning again changes nothing.
        val d = diff(theirs, mine)
        if (d.isNotEmpty()) return Result(false, "compare", d, bytes.size, sha)
        val again = diff(mine, Store.sanitize(mine))
        if (again.isNotEmpty()) return Result(false, "stable", again, bytes.size, sha)
        return Result(true, "done", emptyList(), bytes.size, sha)
    }

    /** At most three copies are kept, newest first. */
    private fun prune() {
        home.listFiles { f -> f.name.startsWith("state-") }?.sortedByDescending { it.lastModified() }?.drop(3)?.forEach { it.delete() }
    }

    companion object {
        /** Where two JSON values differ, as paths (at most [max]); numbers compare by value, object keys in any order. */
        fun diff(want: Any?, got: Any?, max: Int = 20): List<String> = ArrayList<String>().also { walk("$", want, got, it, max) }

        private fun walk(path: String, a: Any?, b: Any?, out: MutableList<String>, max: Int) {
            if (out.size >= max) return
            when {
                a is Map<*, *> && b is Map<*, *> -> {
                    for (k in a.keys) { if (out.size >= max) return; if (!b.containsKey(k)) out.add("$path.$k: missing") else walk("$path.$k", a[k], b[k], out, max) }
                    for (k in b.keys) { if (out.size >= max) return; if (!a.containsKey(k)) out.add("$path.$k: extra") }
                }
                a is List<*> && b is List<*> ->
                    if (a.size != b.size) out.add("$path: ${a.size} items against ${b.size}")
                    else a.indices.forEach { walk("$path[$it]", a[it], b[it], out, max) }
                a is Number && b is Number -> if (a.toDouble() != b.toDouble()) out.add("$path: $a against $b")
                a != b -> out.add("$path: ${short(a)} against ${short(b)}")
            }
        }
        private fun short(v: Any?): String = when (v) { null -> "null"; is Map<*, *> -> "an object"; is List<*> -> "a list"; is String -> quote(v.take(40)); else -> v.toString() }

        fun sha256(b: ByteArray): String = MessageDigest.getInstance("SHA-256").digest(b).joinToString("") { "%02x".format(it) }

        fun quote(s: String): String = buildString {
            append('"')
            for (c in s) when {
                c == '"' -> append("\\\""); c == '\\' -> append("\\\\"); c == '\n' -> append("\\n")
                c < ' ' -> append("\\u%04x".format(c.code)); else -> append(c)
            }
            append('"')
        }

        /** Temp file, forced to the disk, renamed over the old one. */
        fun atomic(f: File, text: String) {
            val tmp = File(f.parentFile, f.name + ".tmp")
            FileOutputStream(tmp).use { it.write(text.toByteArray()); it.fd.sync() }
            if (!tmp.renameTo(f)) { f.delete(); if (!tmp.renameTo(f)) throw IllegalStateException("rename failed") }
        }
    }
}
