package app.health

import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.Settings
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
 * versions of one file to choose between.
 */
class DeviceSync(private val a: MainActivity) {
    private val io = Executors.newSingleThreadExecutor()
    private val prefs get() = a.getSharedPreferences("devsync", 0)
    private val inbox = ConcurrentLinkedQueue<String>()

    /** This device's name, chosen once: the phone's own name (Settings › About) and four letters so two alike differ. */
    fun me(): String {
        prefs.getString("me", null)?.let { return it }
        val base = (try { Settings.Global.getString(a.contentResolver, Settings.Global.DEVICE_NAME) } catch (e: Exception) { null })
            ?.takeIf { it.isNotBlank() } ?: "${android.os.Build.MANUFACTURER} ${android.os.Build.MODEL}"
        val clean = base.replace(Regex("[^A-Za-z0-9 ._-]"), "").trim().take(32).ifBlank { "Device" }
        val id = (1..4).map { "abcdefghjkmnpqrstuvwxyz23456789".random() }.joinToString("")
        return "$clean $id".also { prefs.edit().putString("me", it).apply() }
    }
    private fun myFile() = "$PREFIX${me()}.json"

    fun status(): String = JSONObject().put("folder", folderName() ?: JSONObject.NULL).put("me", me()).toString()

    fun pick() { try { a.pickSyncFolder.launch(null) } catch (e: Exception) { event(JSONObject().put("msg", "No folder picker on this device.")) } }
    fun picked(uri: Uri?) {
        if (uri == null) return
        try {
            a.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
            prefs.edit().putString("tree", uri.toString()).apply()
            event(JSONObject().put("folder", folderName()).put("picked", true))
        } catch (e: Exception) { event(JSONObject().put("msg", "That folder cannot be used. Pick another, such as Documents.")) }
    }
    fun unlink() { prefs.edit().remove("tree").apply(); event(JSONObject().put("folder", JSONObject.NULL)) }

    private fun tree(): Uri? {
        val u = prefs.getString("tree", null)?.let(Uri::parse) ?: return null
        return if (a.contentResolver.persistedUriPermissions.any { it.uri == u && it.isWritePermission }) u else null
    }
    private fun folderName(): String? = tree()?.let { DocumentsContract.getTreeDocumentId(it).substringAfterLast(':').substringAfterLast('/').ifBlank { "the device's storage" } }

    /** Writes this device's file. Only this device ever writes it. */
    fun write(json: String) = io.execute {
        val t = tree() ?: return@execute
        try {
            val name = myFile()
            val doc = children(t).firstOrNull { it.name == name }?.uri
                ?: DocumentsContract.createDocument(a.contentResolver, DocumentsContract.buildDocumentUriUsingTree(t, DocumentsContract.getTreeDocumentId(t)), "application/json", name)
            a.contentResolver.openOutputStream(doc!!, "wt")!!.use { it.write(json.toByteArray()) }
            event(JSONObject().put("written", System.currentTimeMillis()))
        } catch (e: Exception) { event(JSONObject().put("err", "Could not write the sync file: ${e.message}")) }
    }

    /**
     * Looks for the other devices' files. [seen] is {name: lastModified} of the copies already merged, so a file that
     * has not changed is not read again. Changed ones are read here and handed to the page one at a time by take().
     */
    fun scan(seen: String) = io.execute {
        val t = tree() ?: return@execute event(JSONObject().put("folder", JSONObject.NULL))
        try {
            val known = try { JSONObject(seen) } catch (e: Exception) { JSONObject() }
            val mine = myFile()
            val all = JSONArray()
            var n = 0
            for (c in children(t)) {
                if (c.name == mine || !c.name.startsWith(PREFIX) || !c.name.endsWith(".json")) continue
                all.put(JSONObject().put("name", c.name).put("at", c.modified))
                if (known.optLong(c.name, -1) == c.modified) continue
                val text = a.contentResolver.openInputStream(c.uri)?.use { it.readBytes().toString(Charsets.UTF_8) } ?: continue
                inbox.add(JSONObject().put("name", c.name).put("at", c.modified).put("text", text).toString()); n++
            }
            event(JSONObject().put("scanned", n).put("files", all))
        } catch (e: Exception) { event(JSONObject().put("err", "Could not read the sync folder: ${e.message}")) }
    }
    fun take(): String? = inbox.poll()

    private class Child(val name: String, val uri: Uri, val modified: Long)
    private fun children(t: Uri): List<Child> {
        val kids = DocumentsContract.buildChildDocumentsUriUsingTree(t, DocumentsContract.getTreeDocumentId(t))
        val out = ArrayList<Child>()
        a.contentResolver.query(kids, arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_LAST_MODIFIED), null, null, null)?.use { c ->
            while (c.moveToNext()) out.add(Child(c.getString(1) ?: "", DocumentsContract.buildDocumentUriUsingTree(t, c.getString(0)), if (c.isNull(2)) 0L else c.getLong(2)))
        }
        return out
    }
    private fun event(o: JSONObject) = a.emit("devsync", o.toString())

    companion object { const val PREFIX = "Health sync - " }
}
