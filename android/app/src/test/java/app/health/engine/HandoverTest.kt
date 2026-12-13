@file:Suppress("UNCHECKED_CAST")

package app.health.engine

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

/** The native side taking over the data (Handover.kt), on the saved texts and web readings in the handover-* fixtures. */
class HandoverTest {
    @get:Rule val tmp = TemporaryFolder()

    private fun fixtures(): List<Pair<String, Map<String, Any?>>> {
        val dir = listOf("src/test/resources/parity", "app/src/test/resources/parity", "android/app/src/test/resources/parity")
            .map(::File).first { it.isDirectory }
        val files = dir.listFiles { f -> f.name.startsWith("handover-") }!!.sortedBy { it.name }
        assertTrue("handover fixtures", files.size >= 10)
        return files.map { it.name to (Json.parse(it.readText()) as Map<String, Any?>) }
    }
    private fun copies(dir: File) = File(dir, "handover").listFiles { f -> f.name.startsWith("state-") }!!.toList()

    @Test fun everySavedStateIsReadTheSameWay() {
        for ((name, fx) in fixtures()) {
            val dir = tmp.newFolder(name)
            val raw = fx["raw"] as String
            val r = Handover(dir).run(raw, fx["web"] as String, "1.0+3", 1000)
            assertTrue("$name: ${r.step} ${r.diffs}", r.ok)
            // The copy is kept and is the saved text byte for byte.
            val c = copies(dir).single()
            assertTrue("$name copy", c.readBytes().contentEquals(raw.toByteArray()))
            assertEquals(Handover.sha256(raw.toByteArray()), r.sha)
            // Done for this version only.
            val h = Handover(dir)
            assertFalse("$name done", h.due("1.0+3"))
            assertTrue("$name new version checks again", h.due("1.1+4"))
            assertTrue("$name marker", h.last()!!.contains("\"ok\":true"))
        }
    }

    @Test fun aDifferentReadingMarksNothing() {
        val fx = fixtures().toMap()
        val seed = fx["handover-model-seed.json"]!!
        val other = fx["handover-model-nights.json"]!!
        val dir = tmp.newFolder("differ")
        val h = Handover(dir)
        val bad = h.run(seed["raw"] as String, other["web"] as String, "1.0+3", 1000)
        assertFalse(bad.ok)
        assertEquals("compare", bad.step)
        assertTrue(bad.diffs.isNotEmpty() && bad.diffs.size <= 20 && bad.diffs.all { it.startsWith("$") })
        assertTrue("still due", h.due("1.0+3"))
        assertFalse(h.marker.exists())
        assertTrue(h.last()!!.contains("\"ok\":false"))
        // The copy was still kept first.
        assertEquals(1, copies(dir).size)
        // Fixed, it passes, and the failure note goes.
        assertTrue(h.run(seed["raw"] as String, seed["web"] as String, "1.0+3", 2000).ok)
        assertFalse(h.due("1.0+3"))
        assertFalse(File(dir, "handover/failed.json").exists())
    }

    @Test fun unreadableTextIsRefused() {
        val dir = tmp.newFolder("broken")
        val h = Handover(dir)
        val r = h.run("{\"profile\":", "{}", "1.0+3", 1000)
        assertFalse(r.ok)
        assertEquals("read", r.step)
        assertTrue(h.due("1.0+3"))
        // The broken text is still kept as it was.
        assertEquals("{\"profile\":", copies(dir).single().readText())
    }

    @Test fun atMostThreeCopies() {
        val dir = tmp.newFolder("prune")
        val h = Handover(dir)
        fun name(i: Int) = "state-${Handover.sha256("{\"n\":$i}".toByteArray()).take(16)}.json"
        for (i in 1..5) { h.run("{\"n\":$i}", "{}", "1.0+3", i * 1000L); File(dir, "handover/${name(i)}").setLastModified(i * 100_000L) }
        assertEquals(setOf(3, 4, 5).map(::name).toSet(), copies(dir).map { it.name }.toSet())
    }

    @Test fun differencesAreNamed() {
        val a = Json.parse("""{"a":1,"b":[1,2],"c":{"d":"x"},"gone":true}""")
        val b = Json.parse("""{"c":{"d":"y"},"a":1.0,"b":[1,3],"new":null}""")
        assertEquals(listOf("$.b[1]: 2.0 against 3.0", "$.c.d: \"x\" against \"y\"", "$.gone: missing", "$.new: extra"), Handover.diff(a, b))
        assertEquals(emptyList<String>(), Handover.diff(Json.parse("""{"x":-0,"y":[]}"""), Json.parse("""{"y":[],"x":0}""")))
    }
}
