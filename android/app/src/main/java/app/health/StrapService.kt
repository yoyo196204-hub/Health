package app.health

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder

/**
 * Keeps the app alive while the strap is connected. Without it, locking the phone or switching to another app in the
 * middle of a workout lets Android (and OxygenOS in particular) stop the app, and with it the Bluetooth link and the
 * beats not yet saved. A foreground service of the "connected device" kind is what Android asks for here: it shows one
 * quiet, ongoing notification ("Polar H9 · 132 bpm") for as long as the strap is connected, and goes away with it.
 */
class StrapService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP) { stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); return START_NOT_STICKY }
        val n = note(this, intent?.getStringExtra("name") ?: "Strap", intent?.getIntExtra("bpm", 0) ?: 0)
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
            else startForeground(ID, n)
        } catch (e: Exception) { stopSelf() }   // not allowed right now (started from the background): the session goes on as before
        // Not restarted by Android on its own: after the app is stopped, there is no strap link left to keep.
        return START_NOT_STICKY
    }

    companion object {
        private const val ID = 4242
        private const val CHANNEL = "strap"
        private const val STOP = "app.health.strap.STOP"
        private var running = false
        private var lastBpm = 0L

        private fun note(c: Context, name: String, bpm: Int): Notification {
            val nm = c.getSystemService(NotificationManager::class.java)
            if (nm.getNotificationChannel(CHANNEL) == null)
                nm.createNotificationChannel(NotificationChannel(CHANNEL, "Strap session", NotificationManager.IMPORTANCE_LOW).apply {
                    description = "Shown while the heart-rate strap is connected, so the session keeps recording with the screen off"
                    setShowBadge(false)
                })
            val open = PendingIntent.getActivity(c, 0, Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            return Notification.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat)
                .setContentTitle(if (bpm > 0) "$name · $bpm bpm" else "$name connected")
                .setContentText("Recording. Keeps going with the screen off.")
                .setContentIntent(open)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setCategory(Notification.CATEGORY_WORKOUT)
                .apply { if (Build.VERSION.SDK_INT >= 31) setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE) }
                .build()
        }

        /** The strap connected: hold the app in the foreground until it disconnects for good. */
        fun start(c: Context, name: String) {
            try {
                c.startForegroundService(Intent(c, StrapService::class.java).putExtra("name", name))
                running = true
            } catch (e: Exception) { running = false }   // Android 12+ refuses a start from the background; nothing else changes
        }

        /** The heart rate on the notification, at most every 5 seconds (no point waking the shade for each beat). */
        fun bpm(c: Context, name: String, bpm: Int) {
            if (!running || bpm <= 0) return
            val now = System.currentTimeMillis()
            if (now - lastBpm < 5000) return
            lastBpm = now
            try { c.getSystemService(NotificationManager::class.java).notify(ID, note(c, name, bpm)) } catch (e: SecurityException) { }
        }

        fun stop(c: Context) {
            if (!running) return
            running = false
            try { c.startService(Intent(c, StrapService::class.java).setAction(STOP)) } catch (e: Exception) {
                c.stopService(Intent(c, StrapService::class.java))
            }
        }
    }
}
