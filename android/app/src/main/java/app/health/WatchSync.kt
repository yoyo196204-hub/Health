package app.health

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import androidx.core.content.ContextCompat

/**
 * Asks Gadgetbridge to fetch from the watch, instead of waiting for its own schedule. Gadgetbridge passes data to
 * Health Connect only after it has fetched, so opening Health used to show whatever its last fetch brought. Its Intent
 * API (Gadgetbridge › Settings › Developer options › Intent API; off until you turn it on) takes the request as a
 * broadcast and says when the fetch is done; the page then reads Health Connect (native.js watchSync). Nothing but the
 * request is sent, and nothing in an answer is believed beyond "read again": Health Connect stays the only source.
 */
class WatchSync(private val a: MainActivity) {
    private val done = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) { a.emit("watch-sync", "{\"state\":\"done\"}") }
    }
    init {
        // Exported, because the answer comes from another app.
        ContextCompat.registerReceiver(a, done, IntentFilter(FINISH), ContextCompat.RECEIVER_EXPORTED)
    }
    fun ask() {
        for (pkg in listOf(MainActivity.GADGETBRIDGE, MainActivity.GADGETBRIDGE_NIGHTLY)) {
            if (a.packageManager.getLaunchIntentForPackage(pkg) != null) a.sendBroadcast(Intent(ASK).setPackage(pkg))
        }
    }
    fun close() = try { a.unregisterReceiver(done) } catch (e: IllegalArgumentException) { /* never registered */ }

    private companion object {
        const val ASK = "nodomain.freeyourgadget.gadgetbridge.command.ACTIVITY_SYNC"
        const val FINISH = "nodomain.freeyourgadget.gadgetbridge.action.ACTIVITY_SYNC_FINISH"
    }
}
