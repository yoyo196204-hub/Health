package app.health

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.TimeUnit

/**
 * Reading Health Connect while the app is closed, about once an hour, so the next open starts from today's data
 * and the widget's sleep ring is right in the morning without opening the app.
 *
 * Only where Health Connect has the feature (checked first) and you allowed "access data in the background".
 * Each read is the same as the app's own sync: the days since the last read (at least 3, at most 30), no heart-rate
 * windows. Results wait in a small queue file in the app's private storage (up to 24 reads, oldest dropped first)
 * and are merged by the page, the same way as a sync, the next time it opens. Nothing is worked out here:
 * the page stays the only place that decides anything. Nothing leaves the phone (the internet is the updater's alone, Updater.kt).
 */
object HcSync {
    private const val NAME = "hc-background"
    private const val PREFS = "hcsync"
    private const val MAX = 24

    fun schedule(c: Context) {
        val req = PeriodicWorkRequestBuilder<HcWorker>(1, TimeUnit.HOURS, 20, TimeUnit.MINUTES)
            .setConstraints(Constraints.Builder().setRequiresBatteryNotLow(true).build()).build()
        WorkManager.getInstance(c).enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.KEEP, req)
    }
    fun cancel(c: Context) { WorkManager.getInstance(c).cancelUniqueWork(NAME) }

    private fun file(c: Context) = File(c.filesDir, "hc-background.json")
    private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** When Health Connect was last read, by the app or here, so the next background read covers the gap. */
    fun mark(c: Context, at: Long = System.currentTimeMillis()) = prefs(c).edit().putLong("read", at).apply()
    fun lastRead(c: Context) = prefs(c).getLong("read", 0L)

    @Synchronized fun put(c: Context, data: JSONObject) {
        val q = take(c, keep = true)
        q.put(data)
        val out = JSONArray(); for (i in maxOf(0, q.length() - MAX) until q.length()) out.put(q.get(i))
        val f = file(c); val tmp = File(f.path + ".tmp")
        tmp.writeText(out.toString()); tmp.renameTo(f)
        prefs(c).edit().putLong("last", System.currentTimeMillis()).putInt("n", out.length()).apply()
    }
    /** The reads waiting for the page, oldest first; taking them empties the queue. */
    @Synchronized fun take(c: Context, keep: Boolean = false): JSONArray {
        val f = file(c)
        val q = try { if (f.exists()) JSONArray(f.readText()) else JSONArray() } catch (e: Exception) { JSONArray() }
        if (!keep) { f.delete(); prefs(c).edit().putInt("n", 0).apply() }
        return q
    }
    /** For the page: whether background reading runs, and when it last read. */
    fun info(c: Context): String = JSONObject().put("last", prefs(c).getLong("last", 0L)).put("waiting", prefs(c).getInt("n", 0))
        .put("failed", prefs(c).getString("err", "")).toString()
    fun failed(c: Context, msg: String) = prefs(c).edit().putString("err", msg.take(200)).apply()
}

class HcWorker(c: Context, p: WorkerParameters) : CoroutineWorker(c, p) {
    override suspend fun doWork(): Result {
        val c = applicationContext
        val reader = HealthReader(c)
        return try {
            // The permission can be taken back in Health Connect at any time: then stop asking.
            if (!reader.backgroundAllowed()) { HcSync.cancel(c); return Result.success() }
            val last = HcSync.lastRead(c)
            val days = if (last == 0L) 3 else ((System.currentTimeMillis() - last) / 86_400_000L + 2).toInt().coerceIn(3, 30)
            val data = reader.readQuietly(days).put("bg", true)
            HcSync.put(c, data)
            // A kind that failed to read is asked for again: the time of the last read only moves on when all of it came in.
            if ((data.optJSONArray("errors")?.length() ?: 0) == 0) HcSync.mark(c)
            HcSync.failed(c, "")
            TodayWidget.sleepFrom(c, data)
            Result.success()
        } catch (e: Throwable) {
            HcSync.failed(c, e.message ?: e.javaClass.simpleName)
            Result.retry()
        }
    }
}
