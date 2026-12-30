package app.health.engine

import java.io.File
import java.io.FileOutputStream
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/**
 * The one file your data lives in, and the copies kept beside it (Vault.kt). Saving today's data comes first: a copy
 * that cannot be made never stops it, and on a full phone the older copies make room for it.
 */
class StateFile(private val dir: File, private val zone: ZoneId = ZoneId.systemDefault(), private val now: () -> Long = System::currentTimeMillis,
                private val room: () -> Long = { dir.usableSpace }) {
    val file = File(dir, "state.json")
    val days = File(dir, "days").apply { mkdirs() }
    val months = File(dir, "months").apply { mkdirs() }
    val guards = File(dir, "guard").apply { mkdirs() }

    private fun day(ms: Long): LocalDate = Instant.ofEpochMilli(ms).atZone(zone).toLocalDate()

    /** Writes [json] whole or not at all; throws only when there is no room even without the older copies. */
    fun save(json: String) {
        if (file.exists()) {
            val was = day(file.lastModified())
            // The day's first write: keep the last state of the earlier day.
            if (was != day(now())) {
                copy(File(days, "$was.json")); copy(File(months, "${was.toString().take(7)}.json"))
                prune(days, 14); prune(months, 24)
            }
            // Losing more than half the data in one write is kept recoverable whatever caused it.
            if (file.length() > 20_000 && json.length < file.length() / 2) { copy(File(guards, "${now()}.json")); prune(guards, 5) }
        }
        try { atomic(file, json) } catch (e: Exception) {
            // Older copies go only when it is room that is missing.
            if (room() > json.length * 3L) throw e
            prune(days, 3); prune(guards, 1); atomic(file, json)
        }
    }
    /** A copy of the state as it stands, whole or not there. */
    private fun copy(to: File) { if (!to.exists()) try { atomic(to, file.readText()) } catch (e: Exception) { /* no room for a copy: the save itself comes next */ } }

    companion object {
        /** Atomic write: temp file, fsync, rename. A write that failed leaves nothing behind to fill the phone. */
        fun atomic(f: File, text: String) {
            val tmp = File(f.parentFile, f.name + ".tmp")
            try {
                FileOutputStream(tmp).use { it.write(text.toByteArray()); it.fd.sync() }
                if (!tmp.renameTo(f)) { f.delete(); if (!tmp.renameTo(f)) throw IllegalStateException("rename failed") }
            } catch (e: Exception) { tmp.delete(); throw e }
        }
        /** Keeps the newest [keep] by name. */
        fun prune(d: File, keep: Int) { d.listFiles { f -> f.name.endsWith(".json") }?.sortedByDescending { it.name }?.drop(keep)?.forEach { it.delete() } }
    }
}
