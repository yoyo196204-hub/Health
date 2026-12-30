package app.health

import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Process
import android.provider.Settings
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.time.ZoneId

/**
 * Phone use late in the evening, read from Android's own usage records once you allow Usage access in Android
 * settings. Each night runs from 20:00 to 04:00 and is keyed by the morning it ends on, like sleep. Only minutes in
 * 15-minute steps and the five apps used most that night come back to the page; nothing leaves the phone (the app
 * uses the internet for updates only).
 */
class ScreenTime(private val a: MainActivity) {
    fun allowed(): Boolean = try {
        val ops = a.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
        val mode = if (Build.VERSION.SDK_INT >= 29) ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), a.packageName)
        else @Suppress("DEPRECATION") ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), a.packageName)
        mode == AppOpsManager.MODE_ALLOWED
    } catch (e: Exception) { false }

    // Android's Usage access screen, on this app where the phone allows it.
    fun open() {
        val withApp = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS, Uri.parse("package:${a.packageName}"))
        try { a.startActivity(withApp) } catch (e: Exception) {
            try { a.startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)) } catch (e2: Exception) { a.emit("screen", JSONObject().put("err", "open").toString()) }
        }
    }

    // The last `nights` nights (Android keeps detailed records for about a week), answered as the "screen" event.
    fun read(nights: Int) = Thread {
        val out = JSONObject()
        if (!allowed()) { a.emit("screen", out.put("allowed", false).toString()); return@Thread }
        try {
            val zone = ZoneId.systemDefault()
            val today = LocalDate.now(zone)
            val n = nights.coerceIn(1, 14)
            val first = today.minusDays(n.toLong())
            val from = first.atTime(20, 0).atZone(zone).toInstant().toEpochMilli()
            val to = System.currentTimeMillis()
            val um = a.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
            val home = a.packageManager.resolveActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), 0)?.activityInfo?.packageName
            val skip = setOf(a.packageName, "com.android.systemui", home)
            val bins = HashMap<LocalDate, IntArray>(); val apps = HashMap<LocalDate, HashMap<String, Long>>()
            // Adds the minutes between s and e that fall inside a night, split into its 32 steps of 15 minutes.
            fun add(pkg: String, s: Long, e: Long) {
                if (e <= s || pkg in skip) return
                var d = first.plusDays(1)
                while (!d.isAfter(today)) {
                    val n0 = d.minusDays(1).atTime(20, 0).atZone(zone).toInstant().toEpochMilli()
                    val n1 = n0 + 8 * 3_600_000L
                    val cs = maxOf(s, n0)
                    val ce = minOf(e, n1)
                    if (ce > cs) {
                        val b = bins.getOrPut(d) { IntArray(32) }
                        var t = cs
                        while (t < ce) { val i = ((t - n0) / 900_000L).toInt().coerceIn(0, 31); val stepEnd = n0 + (i + 1) * 900_000L; val u = minOf(ce, stepEnd); b[i] += ((u - t) / 1000).toInt(); t = u }
                        apps.getOrPut(d) { HashMap() }.merge(pkg, ce - cs) { x, y -> x + y }
                    }
                    d = d.plusDays(1)
                }
            }
            val ev = um.queryEvents(from, to); val e = UsageEvents.Event(); var fg: String? = null; var since = 0L
            while (ev.hasNextEvent()) {
                ev.getNextEvent(e)
                val p = e.packageName; val t = e.timeStamp
                when (e.eventType) {
                    1 -> if (p != fg) { fg?.let { add(it, since, t) }; fg = p; since = t }     // an app came to the front
                    2, 23 -> if (p == fg) { add(p, since, t); fg = null }                      // it left the front
                    16 -> { fg?.let { add(it, since, t) }; fg = null }                          // the screen went off
                }
            }
            fg?.let { add(it, since, to) }
            val pm = a.packageManager
            for ((d, b) in bins) {
                val top = JSONObject()
                apps[d].orEmpty().entries.sortedByDescending { it.value }.take(5).forEach { (p, ms) ->
                    val name = try { pm.getApplicationLabel(pm.getApplicationInfo(p, 0)).toString() } catch (x: Exception) { p.substringAfterLast('.') }
                    top.put(name.take(30), Math.round(ms / 60_000.0))
                }
                out.put(d.toString(), JSONObject().put("b", JSONArray(b.map { Math.round(it / 60.0) })).put("a", top))
            }
            a.emit("screen", JSONObject().put("allowed", true).put("nights", out).toString())
        } catch (x: Exception) { a.emit("screen", JSONObject().put("allowed", true).put("err", x.javaClass.simpleName).toString()) }
    }.start()
}
