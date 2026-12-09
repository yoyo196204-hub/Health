package app.health

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.Settings
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.zip.ZipFile

/**
 * Updates without the internet. The app has no internet permission, so it never downloads anything: a newer
 * `health.apk` arrives in a folder by other means (the browser's Downloads, Obtainium, a folder-sync app), and this
 * finds it there, checks it and installs it.
 *
 * Where it looks: a folder you pick once for updates (usually Download), and the sync folder (SyncFolder.kt).
 * What it checks, on a private copy (the file in the folder could change under it): the package is this app, its
 * version is newer than the one running, and it is signed with the app's one permanent certificate (CERT below, the
 * same fingerprint the GitHub build checks before publishing). Anything else is never offered.
 * The release notes are read from the APK itself (assets/www/release.js, written by the build).
 * The install is a PackageInstaller session: the copy is streamed in with progress, Android asks you to confirm, and
 * the result comes back to InstallResult below. On success Android restarts the app as the new version.
 */
class Updater(private val a: MainActivity) {
    private val io = Executors.newSingleThreadExecutor()
    private val prefs = a.getSharedPreferences("updates", 0)
    private val copy get() = File(a.cacheDir, "update.apk")
    @Volatile private var found: JSONObject? = null
    @Volatile private var busy = false

    private fun event(j: JSONObject) = a.emit("update", j.toString())

    // ---------- where to look ----------
    fun pick() {
        // Opened at Download, where a browser saves the file.
        val start = DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:Download")
        try { a.pickUpdateFolder.launch(start) } catch (e: Exception) { event(JSONObject().put("err", "No folder picker on this device.")) }
    }
    fun picked(uri: Uri?) {
        if (uri == null) return
        try {
            a.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            prefs.edit().putString("tree", uri.toString()).remove("seen").apply()
            scan(true)
        } catch (e: Exception) { event(JSONObject().put("err", "That folder cannot be read. Pick Download.")) }
    }
    fun forget() { prefs.edit().remove("tree").remove("seen").remove("found").apply(); found = null; copy.delete(); scan(true) }

    private fun folder(): Uri? {
        val u = prefs.getString("tree", null)?.let(Uri::parse) ?: return null
        return if (a.contentResolver.persistedUriPermissions.any { it.uri == u && it.isReadPermission }) u else null
    }
    private fun name(t: Uri) = DocumentsContract.getTreeDocumentId(t).substringAfterLast(':').substringAfterLast('/').ifBlank { "Internal storage" }

    // ---------- finding and checking ----------
    /** Looks in both folders. A file already checked (same place, size and date) is not copied and checked again. */
    fun scan(force: Boolean = false) = io.execute {
        if (busy) return@execute
        val out = JSONObject().put("folder", folder()?.let(::name) ?: JSONObject.NULL).put("sync", SyncFolder.tree(a) != null)
            .put("code", BuildConfig.VERSION_CODE).put("canInstall", canInstall())
        try {
            val cands = listOfNotNull(folder(), SyncFolder.tree(a)).flatMap { t ->
                SyncFolder.children(a, t).filter { Regex("(?i)^health.*\\.apk$").matches(it.name) }.map { t to it }
            }.sortedByDescending { it.second.modified }
            val best = cands.firstOrNull()
            if (best == null) { found = null; event(out.put("state", "none")); return@execute }
            val (t, kid) = best
            val key = "${kid.uri}|${kid.modified}"
            val seen = prefs.getString("seen", null)
            if (!force && seen == key) {
                // Checked before (also in an earlier run of the app): its verdict stands while the private copy is there.
                val kept = found ?: prefs.getString("found", null)?.let { JSONObject(it) }
                if (kept != null && copy.exists()) { found = kept; event(out.put("state", "ready").put("update", kept)); return@execute }
                if (kept == null) { event(out.put("state", "none")); return@execute }
            }
            a.contentResolver.openInputStream(kid.uri)?.use { i -> copy.outputStream().use { o -> i.copyTo(o) } }
            val v = verify(copy)
            prefs.edit().putString("seen", key).remove("found").apply()
            if (v.optString("why").isNotEmpty()) {
                found = null; copy.delete()
                event(out.put("state", "none").put("skipped", JSONObject().put("file", kid.name).put("why", v.getString("why"))))
                return@execute
            }
            v.put("file", kid.name).put("from", if (t == folder()) name(t) else "sync folder").put("at", kid.modified)
            found = v
            prefs.edit().putString("found", v.toString()).apply()
            event(out.put("state", "ready").put("update", v))
        } catch (e: Exception) { found = null; event(out.put("state", "none").put("err", e.message ?: "Could not read the folder.")) }
    }

    /** What the copy is, or why it is not offered. */
    private fun verify(f: File): JSONObject {
        val pm = a.packageManager
        val flags = PackageManager.GET_SIGNING_CERTIFICATES
        val pi = (if (android.os.Build.VERSION.SDK_INT >= 33) pm.getPackageArchiveInfo(f.path, PackageManager.PackageInfoFlags.of(flags.toLong()))
            else @Suppress("DEPRECATION") pm.getPackageArchiveInfo(f.path, flags)) ?: return JSONObject().put("why", "not an app")
        pi.applicationInfo?.let { it.sourceDir = f.path; it.publicSourceDir = f.path }
        if (pi.packageName != a.packageName) return JSONObject().put("why", "another app (${pi.packageName})")
        val certs = pi.signingInfo?.let { if (it.hasMultipleSigners()) it.apkContentsSigners else it.signingCertificateHistory } ?: emptyArray()
        val sums = certs.map { sha256(it.toByteArray()) }
        if (CERT !in sums) return JSONObject().put("why", "not signed with Health's key")
        val code = pi.longVersionCode
        if (code <= BuildConfig.VERSION_CODE) return JSONObject().put("why", "not newer (${pi.versionName})")
        val out = JSONObject().put("name", pi.versionName ?: "").put("code", code).put("size", f.length())
        try {
            ZipFile(f).use { z ->
                z.getEntry("assets/www/release.js")?.let { e ->
                    val js = z.getInputStream(e).use { SyncFolder.head(it, 200_000) }
                    Regex("const RELEASE = (\\{.*\\});").find(js)?.groupValues?.get(1)?.let { out.put("release", JSONObject(it)) }
                }
            }
        } catch (e: Exception) { /* notes are a nicety; the check above is what matters */ }
        return out
    }

    // ---------- installing ----------
    fun canInstall() = a.packageManager.canRequestPackageInstalls()
    fun allow() = a.main.post {
        try { a.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${a.packageName}"))) }
        catch (e: Exception) { event(JSONObject().put("err", "Allow it in Settings › Apps › Special app access › Install unknown apps.")) }
    }

    fun install() = io.execute {
        val f = copy
        val v = found
        if (busy || v == null || !f.exists()) { event(JSONObject().put("state", "none").put("err", "The update file has gone. Look again.")); return@execute }
        // Checked again on the very file that is installed.
        val again = verify(f)
        if (again.optString("why").isNotEmpty() || again.optLong("code") != v.optLong("code")) { found = null; f.delete(); event(JSONObject().put("state", "none").put("err", "The update file changed; it was not installed.")); return@execute }
        if (!canInstall()) { event(JSONObject().put("state", "allow")); return@execute }
        busy = true
        try {
            val pi = a.packageManager.packageInstaller
            val p = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
                setAppPackageName(a.packageName)
                setSize(f.length())
                if (android.os.Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
                if (android.os.Build.VERSION.SDK_INT >= 26) setInstallReason(android.content.pm.PackageManager.INSTALL_REASON_USER)
            }
            val id = pi.createSession(p)
            pi.openSession(id).use { s ->
                val total = f.length().coerceAtLeast(1)
                var done = 0L; var last = -1
                s.openWrite("health.apk", 0, f.length()).use { o ->
                    f.inputStream().use { i ->
                        val buf = ByteArray(256 * 1024)
                        while (true) {
                            val n = i.read(buf); if (n < 0) break
                            o.write(buf, 0, n); done += n
                            val pc = (done * 100 / total).toInt()
                            if (pc != last) { last = pc; a.emit("updprog", JSONObject().put("p", pc / 100.0).toString()) }
                        }
                    }
                    s.fsync(o)
                }
                val back = Intent(a, InstallResult::class.java).setAction("app.health.INSTALLED").setPackage(a.packageName)
                val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (android.os.Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
                s.commit(PendingIntent.getBroadcast(a, id, back, flags).intentSender)
            }
            event(JSONObject().put("state", "installing"))
        } catch (e: Exception) {
            busy = false
            event(JSONObject().put("state", "ready").put("update", v).put("err", "Android would not take the update: ${e.message ?: "unknown error"}"))
        }
    }

    /** From InstallResult: Android's answer. */
    fun result(status: Int, msg: String?, confirm: Intent?) {
        when (status) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                if (confirm != null) a.main.post { try { a.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (e: Exception) { } }
                event(JSONObject().put("state", "confirm"))
            }
            PackageInstaller.STATUS_SUCCESS -> { busy = false; copy.delete(); prefs.edit().remove("found").apply(); event(JSONObject().put("state", "done")) }
            else -> {
                busy = false
                val why = when (status) {
                    PackageInstaller.STATUS_FAILURE_ABORTED -> "Cancelled. Nothing changed."
                    PackageInstaller.STATUS_FAILURE_STORAGE -> "Not enough free space on the phone."
                    PackageInstaller.STATUS_FAILURE_CONFLICT, PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> "Android refused it: ${msg ?: "conflict"}."
                    PackageInstaller.STATUS_FAILURE_BLOCKED -> "Blocked by the phone's settings."
                    else -> msg ?: "It did not install."
                }
                event(JSONObject().put("state", "ready").put("update", found).put("err", why))
            }
        }
    }

    companion object {
        /** SHA-256 of the permanent key's certificate (README, .github/workflows/android.yml). */
        const val CERT = "7d9dfafd9fdd0be3d8713a9730657676c9ce219d145b72a0abc0deba682c6650"
        @Volatile var live: Updater? = null
        fun sha256(b: ByteArray) = MessageDigest.getInstance("SHA-256").digest(b).joinToString("") { "%02x".format(it) }
    }
}

/** PackageInstaller reports here: waiting for you to confirm, installed, or why not. */
class InstallResult : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        val status = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        val confirm = if (android.os.Build.VERSION.SDK_INT >= 33) i.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
            else @Suppress("DEPRECATION") i.getParcelableExtra(Intent.EXTRA_INTENT)
        val u = Updater.live
        if (u != null) u.result(status, i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE), confirm)
        else if (status == PackageInstaller.STATUS_PENDING_USER_ACTION && confirm != null) {
            try { c.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (e: Exception) { }
        }
    }
}
