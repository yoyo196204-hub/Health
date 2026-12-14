package app.health

import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.Executors

/**
 * Keeping two of your devices in step (a phone and a tablet) without the app ever touching the internet.
 *
 * You pick one folder on each device and keep that folder the same on both with a folder-sync app (Syncthing,
 * FolderSync, or a cloud drive's own "sync this folder"). Each device writes only its own file,
 * "Health sync - <device>.json", and reads the other devices' files from the same folder; the page (sync.js)
 * merges them record by record. Because every device writes a different file, a folder-sync app never has two
 * versions of one file to choose between. The folder itself, the small status files and the check every 15 minutes
 * while the app is closed are in SyncFolder.kt.
 */
class DeviceSync(private val a: MainActivity) {
    private val io = Executors.newSingleThreadExecutor()
    // Looking in the folder has its own thread, so it never waits behind this device writing its own (large) file.
    private val look = Executors.newSingleThreadExecutor()
    private val prefs get() = SyncFolder.prefs(a)
    private val inbox = ConcurrentLinkedQueue<String>()

    fun me(): String = SyncFolder.me(a)
    private fun myFile() = "${SyncFolder.PREFIX}${me()}.json"

    /** For the page: the folder, this device's name, the other devices' status files, and the background check. */
    fun status(): String = SyncFolder.info(a).put("folder", folderName() ?: JSONObject.NULL).put("me", me()).toString()

    fun pick() { try { a.pickSyncFolder.launch(null) } catch (e: Exception) { event(JSONObject().put("msg", "No folder picker on this device.")) } }
    fun picked(uri: Uri?) {
        if (uri == null) return
        try {
            a.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
            prefs.edit().putString("tree", uri.toString()).apply()
            SyncFolder.schedule(a)
            SyncFolder.onScreen(a)
            event(JSONObject().put("folder", folderName()).put("picked", true))
        } catch (e: Exception) { event(JSONObject().put("msg", "That folder cannot be used. Pick another, such as Documents.")) }
    }
    fun unlink() { prefs.edit().remove("tree").apply(); SyncFolder.cancel(a); event(JSONObject().put("folder", JSONObject.NULL)) }

    private fun tree(): Uri? = SyncFolder.tree(a)
    private fun folderName(): String? = tree()?.let { DocumentsContract.getTreeDocumentId(it).substringAfterLast(':').substringAfterLast('/').ifBlank { "the device's storage" } }

    /** Writes this device's file. Only this device ever writes it. */
    fun write(json: String) = io.execute {
        val t = tree() ?: return@execute
        try {
            SyncFolder.write(a, t, myFile(), json)
            event(JSONObject().put("written", System.currentTimeMillis()))
        } catch (e: Exception) { event(JSONObject().put("err", "Could not write the sync file: ${e.message}")) }
    }

    /**
     * Looks for the other devices' files. [seen] is {name: lastModified} of the copies already merged, so a file that
     * has not changed is not read again. Changed ones are read here (or taken from the copy the background check read
     * ahead) and handed to the page one at a time by take(). The other devices' status files are read too.
     */
    fun scan(seen: String) = look.execute {
        val t = tree() ?: return@execute event(JSONObject().put("folder", JSONObject.NULL))
        try {
            val known = try { JSONObject(seen) } catch (e: Exception) { JSONObject() }
            SyncFolder.seen(a, known.toString())
            val mine = myFile()
            val kids = SyncFolder.children(a, t)
            val all = JSONArray()
            var n = 0
            for (c in kids) {
                if (c.name == mine || !c.name.startsWith(SyncFolder.PREFIX) || !c.name.endsWith(".json")) continue
                all.put(JSONObject().put("name", c.name).put("at", c.modified))
                if (known.optLong(c.name, -1) == c.modified) { SyncFolder.uncache(a, c.name); continue }
                val text = SyncFolder.cachedText(a, c.name, c.modified) ?: SyncFolder.read(a, c.uri) ?: continue
                inbox.add(JSONObject().put("name", c.name).put("at", c.modified).put("text", text).toString())
                n++
            }
            val peers = JSONArray()
            for (p in SyncFolder.peers(a, t, kids)) {
                for (id in p.done) Remind.clear(a, id)
                peers.put(JSONObject().put("who", p.who).put("at", p.at).put("fg", p.fg))
            }
            event(JSONObject().put("scanned", n).put("files", all).put("peers", peers))
        } catch (e: Exception) { event(JSONObject().put("err", "Could not read the sync folder: ${e.message}")) }
    }
    fun take(): String? = inbox.poll()

    private fun event(o: JSONObject) = a.emit("devsync", o.toString())
}
