package app.health

import android.content.Intent
import android.content.pm.PackageManager
import android.webkit.JavascriptInterface
import org.json.JSONObject

/**
 * window.HealthNative in the page. Calls arrive on a background thread and return at once;
 * anything slow answers later through MainActivity.emit().
 */
class Bridge(private val a: MainActivity) {
    @JavascriptInterface fun info(): String = JSONObject()
        .put("version", BuildConfig.VERSION_NAME)
        .put("zepp", a.zeppIntent() != null)
        .put("gb", a.gadgetbridgeIntent() != null)
        .put("ble", a.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE))
        .put("code", BuildConfig.VERSION_CODE).put("rotor", a.feel.rotor)
        .put("model", android.os.Build.MODEL).put("maker", android.os.Build.MANUFACTURER).put("sdk", android.os.Build.VERSION.SDK_INT)
        .put("fontScale", a.resources.configuration.fontScale.toDouble())
        .put("installed", try { a.packageManager.getPackageInfo(a.packageName, 0).lastUpdateTime } catch (e: Exception) { 0L })
        .toString()

    // The error log: a crash from the last run, once, and Copy
    @JavascriptInterface fun crashTake(): String? = Crash.take(a)
    // A field the page focused by itself (Find on the add page, a scan code) gets the keyboard: Android shows it
    // for a tap on the field, not for focus() from a script, so the page asks for it here.
    @JavascriptInterface fun keyboard() = a.main.post {
        if (!a.web.hasFocus()) a.web.requestFocus()
        (a.getSystemService(android.content.Context.INPUT_METHOD_SERVICE) as android.view.inputmethod.InputMethodManager)
            .showSoftInput(a.web, android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT)
    }
    @JavascriptInterface fun copy(text: String) = a.main.post {
        val cm = a.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
        cm.setPrimaryClip(android.content.ClipData.newPlainText("Health errors", text))
    }

    // The home-screen widget: today's figures, from the page
    @JavascriptInterface fun widget(json: String) { TodayWidget.push(a, json) }
    @JavascriptInterface fun widgetHrv(json: String) { HrvWidget.push(a, json) }

    // The native frame (Shell.kt): where the page is and Today's figures, and a toast to show over Today
    @JavascriptInterface fun shell(json: String) { if (json.length < 400_000) a.shellTake(json) }
    @JavascriptInterface fun shellToast(json: String) { if (json.length < 2_000) a.shellToast(json) }

    // Updates from GitHub or a folder (Updater.kt): check GitHub, daily checks on or off, look, pick the folder, allow installing, install
    @JavascriptInterface fun updOnline() = a.updater.online(true)
    @JavascriptInterface fun updAuto(on: Boolean) = a.updater.setAuto(on)
    @JavascriptInterface fun updAutoOn() = a.updater.autoOn()
    @JavascriptInterface fun updScan() = a.updater.scan(true)
    @JavascriptInterface fun updPick() = a.main.post { a.updater.pick() }
    @JavascriptInterface fun updForget() = a.updater.forget()
    @JavascriptInterface fun updAllow() = a.updater.allow()
    @JavascriptInterface fun updInstall() = a.updater.install()

    // Health Connect
    @JavascriptInterface fun hcStatus() = a.main.post { a.health.status() }
    @JavascriptInterface fun hcRequest() = a.main.post { a.health.request() }
    @JavascriptInterface fun hcRead(json: String) = a.main.post { a.health.read(json) }
    @JavascriptInterface fun hcWriteWeights(json: String) = a.main.post { a.health.writeWeights(json) }

    // The heart-rate strap
    @JavascriptInterface fun bleConnect(id: String) = a.main.post { a.strap.connect(id.ifBlank { null }) }
    @JavascriptInterface fun bleAuto(id: String) = a.main.post { if (id.isNotBlank()) a.strap.auto(id) }
    @JavascriptInterface fun bleDisconnect() = a.main.post { a.strap.disconnect() }
    @JavascriptInterface fun bleForget() = a.main.post { a.strap.disconnect() }
    @JavascriptInterface fun keepAwake(on: Boolean) { a.keepAwake(on) }

    // Files, sharing and the daily backup
    @JavascriptInterface fun saveFile(name: String, mime: String, text: String) = a.main.post { a.files.save(name, text, mime) }
    /** An export of your data: read back after writing and compared with [sum] (Files.sum). */
    @JavascriptInterface fun saveFileChecked(name: String, mime: String, text: String, sum: String) = a.main.post { a.files.save(name, text, mime, sum) }
    @JavascriptInterface fun backupStatus(): String = JSONObject().put("folder", a.files.folderName() ?: JSONObject.NULL).toString()
    @JavascriptInterface fun backupPick() = a.main.post { a.files.pickFolder() }
    @JavascriptInterface fun backupWrite(json: String, manual: Boolean, sum: String) { a.files.backup(json, manual, sum) }
    @JavascriptInterface fun share(title: String, text: String) = a.main.post {
        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, title).putExtra(Intent.EXTRA_TEXT, text)
        try { a.startActivity(Intent.createChooser(send, title)) } catch (e: Exception) { /* nothing to share with */ }
    }
    // Two devices in step through one folder that a folder-sync app keeps the same on both (DeviceSync.kt)
    // The usage log as a file, never sent anywhere: the sync folder, else the app's own storage (SyncFolder.writeUsage)
    @JavascriptInterface fun usageWrite(text: String) { if (text.length < 2_000_000) SyncFolder.usageWrite(a, text) { a.emit("usagefile", it.toString()) } }

    @JavascriptInterface fun devStatus(): String = a.devsync.status()
    @JavascriptInterface fun devPick() = a.main.post { a.devsync.pick() }
    @JavascriptInterface fun devUnlink() { a.devsync.unlink() }
    @JavascriptInterface fun devWrite(json: String) { a.devsync.write(json) }
    @JavascriptInterface fun devScan(seen: String) { a.devsync.scan(seen) }
    @JavascriptInterface fun devTake(): String? = a.devsync.take()

    // openGym: its backup folder, read each time the app opens; Health's plan file written next to it
    @JavascriptInterface fun ogStatus(): String = a.og.status()
    @JavascriptInterface fun ogPick() = a.main.post { a.og.pick() }
    @JavascriptInterface fun ogUnlink() { a.og.unlink() }
    @JavascriptInterface fun ogCheck(seen: String) { a.og.check(seen) }
    @JavascriptInterface fun ogTake(): String? = a.og.take()
    @JavascriptInterface fun ogWrite(name: String, text: String) { a.og.write(name, text) }
    @JavascriptInterface fun openOpenGym() { a.og.open() }
    // Haptics (played straight away, from this thread), the private copy and the theme
    // Late-evening phone use beside sleep (ScreenTime.kt): whether Usage access is allowed, its settings screen, a read.
    private val screen by lazy { ScreenTime(a) }
    @JavascriptInterface fun scrAllowed(): Boolean = screen.allowed()
    @JavascriptInterface fun scrOpen() = a.main.post { screen.open() }
    @JavascriptInterface fun scrRead(nights: Int) = screen.read(nights)

    @JavascriptInterface fun haptic(kind: String): Boolean { a.feel.haptic(kind); return true }
    // Reminders: the page's list of what is due, and the notification permission
    @JavascriptInterface fun remind(json: String) { Remind.plan(a, json) }
    @JavascriptInterface fun remindAllowed(): Boolean = Remind.allowed(a)
    @JavascriptInterface fun remindAsk() = a.main.post { a.askNotifications() }
    // A notification now: the result of a morning check finished with the screen off
    @JavascriptInterface fun notifyNow(id: String, title: String, text: String, hash: String) {
        if (Remind.ID.matches(id)) Remind.show(a, id, title.take(60), text.take(240), hash.takeIf { Regex("^[a-z-]{1,20}$").matches(it) } ?: "today")
    }
    // Answers given from a notification while the app was closed (Acts.kt): read, then dropped once saved
    @JavascriptInterface fun actPeek(): String = Acts.peek(a)
    @JavascriptInterface fun actAck(ids: String) { Acts.ack(a, ids) }
    @JavascriptInterface fun mirrorRead(): String? = a.feel.mirrorRead()
    @JavascriptInterface fun mirrorWrite(json: String) { a.feel.mirrorWrite(json) }
    // The vault: your data as files in the app's private storage (Vault.kt)
    @JavascriptInterface fun vaultRead(): String? = a.vault.read()
    @JavascriptInterface fun vaultWrite(json: String, seq: Double) { if (a.host.on) a.host.fromPage(json) else a.vault.write(json, seq.toLong()) }
    /** The page has read what the core saved, up to this save number (store.js NEV.core). */
    @JavascriptInterface fun coreRead(seq: Double) { a.host.pageRead(seq.toLong()) }
    /** The small things the page kept in its own storage (what is folded, what was seen), for the core. */
    @JavascriptInterface fun localKeep(json: String) { a.vault.localKeep(json) }
    @JavascriptInterface fun vaultFlush() { a.vault.flush() }
    @JavascriptInterface fun vaultPoints(): String = a.vault.points()
    @JavascriptInterface fun vaultPoint(kind: String, name: String): String? = a.vault.point(kind, name)
    @JavascriptInterface fun vaultStats(): String = a.vault.stats()
    // The native engine's read of your data, checked against the web engine's (engine/Handover.kt)
    @JavascriptInterface fun vaultHandoverDue(): Boolean = a.vault.handoverDue()
    // Compared off the page's thread, which would stand still for a second or more; the answer comes as "handover", and the
    // core starts once it is known.
    @JavascriptInterface fun vaultHandover(raw: String, web: String): String { Thread { a.emit("handover", a.vault.handover(raw, web)); a.host.begin() }.start(); return "" }
    // Copies kept before a sync, an import or a clean-up, several at once, so an undo never wipes an older one
    @JavascriptInterface fun snapAdd(json: String, sync: Boolean): String? = a.vault.snapAdd(json, sync)
    @JavascriptInterface fun snapList(): String = a.vault.snapList()
    @JavascriptInterface fun snapGet(name: String): String? = a.vault.snapGet(name)
    @JavascriptInterface fun recPut(id: String, json: String) { a.vault.recPut(id, json) }
    @JavascriptInterface fun recDel(id: String) { a.vault.recDel(id) }
    @JavascriptInterface fun recAll(): String = a.vault.recAll()
    @JavascriptInterface fun recBin(): String = a.vault.binAll()
    // The phone: battery-optimisation exemption, and whether it is on ring (sounds) 
    @JavascriptInterface fun batteryFree(): Boolean = a.batteryFree()
    @JavascriptInterface fun batteryAsk() { a.askBattery() }
    @JavascriptInterface fun ringer(): String = a.ringer()
    @JavascriptInterface fun audio(): String = a.audio()
    // Health Connect read while the app was closed (HcSync.kt): the reads waiting, taken once, and the status
    @JavascriptInterface fun hcBgTake(): String = HcSync.take(a).toString()
    @JavascriptInterface fun hcBgInfo(): String = HcSync.info(a)
    @JavascriptInterface fun setTheme(dark: Boolean, mode: String) { a.setTheme(dark, mode) }
    // Gadgetbridge asked to fetch from the watch now (WatchSync.kt); it answers with a "watch-sync" event
    @JavascriptInterface fun watchSync() = a.main.post { a.watch.ask() }
    @JavascriptInterface fun openZepp() = a.main.post { a.zeppIntent()?.let { try { a.startActivity(it) } catch (e: Exception) { } } }
    @JavascriptInterface fun openGadgetbridge() = a.main.post { a.gadgetbridgeIntent()?.let { try { a.startActivity(it) } catch (e: Exception) { } } }
}
