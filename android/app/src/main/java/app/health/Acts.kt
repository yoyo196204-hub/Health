package app.health

import android.app.RemoteInput
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Answers given from a notification while the app may be closed: a weight typed into the weigh-in reminder, or
 * "Same breakfast as yesterday" on the food-log reminder. Each waits in a small file in the app's private storage,
 * the same way Health Connect reads made in the background wait (HcSync.kt), until the page takes it in.
 *
 * Nothing is lost or counted twice: the page reads the queue (peek), applies each answer once (it remembers the ids
 * it has applied), writes its data to the disk, and only then tells this queue which ones to drop (ack). A crash
 * between the two leaves the answer here, and the page skips it the next time as already applied. A second tap on the
 * same breakfast button carries the same id, so it replaces the first instead of adding to it.
 */
object Acts {
    const val ACTION = "app.health.ACT"
    const val KG = "kg"
    private const val MAX = 40
    private fun file(c: Context) = File(c.filesDir, "acts.json")
    /** The open app, told at once that an answer is waiting (null while it is closed). */
    @Volatile var listener: (() -> Unit)? = null

    @Synchronized fun put(c: Context, o: JSONObject) {
        val q = read(c)
        val out = JSONArray()
        for (i in 0 until q.length()) { val x = q.optJSONObject(i) ?: continue; if (x.optString("id") != o.optString("id")) out.put(x) }
        out.put(o)
        val keep = JSONArray()
        for (i in maxOf(0, out.length() - MAX) until out.length()) keep.put(out.get(i))
        write(c, keep)
        listener?.invoke()
    }
    /** Every answer waiting, oldest first. The queue is left as it is. */
    @Synchronized fun peek(c: Context): String = read(c).toString()
    /** The page has applied and saved these: they go. */
    @Synchronized fun ack(c: Context, ids: String) {
        val drop = HashSet<String>()
        try { val a = JSONArray(ids); for (i in 0 until a.length()) drop += a.optString(i) } catch (e: Exception) { return }
        val q = read(c)
        val out = JSONArray()
        for (i in 0 until q.length()) { val x = q.optJSONObject(i) ?: continue; if (x.optString("id") !in drop) out.put(x) }
        write(c, out)
    }

    private fun read(c: Context): JSONArray = try { file(c).takeIf { it.exists() }?.let { JSONArray(it.readText()) } ?: JSONArray() } catch (e: Exception) { JSONArray() }
    private fun write(c: Context, a: JSONArray) {
        val f = file(c)
        if (a.length() == 0) { f.delete(); return }
        val tmp = File(f.path + ".tmp")
        tmp.writeText(a.toString())
        if (!tmp.renameTo(f)) { f.delete(); tmp.renameTo(f) }
    }

    /** "82.4", "82,4 kg": a weight in kg the app accepts (30 to 300), else null. Anything more ("1824") is not guessed at. */
    private val WEIGHT = Regex("^\\s*(\\d{2,3})(?:[.,](\\d{1,2}))?\\s*(?:kg)?\\s*$", RegexOption.IGNORE_CASE)
    fun kg(text: String?): Double? {
        val m = WEIGHT.matchEntire(text ?: return null) ?: return null
        val v = "${m.groupValues[1]}.${m.groupValues[2].ifEmpty { "0" }}".toDoubleOrNull() ?: return null
        return if (v in 30.0..300.0) Math.round(v * 10) / 10.0 else null
    }
}

class ActReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        if (i.action != Acts.ACTION) return
        // Writing the queue and the status file in the sync folder: off the main thread, with the broadcast held open.
        val pending = goAsync()
        Thread { try { handle(c, i) } catch (e: Exception) { Crash.note(c, e) } finally { pending.finish() } }.start()
    }
    private fun handle(c: Context, i: Intent) {
        val rid = i.getStringExtra("rid")?.takeIf { Remind.ID.matches(it) } ?: return
        val k = i.getStringExtra("k")?.takeIf { DAY.matches(it) } ?: return
        val now = System.currentTimeMillis()
        when (i.getStringExtra("act")) {
            "weight" -> {
                val typed = RemoteInput.getResultsFromIntent(i)?.getCharSequence(Acts.KG)?.toString()
                val kg = Acts.kg(typed)
                if (kg == null) {
                    // Asked again, saying why: the reply box comes back on the same notification.
                    Remind.showWith(c, rid, i.getStringExtra("title") ?: "Weigh in", "Type the weight in kg, such as 82.4.", i.getStringExtra("hash") ?: "today", "weight", k, "", "")
                    return
                }
                // Each typed weight is its own answer. The page keeps a weight already typed for that day (here or on the
                // other device) and says so, rather than guessing which of two came last.
                Acts.put(c, JSONObject().put("id", "w$now").put("kind", "weight").put("k", k).put("kg", kg).put("t", now).put("rid", rid))
                Remind.answered(c, rid, "Weight saved", "$kg kg. It goes into Health when you next open it.")
                SyncFolder.done(c, JSONArray().put(rid), now = true)
            }
            "meal" -> {
                val from = i.getStringExtra("from")?.takeIf { DAY.matches(it) } ?: return
                // One breakfast per reminder, however often the button is tapped.
                Acts.put(c, JSONObject().put("id", "m$rid").put("kind", "meal").put("m", "breakfast").put("k", k).put("from", from).put("t", now).put("rid", rid))
                val label = i.getStringExtra("label")?.take(60).orEmpty()
                // The food-log reminder stays, without the button: lunch and dinner may still be missing.
                Remind.show(c, rid, i.getStringExtra("title") ?: "Food log", "Breakfast added${if (label.isNotEmpty()) ": $label" else ", as yesterday"}. Anything else today?", "food")
            }
        }
    }
    companion object { private val DAY = Regex("^\\d{4}-\\d\\d-\\d\\d$") }
}
