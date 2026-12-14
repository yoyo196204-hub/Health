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
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import javax.net.ssl.HttpsURLConnection
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.zip.ZipFile

/**
 * Updates, from GitHub or from a folder.
 *
 * From GitHub (online below): once a day when the app opens (it can be switched off) or when you tap Check, the app
 * asks GitHub for the newest release of this one repository and downloads its health.apk. It is the app's only use of
 * the internet: nothing is sent but the request itself (no data of yours, no account, no token), only https is used,
 * and only github.com and its two download hosts are ever contacted, redirects included. The page inside the app
 * still cannot reach the internet at all (MainActivity: every request it makes is answered from the app's own files).
 * Whatever is downloaded goes through the same checks as a file from a folder before it is offered, so a file that
 * is not Health, not newer, or not signed with Health's own key is thrown away however it arrived.
 *
 * From a folder: a newer `health.apk` arrives by other means (the browser's Downloads, Obtainium, a folder-sync app),
 * and this finds it there, checks it and installs it.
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
    /** The copy downloaded from GitHub, kept apart from the folder's so a look in the folder never overwrites it. */
    private val netCopy get() = File(a.cacheDir, "update-net.apk")
    private fun fileOf(v: JSONObject?) = if (v?.optString("src") == "net") netCopy else copy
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
            if (best == null) { noneOrNet(out); return@execute }
            val (t, kid) = best
            val key = "${kid.uri}|${kid.modified}"
            val seen = prefs.getString("seen", null)
            if (!force && seen == key) {
                // Checked before (also in an earlier run of the app): its verdict stands while the private copy is there.
                val kept = found ?: prefs.getString("found", null)?.let { JSONObject(it) }
                if (kept != null && copy.exists()) { found = kept; event(out.put("state", "ready").put("update", kept)); return@execute }
                if (kept == null) { noneOrNet(out); return@execute }
            }
            a.contentResolver.openInputStream(kid.uri)?.use { i -> copy.outputStream().use { o -> i.copyTo(o) } }
            val v = verify(copy)
            prefs.edit().putString("seen", key).remove("found").apply()
            if (v.optString("why").isNotEmpty()) {
                copy.delete()
                noneOrNet(out.put("skipped", JSONObject().put("file", kid.name).put("why", v.getString("why"))))
                return@execute
            }
            // A newer one already downloaded from GitHub wins over an older file in the folder.
            val net = netKept()
            if (net != null && net.optLong("code") > v.optLong("code")) { copy.delete(); found = net; event(out.put("state", "ready").put("update", net)); return@execute }
            v.put("file", kid.name).put("from", if (t == folder()) name(t) else "sync folder").put("at", kid.modified)
            found = v
            prefs.edit().putString("found", v.toString()).apply()
            event(out.put("state", "ready").put("update", v))
        } catch (e: Exception) { noneOrNet(out.put("err", e.message ?: "Could not read the folder.")) }
    }
    private fun noneOrNet(out: JSONObject) {
        val net = netKept()
        found = net
        event(if (net != null) out.put("state", "ready").put("update", net) else out.put("state", "none"))
    }
    /** The update downloaded from GitHub, while its file is still there and it is still newer than the app. */
    private fun netKept(): JSONObject? {
        val v = prefs.getString("net", null)?.let { try { JSONObject(it) } catch (e: Exception) { null } } ?: return null
        if (!netCopy.exists() || v.optLong("code") <= BuildConfig.VERSION_CODE) { prefs.edit().remove("net").apply(); netCopy.delete(); return null }
        return v
    }

    // ---------- from GitHub ----------
    fun autoOn() = prefs.getBoolean("auto", true)
    fun setAuto(on: Boolean) { prefs.edit().putBoolean("auto", on).apply(); event(JSONObject().put("auto", on)) }
    /** On opening the app: at most once a day, and only while automatic checks are on. */
    fun daily() { if (autoOn() && System.currentTimeMillis() - prefs.getLong("netAt", 0L) > 20 * 3600_000L) online(false) }

    /** Asks GitHub for the newest release, and downloads and checks its health.apk if it is newer. [asked]: you tapped Check. */
    fun online(asked: Boolean) = io.execute {
        if (busy) return@execute
        val out = JSONObject().put("auto", autoOn())
        try {
            if (asked) event(JSONObject().put("net", "checking"))
            val rel = JSONObject(String(get(LATEST, 1_000_000, "application/vnd.github+json"), Charsets.UTF_8))
            prefs.edit().putLong("netAt", System.currentTimeMillis()).apply()
            val tag = rel.optString("tag_name")
            // v3.N is built as version 100 + N (.github/workflows/android.yml): nothing is downloaded for an older one.
            val n = Regex("^v3\\.(\\d{1,7})$").find(tag)?.groupValues?.get(1)?.toLong()
            val assets = rel.optJSONArray("assets")
            val apk = (0 until (assets?.length() ?: 0)).mapNotNull { assets?.optJSONObject(it) }.firstOrNull { it.optString("name") == "health.apk" }
            if (n == null || apk == null) throw IOException("The newest release has no app in it.")
            val known = maxOf(BuildConfig.VERSION_CODE.toLong(), found?.optLong("code") ?: 0L)
            if (100 + n <= known) { event(out.put("net", "latest").put("netAt", prefs.getLong("netAt", 0L))); return@execute }
            val size = apk.optLong("size")
            if (size <= 0 || size > MAX_APK) throw IOException("The release's file is not the size of an app.")
            if (asked) event(JSONObject().put("net", "downloading"))
            val part = File(a.cacheDir, "update-net.part")
            part.writeBytes(get(apk.getString("browser_download_url"), MAX_APK, "application/octet-stream"))
            val v = verify(part)
            if (v.optString("why").isNotEmpty()) {
                part.delete()
                event(out.put("net", "error").put("err", "The download from GitHub was not offered: ${v.getString("why")}."))
                return@execute
            }
            netCopy.delete(); if (!part.renameTo(netCopy)) throw IOException("Could not keep the download.")
            v.put("file", "health.apk").put("from", "GitHub").put("src", "net").put("at", System.currentTimeMillis())
            prefs.edit().putString("net", v.toString()).apply()
            found = v
            event(out.put("net", "found").put("state", "ready").put("update", v))
        } catch (e: Exception) {
            // A check you did not ask for fails quietly (no signal, GitHub busy): the next one is tomorrow.
            if (asked) event(out.put("net", "error").put("err", "Could not check GitHub: ${e.message ?: "no connection"}"))
        }
    }

    /**
     * One https GET, following redirects only to GitHub's own hosts, and reading no more than [max] bytes. No cookies,
     * no account and nothing about you is sent.
     */
    private fun get(start: String, max: Long, accept: String): ByteArray {
        var url = URL(start)
        repeat(5) {
            if (url.protocol != "https" || url.host !in HOSTS) throw IOException("Refused to go to ${url.host}.")
            val c = url.openConnection() as HttpsURLConnection
            c.instanceFollowRedirects = false
            c.connectTimeout = 15_000; c.readTimeout = 30_000; c.useCaches = false
            c.setRequestProperty("Accept", accept)
            c.setRequestProperty("User-Agent", "Health-app")
            try {
                val code = c.responseCode
                if (code in 300..399) { url = URL(url, c.getHeaderField("Location") ?: throw IOException("Bad redirect.")); return@repeat }
                if (code != HttpURLConnection.HTTP_OK) throw IOException("GitHub answered $code.")
                if (c.contentLengthLong > max) throw IOException("Too large.")
                c.inputStream.use { i ->
                    val o = java.io.ByteArrayOutputStream()
                    val buf = ByteArray(64 * 1024); var total = 0L
                    while (true) { val k = i.read(buf); if (k < 0) break; total += k; if (total > max) throw IOException("Too large."); o.write(buf, 0, k) }
                    return o.toByteArray()
                }
            } finally { c.disconnect() }
        }
        throw IOException("Too many redirects.")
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
        val v = found
        val f = fileOf(v)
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
            PackageInstaller.STATUS_SUCCESS -> { busy = false; copy.delete(); netCopy.delete(); prefs.edit().remove("found").remove("net").apply(); event(JSONObject().put("state", "done")) }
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
        /** The one place updates come from, and the only hosts the app ever talks to (redirects included). */
        const val LATEST = "https://api.github.com/repos/yoyo196204-hub/Health/releases/latest"
        val HOSTS = setOf("api.github.com", "github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com")
        const val MAX_APK = 150L * 1024 * 1024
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
