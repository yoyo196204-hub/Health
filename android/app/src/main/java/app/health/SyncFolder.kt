package app.health

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.Settings
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * The shared sync folder, for code that runs with or without the app open: the page's own sync (DeviceSync.kt), the
 * reminders (Remind.kt) and the background check every 15 minutes (DevWorker below).
 *
 * Next to its full file ("Health sync - <device>.json", written by the page), each device keeps a small status file,
 * "Health status - <device>.json", written here: when the app was last on screen on that device, and which of today's
 * reminders are no longer needed there (weighed in, food logged). A reminder then shows only on the device you used
 * last, and one dealt with on either device is cleared on the other. Both files only ever travel through the folder
 * (a folder-sync app such as Syncthing); the app has no internet permission.
 */
object SyncFolder {
    const val PREFIX = "Health sync - "
    const val STATUS = "Health status - "
    private const val WORK = "devsync-background"
    // A device whose status has not changed still rewrites it this often, so the other device can tell it is alive.
    private const val BEAT = 3L * 3_600_000L
    private val io = Executors.newSingleThreadExecutor()

    fun prefs(c: Context) = c.getSharedPreferences("devsync", 0)

    /** This device's name, chosen once: the phone's own name (Settings › About) and four letters so two alike differ. */
    fun me(c: Context): String {
        prefs(c).getString("me", null)?.let { return it }
        val base = (try { Settings.Global.getString(c.contentResolver, Settings.Global.DEVICE_NAME) } catch (e: Exception) { null })
            ?.takeIf { it.isNotBlank() } ?: "${android.os.Build.MANUFACTURER} ${android.os.Build.MODEL}"
        val clean = base.replace(Regex("[^A-Za-z0-9 ._-]"), "").trim().take(32).ifBlank { "Device" }
        val id = (1..4).map { "abcdefghjkmnpqrstuvwxyz23456789".random() }.joinToString("")
        return "$clean $id".also { prefs(c).edit().putString("me", it).apply() }
    }

    /** The folder, while the app may still write to it. */
    fun tree(c: Context): Uri? {
        val u = prefs(c).getString("tree", null)?.let(Uri::parse) ?: return null
        return if (c.contentResolver.persistedUriPermissions.any { it.uri == u && it.isWritePermission }) u else null
    }

    class Child(val name: String, val uri: Uri, val modified: Long)
    fun children(c: Context, t: Uri): List<Child> {
        val kids = DocumentsContract.buildChildDocumentsUriUsingTree(t, DocumentsContract.getTreeDocumentId(t))
        val cols = arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_LAST_MODIFIED)
        val out = ArrayList<Child>()
        c.contentResolver.query(kids, cols, null, null, null)?.use { q ->
            while (q.moveToNext()) {
                val modified = if (q.isNull(2)) 0L else q.getLong(2)
                out.add(Child(q.getString(1) ?: "", DocumentsContract.buildDocumentUriUsingTree(t, q.getString(0)), modified))
            }
        }
        return out
    }
    fun read(c: Context, uri: Uri): String? = c.contentResolver.openInputStream(uri)?.use { it.readBytes().toString(Charsets.UTF_8) }
    /** At most [max] bytes from the start of a stream (InputStream.readNBytes needs Android 13). */
    fun head(s: java.io.InputStream, max: Int): String {
        val b = ByteArray(max)
        var n = 0
        while (n < max) {
            val r = s.read(b, n, max - n)
            if (r < 0) break
            n += r
        }
        return String(b, 0, n, Charsets.UTF_8)
    }

    /** Writes one of this device's own files, making it the first time. */
    fun write(c: Context, t: Uri, name: String, text: String, kids: List<Child>? = null, mime: String = "application/json") {
        val doc = (kids ?: children(c, t)).firstOrNull { it.name == name }?.uri
            ?: DocumentsContract.createDocument(c.contentResolver, DocumentsContract.buildDocumentUriUsingTree(t, DocumentsContract.getTreeDocumentId(t)), mime, name)
            ?: throw IllegalStateException("the folder refused a new file")
        val out = c.contentResolver.openOutputStream(doc, "wt") ?: throw IllegalStateException("the file cannot be written")
        out.use { it.write(text.toByteArray()) }
    }

    // ---------- the usage log ----------
    const val USAGE = "Health usage - "
    /**
     * The usage log the page builds (trace.js), as Markdown: into the sync folder as "Health usage - <device>.md", so a
     * folder-sync app can carry it to Google Drive or a computer, or, with no folder, into the app's private storage.
     * Written as octet-stream so no folder adds ".txt" to the name. Background threads only.
     */
    fun writeUsage(c: Context, text: String): JSONObject {
        val local = File(c.filesDir, "usage.md")
        local.writeText(text)
        val t = tree(c) ?: return JSONObject().put("where", "local").put("at", System.currentTimeMillis())
        return try {
            write(c, t, "$USAGE${me(c)}.md", text, mime = "application/octet-stream")
            JSONObject().put("where", "folder").put("file", "$USAGE${me(c)}.md").put("at", System.currentTimeMillis())
        } catch (e: Exception) {
            JSONObject().put("where", "local").put("err", e.message ?: "the sync folder could not be written").put("at", System.currentTimeMillis())
        }
    }
    fun usageWrite(c: Context, text: String, done: (JSONObject) -> Unit) = io.execute {
        done(try { writeUsage(c.applicationContext, text) } catch (e: Exception) { JSONObject().put("where", "none").put("err", e.message ?: "not written") })
    }

    // ---------- the status file ----------
    /** The app came to the screen, or left it: this device is the one in use. Written to the folder off this thread. */
    fun onScreen(c: Context) {
        val app = c.applicationContext
        prefs(app).edit().putLong("fg", System.currentTimeMillis()).apply()
        io.execute { try { writeStatus(app, force = true) } catch (e: Exception) { failed(app, e) } }
    }

    /** The reminders the page says are no longer needed (today's weigh-in done …), and those dealt with from a notification. */
    fun done(c: Context, ids: JSONArray, now: Boolean = false) {
        val have = LinkedHashSet<String>()
        prefs(c).getString("done", null)?.let { s -> try { val a = JSONArray(s); for (i in 0 until a.length()) have += a.getString(i) } catch (e: Exception) { } }
        for (i in 0 until ids.length()) ids.optString(i).takeIf { Remind.ID.matches(it) }?.let { have += it }
        // The newest 24: ids carry their day, so older ones say nothing.
        val keep = JSONArray(); have.toList().takeLast(24).forEach { keep.put(it) }
        prefs(c).edit().putString("done", keep.toString()).apply()
        val app = c.applicationContext
        val job = Runnable { try { writeStatus(app, force = false) } catch (e: Exception) { failed(app, e) } }
        // [now]: on the caller's (background) thread, for a broadcast that must finish its work before it returns.
        if (now) job.run() else io.execute(job)
    }
    fun doneIds(c: Context): JSONArray = try { JSONArray(prefs(c).getString("done", "[]")) } catch (e: Exception) { JSONArray() }

    private fun statusText(c: Context) = JSONObject().put("app", "health-status").put("v", 1).put("from", me(c))
        .put("fg", prefs(c).getLong("fg", 0L)).put("done", doneIds(c)).toString()

    /** Writes the status file when it changed, or when the last write is old (BEAT). Background threads only. */
    @Synchronized fun writeStatus(c: Context, force: Boolean, kids: List<Child>? = null) {
        val t = tree(c) ?: return
        val body = statusText(c)
        val p = prefs(c)
        if (!force && body == p.getString("wrote", null) && System.currentTimeMillis() - p.getLong("wroteAt", 0L) < BEAT) return
        // "at" goes in after the comparison, so a heartbeat is the only write of an unchanged status.
        val text = JSONObject(body).put("at", System.currentTimeMillis()).toString()
        write(c, t, "$STATUS${me(c)}.json", text, kids)
        p.edit().putString("wrote", body).putLong("wroteAt", System.currentTimeMillis()).apply()
    }

    class Peer(val who: String, val at: Long, val fg: Long, val done: Set<String>)
    /** The other devices' status files. Each is a few hundred bytes. */
    fun peers(c: Context, t: Uri, kids: List<Child>): List<Peer> {
        val mine = "$STATUS${me(c)}.json"
        val out = ArrayList<Peer>()
        for (k in kids) {
            if (k.name == mine || !k.name.startsWith(STATUS) || !k.name.endsWith(".json")) continue
            try {
                val text = c.contentResolver.openInputStream(k.uri)?.use { s -> head(s, 16_384) } ?: continue
                val o = JSONObject(text)
                if (o.optString("app") != "health-status") continue
                val d = HashSet<String>()
                val a = o.optJSONArray("done")
                if (a != null) for (i in 0 until a.length()) d += a.optString(i)
                out += Peer(o.optString("from").take(60), o.optLong("at"), o.optLong("fg"), d)
            } catch (e: Exception) { /* caught mid-copy: read next time */ }
        }
        return out
    }
    private fun keepPeers(c: Context, list: List<Peer>) {
        val a = JSONArray()
        for (p in list) a.put(JSONObject().put("who", p.who).put("at", p.at).put("fg", p.fg).put("done", JSONArray(p.done.toList())))
        prefs(c).edit().putString("peers", a.toString()).putLong("peersAt", System.currentTimeMillis()).apply()
    }
    private fun keptPeers(c: Context): List<Peer> = try {
        val a = JSONArray(prefs(c).getString("peers", "[]"))
        (0 until a.length()).map { i ->
            val o = a.getJSONObject(i)
            val d = o.optJSONArray("done")
            Peer(o.optString("who"), o.optLong("at"), o.optLong("fg"), if (d == null) emptySet() else (0 until d.length()).map { d.optString(it) }.toSet())
        }
    } catch (e: Exception) { emptyList() }

    /**
     * Whether a reminder due now should show on this device. Without a sync folder, always. With one: not when another
     * device has had the app on screen since this one did (that one is in use, and shows it), and not when another
     * device has already dealt with it. Reads the folder fresh; if it cannot, goes by what it read last.
     */
    fun shouldShow(c: Context, id: String): Boolean {
        val t = tree(c) ?: return true
        val list = try { peers(c, t, children(c, t)).also { keepPeers(c, it) } } catch (e: Exception) { keptPeers(c) }
        val fg = prefs(c).getLong("fg", 0L)
        // A minute's grace: two devices put down within a minute of each other both count as in use.
        return list.none { it.fg > fg + 60_000L || id in it.done }
    }

    // ---------- every 15 minutes, while the app is closed ----------
    fun schedule(c: Context) {
        val req = PeriodicWorkRequestBuilder<DevWorker>(15, TimeUnit.MINUTES)
            .setConstraints(Constraints.Builder().setRequiresBatteryNotLow(true).build()).build()
        WorkManager.getInstance(c).enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.KEEP, req)
    }
    fun cancel(c: Context) { WorkManager.getInstance(c).cancelUniqueWork(WORK) }

    /**
     * One background look at the folder: the status file is kept current, reminders dealt with on another device are
     * cleared here, and a newer full file from another device is read ahead into the app's private storage, so the
     * next open merges it at once. The merge itself is the page's (sync.js), as when the app is open.
     */
    fun check(c: Context) {
        val t = tree(c) ?: run { cancel(c); return }
        val kids = children(c, t)
        writeStatus(c, force = false, kids = kids)
        val list = peers(c, t, kids)
        keepPeers(c, list)
        for (p in list) for (id in p.done) Remind.clear(c, id)
        readAhead(c, kids)
        prefs(c).edit().putLong("bg", System.currentTimeMillis()).putString("bgErr", "").apply()
    }
    fun failed(c: Context, e: Exception) { prefs(c).edit().putString("bgErr", (e.message ?: e.javaClass.simpleName).take(160)).apply() }

    // ---------- read ahead ----------
    private fun cacheDir(c: Context) = File(c.filesDir, "devsync").apply { mkdirs() }
    private fun cacheFile(c: Context, name: String) = File(cacheDir(c), "${Integer.toHexString(name.hashCode())}.json")
    /** What the page has already merged: {name: lastModified}, handed over with each scan. */
    fun seen(c: Context, json: String) { val v = json.take(20_000); if (prefs(c).getString("seen", null) != v) prefs(c).edit().putString("seen", v).apply() }
    private fun readAhead(c: Context, kids: List<Child>) {
        val seen = try { JSONObject(prefs(c).getString("seen", "{}")) } catch (e: Exception) { JSONObject() }
        val cached = try { JSONObject(prefs(c).getString("cached", "{}")) } catch (e: Exception) { JSONObject() }
        val mine = "$PREFIX${me(c)}.json"
        for (k in kids) {
            if (k.name == mine || !k.name.startsWith(PREFIX) || !k.name.endsWith(".json")) continue
            if (seen.optLong(k.name, -1) == k.modified || cached.optLong(k.name, -1) == k.modified) continue
            val text = read(c, k.uri) ?: continue
            val f = cacheFile(c, k.name)
            val tmp = File(f.path + ".tmp")
            tmp.writeText(text)
            if (!tmp.renameTo(f)) { f.delete(); tmp.renameTo(f) }
            cached.put(k.name, k.modified)
        }
        prefs(c).edit().putString("cached", cached.toString()).apply()
    }
    /** A copy read ahead in the background, if it is of exactly this version of the file; else null. */
    fun cachedText(c: Context, name: String, modified: Long): String? {
        val cached = try { JSONObject(prefs(c).getString("cached", "{}")) } catch (e: Exception) { return null }
        if (cached.optLong(name, -1) != modified) return null
        return try { cacheFile(c, name).takeIf { it.exists() }?.readText() } catch (e: Exception) { null }
    }
    /** The page merged it: the copy is no longer needed. */
    fun uncache(c: Context, name: String) {
        val cached = try { JSONObject(prefs(c).getString("cached", "{}")) } catch (e: Exception) { JSONObject() }
        if (!cached.has(name)) return
        cached.remove(name)
        cacheFile(c, name).delete()
        prefs(c).edit().putString("cached", cached.toString()).apply()
    }

    /** For the page: the other devices as their status files last said, and how the background check is going. */
    fun info(c: Context): JSONObject {
        val p = prefs(c)
        val a = JSONArray()
        for (x in keptPeers(c)) a.put(JSONObject().put("who", x.who).put("at", x.at).put("fg", x.fg))
        return JSONObject().put("peers", a).put("bg", p.getLong("bg", 0L)).put("bgErr", p.getString("bgErr", "")).put("fg", p.getLong("fg", 0L))
    }
}

class DevWorker(c: Context, p: WorkerParameters) : CoroutineWorker(c, p) {
    override suspend fun doWork(): Result {
        val c = applicationContext
        // A failure is noted for the page's sync chip and tried again at the next turn, not sooner: no retry storm.
        try { SyncFolder.check(c) } catch (e: Exception) { SyncFolder.failed(c, e) }
        return Result.success()
    }
}
