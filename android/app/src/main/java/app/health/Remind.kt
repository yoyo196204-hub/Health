package app.health

import android.Manifest
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.RemoteInput
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.drawable.Icon
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener

/**
 * Reminders: the page works out what is due over the next week (a morning check not yet done, a waist not measured
 * this week, an evening look at the food log) and hands over the list each time the app is opened or left. Each is an
 * inexact alarm, so no special permission is needed and Android may deliver it a few minutes late to save battery.
 * The list is kept, so the alarms come back after a restart of the phone.
 *
 * Two can be answered from the notification itself, without opening the app: the weigh-in (type the weight) and
 * the food log (the same breakfast as yesterday). The answer waits in a small queue (Acts.kt) until the page opens.
 * With a sync folder, a reminder shows only on the device used last (SyncFolder.shouldShow).
 */
object Remind {
    const val CHANNEL = "reminders"
    private const val ACTION = "app.health.REMIND"
    val ID = Regex("^[a-z0-9-]{1,40}$")
    private fun prefs(c: Context) = c.getSharedPreferences("remind", 0)

    fun allowed(c: Context) = Build.VERSION.SDK_INT < 33 || c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    /**
     * Replaces every reminder with this list: {items: [{id, at, title, text, hash, act?, k?, from?}], done: [id]},
     * or the bare list. done: today's reminders no longer needed here, told to the other device through the folder.
     */
    fun plan(c: Context, json: String) {
        val root = try { JSONTokener(json).nextValue() } catch (e: Exception) { return }
        val list = (root as? JSONArray) ?: (root as? JSONObject)?.optJSONArray("items") ?: return
        (root as? JSONObject)?.optJSONArray("done")?.let { SyncFolder.done(c, it) }
        val am = c.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val old = prefs(c).getStringSet("ids", emptySet()) ?: emptySet()
        for (id in old) am.cancel(pending(c, id, null))
        val ids = HashSet<String>()
        val now = System.currentTimeMillis()
        for (i in 0 until minOf(list.length(), 30)) {
            val o = list.optJSONObject(i) ?: continue
            val id = o.optString("id").take(40)
            val at = o.optLong("at")
            if (id.isEmpty() || at <= now) continue
            ids += id
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending(c, id, o))
        }
        prefs(c).edit().putStringSet("ids", ids).putString("list", list.toString().take(40_000)).apply()
    }

    private fun pending(c: Context, id: String, o: JSONObject?): PendingIntent {
        val i = Intent(c, RemindReceiver::class.java).setAction(ACTION).setData(android.net.Uri.parse("health-remind://$id"))
        if (o != null) i.putExtra("title", o.optString("title").take(60)).putExtra("text", o.optString("text").take(240))
            .putExtra("hash", o.optString("hash").take(20)).putExtra("act", o.optString("act").take(10))
            .putExtra("k", o.optString("k").take(10)).putExtra("from", o.optString("from").take(10)).putExtra("label", o.optString("label").take(60))
        return PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    fun channel(c: Context) {
        val nm = c.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL) == null)
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Reminders", NotificationManager.IMPORTANCE_DEFAULT).apply { description = "Morning check, weigh-in, waist and food log" })
    }

    private fun builder(c: Context, id: String, title: String, text: String, hash: String): Notification.Builder {
        val open = Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP).putExtra("hash", hash)
        val tap = PendingIntent.getActivity(c, id.hashCode(), open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        return Notification.Builder(c, CHANNEL).setSmallIcon(R.drawable.ic_stat).setContentTitle(title).setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text)).setContentIntent(tap).setAutoCancel(true)
    }
    private fun post(c: Context, id: String, n: Notification) {
        try { c.getSystemService(NotificationManager::class.java).notify(id.hashCode(), n) } catch (e: SecurityException) { /* not allowed */ }
    }

    /** A plain notification: a reminder without actions, or the result of a morning check. */
    fun show(c: Context, id: String, title: String, text: String, hash: String) {
        if (!allowed(c)) return
        channel(c)
        post(c, id, builder(c, id, title, text, hash).build())
    }

    /**
     * A reminder, with the answer it allows. act "weight": type today's weight. act "meal": log the breakfast of day
     * [from] again on day [k] (label: what it was).
     */
    fun showWith(c: Context, id: String, title: String, text: String, hash: String, act: String, k: String, from: String, label: String) {
        if (!allowed(c)) return
        channel(c)
        val b = builder(c, id, title, text, hash)
        val day = Regex("^\\d{4}-\\d\\d-\\d\\d$")
        if (act == "weight" && day.matches(k)) {
            val input = RemoteInput.Builder(Acts.KG).setLabel("Weight in kg, such as 82.4").build()
            val i = Intent(c, ActReceiver::class.java).setAction(Acts.ACTION).setData(android.net.Uri.parse("health-act://weight/$id"))
                .putExtra("act", "weight").putExtra("rid", id).putExtra("k", k).putExtra("title", title).putExtra("hash", hash)
            // A typed reply has to be written into the intent, so this one must be mutable (and is explicit: only ActReceiver).
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
            val pi = PendingIntent.getBroadcast(c, ("w$id").hashCode(), i, flags)
            b.addAction(Notification.Action.Builder(Icon.createWithResource(c, R.drawable.ic_stat), "Type weight", pi).addRemoteInput(input).build())
        }
        if (act == "meal" && day.matches(k) && day.matches(from)) {
            val i = Intent(c, ActReceiver::class.java).setAction(Acts.ACTION).setData(android.net.Uri.parse("health-act://meal/$id"))
                .putExtra("act", "meal").putExtra("rid", id).putExtra("k", k).putExtra("from", from).putExtra("label", label).putExtra("title", title)
            val pi = PendingIntent.getBroadcast(c, ("m$id").hashCode(), i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            b.addAction(Notification.Action.Builder(Icon.createWithResource(c, R.drawable.ic_stat), "Same breakfast as yesterday", pi).build())
        }
        post(c, id, b.build())
    }

    /** Replaces a reminder that was answered with one line saying so, gone after a few seconds. */
    fun answered(c: Context, id: String, title: String, text: String) {
        if (!allowed(c)) return
        post(c, id, builder(c, id, title, text, "today").setTimeoutAfter(6_000).build())
    }

    /** A reminder dealt with (here or on the other device): its notification goes, and so does its alarm if still ahead. */
    fun clear(c: Context, id: String) {
        if (!ID.matches(id)) return
        try { c.getSystemService(NotificationManager::class.java).cancel(id.hashCode()) } catch (e: Exception) { }
        (c.getSystemService(Context.ALARM_SERVICE) as AlarmManager).cancel(pending(c, id, null))
    }

    /** After a restart of the phone, the alarms that are still ahead are set again. */
    fun restore(c: Context) { prefs(c).getString("list", null)?.let { plan(c, it) } }
}

class RemindReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        when (i.action) {
            Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> {
                Remind.restore(c)
                if (SyncFolder.tree(c) != null) SyncFolder.schedule(c)
            }
            else -> {
                val id = i.data?.host ?: return
                // Reading the sync folder takes a moment: off the main thread, with the broadcast held open.
                val done = goAsync()
                Thread {
                    try {
                        val show = try { SyncFolder.shouldShow(c, id) } catch (e: Exception) { true }
                        if (show) Remind.showWith(c, id, i.getStringExtra("title") ?: "Health", i.getStringExtra("text") ?: "", i.getStringExtra("hash") ?: "today",
                            i.getStringExtra("act") ?: "", i.getStringExtra("k") ?: "", i.getStringExtra("from") ?: "", i.getStringExtra("label") ?: "")
                    } finally { done.finish() }
                }.start()
            }
        }
    }
}
