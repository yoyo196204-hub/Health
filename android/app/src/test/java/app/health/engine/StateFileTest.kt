package app.health.engine

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.time.ZoneOffset

/** Saving today's data comes before every copy of it, and a failed write loses nothing (engine/StateFile.kt). */
class StateFileTest {
    @get:Rule val tmp = TemporaryFolder()
    private val day = 86_400_000L
    private var now = 1_798_700_000_000L
    private var room = 1L shl 40
    private fun at() = StateFile(tmp.root, ZoneOffset.UTC, { now }, { room })
    private fun names(d: File) = d.list()!!.sorted()

    @Test fun keepsTheDayBefore() {
        val s = at(); s.save("""{"a":1}"""); s.file.setLastModified(now); s.save("""{"a":2}"""); s.file.setLastModified(now)
        assertEquals(emptyList<String>(), names(s.days))
        now += day; s.save("""{"a":3}""")
        assertEquals(1, names(s.days).size); assertEquals("""{"a":2}""", s.days.listFiles()!![0].readText()); assertEquals("""{"a":3}""", s.file.readText())
    }
    @Test fun aCopyThatFailsDoesNotStopTheSave() {
        val s = at(); s.save("""{"a":1}"""); s.file.setLastModified(now - day)
        s.days.deleteRecursively(); s.days.writeText("not a folder"); s.months.deleteRecursively(); s.months.writeText("not a folder")
        s.save("""{"a":2}"""); assertEquals("""{"a":2}""", s.file.readText())
    }
    @Test fun halfTheDataGoneIsKept() {
        val s = at(); val big = "x".repeat(30_000); s.save(big); s.file.setLastModified(now); s.save("{}")
        assertEquals(big, s.guards.listFiles()!!.single().readText())
    }
    @Test fun aFailedSaveThrowsAndLeavesNoLitter() {
        val s = at(); (1..9).forEach { File(s.days, "2026-12-0$it.json").writeText("{}") }
        // Nothing can be written here: a folder stands where the temporary file goes.
        File(tmp.root, "state.json.tmp/x").mkdirs()
        fun refused() { try { s.save("{}") } catch (e: Exception) { return }; fail("a save that did not happen must say so") }
        refused(); assertEquals("with room to spare no copy is given up", 9, names(s.days).size)
        room = 1; refused()
        assertFalse(s.file.exists()); assertEquals("older copies made room", 3, names(s.days).size)
        assertTrue(File(s.days, "2026-12-09.json").exists())
    }
}
