package app.health

import android.content.Context
import app.health.engine.Experiments
import app.health.engine.Facts
import app.health.engine.Foods
import app.health.engine.Front
import app.health.engine.Handover
import app.health.engine.HeartView
import app.health.engine.InsightsView
import app.health.engine.Insights
import app.health.engine.Json
import app.health.engine.Model
import app.health.engine.Store
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.concurrent.Executors

/**
 * Today worked out by the app's own engine (engine/Front.kt) from the saved data, with no page involved. It is used
 * only once the handover (engine/Handover.kt) has shown that the engine reads the data exactly as the page does.
 *
 * It draws Today the moment the app opens, before the page has loaded. After that the page's Today is still the one
 * shown, and each one is checked against the engine's: the count and the last differences are kept for Data checks,
 * so the move to a page-free app rests on your own days, not only on the test scenes. Food is the same: the engine's
 * Food for today is ready before the Food tab is first opened, and each Food the page draws is checked against it.
 * Each Heart the page draws is checked the same way (engine/HeartView.kt), and so are Insights and You (engine/InsightsView.kt).
 */
class NativeToday(private val ctx: Context, private val vault: Vault, private val strapOn: () -> Boolean) {
    private val io = Executors.newSingleThreadExecutor()
    private val assets = ctx.assets
    private val file = File(ctx.filesDir, "vault/today-check.json")
    private val foodFile = File(ctx.filesDir, "vault/food-check.json")
    private val heartFile = File(ctx.filesDir, "vault/heart-check.json")
    private val insightsFile = File(ctx.filesDir, "vault/insights-check.json")
    private val youFile = File(ctx.filesDir, "vault/you-check.json")
    @Volatile private var foods: Foods? = null
    private val library by lazy { Foods() }

    /** The food lists the page ships (products.js, whole.js, indb.js), read once; the library alone if any is missing. */
    private fun foods(): Foods = foods ?: run {
        fun list(name: String, key: String) = try {
            Foods.listText(assets.open("www/$name").bufferedReader().use { it.readText() }, key)
        } catch (e: Exception) { null }
        Foods(list("products.js", "OFFDB"), list("whole.js", "ONDB"), list("indb.js", "INDBD"))
    }.also { foods = it }

    /** The engine over the saved data at a minute, or null while the handover is not done. */
    private fun facts(at: ZonedDateTime, lists: Boolean): Facts? {
        if (vault.handoverDue()) return null
        val raw = vault.read() ?: return null
        val S = Store.sanitize(Json.parse(raw))
        val M = Model(S, at.toLocalDate().toString(), at.toInstant().toEpochMilli(), at.hour * 60 + at.minute, if (lists) foods() else library, strapOn())
        return Facts(Experiments(Insights(M, at.zone)))
    }
    private fun front(at: ZonedDateTime, lists: Boolean): Front? = facts(at, lists)?.let(::Front)

    /** Heart as the page's shellHeart gives it, with what only the phone knows in [dev]. */
    fun heart(at: ZonedDateTime = ZonedDateTime.now(), dev: HeartView.Dev): Map<String, Any?>? = facts(at, false)?.let { HeartView(it).heart(dev) }

    /** A Heart the page drew, checked against the engine's. The strap, the sync line and a pull to refresh are the
     *  phone's own and are taken from the page; whether the watch app is installed comes from [zepp] and [gb]. */
    fun checkHeart(page: JSONObject, zepp: Boolean, gb: Boolean) {
        if (waitingHeart.getAndSet(page) == null) io.execute { waitingHeart.getAndSet(null)?.let { compareHeart(it, zepp, gb) } }
    }
    private val waitingHeart = java.util.concurrent.atomic.AtomicReference<JSONObject?>(null)
    @Suppress("UNCHECKED_CAST")
    private fun compareHeart(page: JSONObject, zepp: Boolean, gb: Boolean) {
        try {
            val want = Json.parse(page.toString()) as Map<String, Any?>
            val sync = want["sync"] as? Map<String, Any?>
            val screen = (want["sleep"] as? Map<*, *>)?.get("screen") as? Map<*, *>
            val dev = HeartView.Dev(native = sync != null, sub = want["sub"] as? String ?: "rec", zepp = zepp, gb = gb,
                scr = if (screen == null) null else if (screen.containsKey("ask")) "ask" else "on",
                trend = want["trend"] as? String ?: "hrv", pulling = want["pulling"] == true,
                strap = want["strap"] as? Map<String, Any?> ?: emptyMap(), sync = sync)
            val now = ZonedDateTime.now(ZoneId.systemDefault())
            // Health Connect's permissions are the page's to know; both ways are tried, and the minute before, across a turn.
            var d = diff(want, heart(now, dev.copy(granted = true)) ?: return)
            for ((t, g) in listOf(now to false, now.minusMinutes(1) to true, now.minusMinutes(1) to false)) {
                if (d.isEmpty()) break
                heart(t, dev.copy(granted = g))?.let { b -> if (diff(want, b).isEmpty()) d = emptyList() }
            }
            note(heartFile, d)
        } catch (e: Throwable) { note(heartFile, listOf("the engine failed: ${e.javaClass.simpleName} ${e.message ?: ""}".trim())) }
    }

    /** Insights and You as the engine works them out, with what only the phone knows in [dev]. */
    fun insightsView(at: ZonedDateTime = ZonedDateTime.now()): InsightsView? = facts(at, false)?.let(::InsightsView)

    /** The Insights or You the page drew, checked against the engine's. The data checks' count, the backup folder, whether
     *  Health Connect is allowed, the version and build, an update due and openGym's plan are the phone's, sent with them. */
    fun checkInsightsYou(msg: JSONObject) {
        if (waitingIY.getAndSet(msg) == null) io.execute { waitingIY.getAndSet(null)?.let(::compareInsightsYou) }
    }
    private val waitingIY = java.util.concurrent.atomic.AtomicReference<JSONObject?>(null)
    @Suppress("UNCHECKED_CAST")
    private fun compareInsightsYou(msg: JSONObject) {
        val ph = msg.optJSONObject("phone") ?: return
        val ins = msg.optJSONObject("insights"); val you = msg.optJSONObject("you")
        val ck = ph.optJSONObject("ck") ?: JSONObject()
        val dev = InsightsView.Dev(native = true, sub = ins?.optString("sub") ?: "brief",
            ck = InsightsView.Checks(ck.optInt("bad"), ck.optInt("look"), ck.optInt("ok"), ck.optInt("na")),
            backupFolder = ph.optBoolean("backup"), synced = ph.optBoolean("synced"), version = ph.optString("version"), build = ph.optString("build"),
            updateDue = ph.optBoolean("update"), ogStale = ph.optBoolean("og"))
        for ((page, file, f) in listOf(Triple(ins, insightsFile, { v: InsightsView -> v.insights(dev) }), Triple(you, youFile, { v: InsightsView -> v.you(dev) }))) {
            if (page == null) continue
            try {
                val want = Json.parse(page.toString()) as Map<String, Any?>
                val now = ZonedDateTime.now(ZoneId.systemDefault())
                // The minute before too, across a turn of the clock between the page's drawing and this.
                var d = diff(want, f(insightsView(now) ?: continue))
                if (d.isNotEmpty()) insightsView(now.minusMinutes(1))?.let { if (diff(want, f(it)).isEmpty()) d = emptyList() }
                note(file, d)
            } catch (e: Throwable) { note(file, listOf("the engine failed: ${e.javaClass.simpleName} ${e.message ?: ""}".trim())) }
        }
    }

    /** Today's figures as the page's shellToday gives them, or null while the handover is not done. */
    fun work(at: ZonedDateTime = ZonedDateTime.now(), lists: Boolean = true): Map<String, Any?>? = front(at, lists)?.today()

    /** Food for a day as the page's shellFood gives it (the summary open or folded as the page keeps it). */
    fun food(at: ZonedDateTime = ZonedDateTime.now(), lists: Boolean = true, day: String? = null, open: Boolean = true): Map<String, Any?>? =
        front(at, lists)?.let { it.food(day ?: at.toLocalDate().toString(), open) }

    /** Today's Food from the engine, handed to [show] ready for the Food tab before the page has drawn it. */
    fun firstFood(show: (JSONObject) -> Unit) = io.execute {
        try { food(lists = false)?.let { show(json(it) as JSONObject) } } catch (e: Throwable) { Crash.note(ctx, e) }
    }

    /** A Food the page drew, checked against the engine's for the same day. The card that settles just after an action
     *  (done, with Undo) is the page's own state, so a Food showing it is not checked. */
    fun checkFood(page: JSONObject) {
        if (page.optJSONObject("due")?.optBoolean("done") == true) return
        if (waitingFood.getAndSet(page) == null) io.execute { waitingFood.getAndSet(null)?.let { compareFood(it) } }
    }
    private val waitingFood = java.util.concurrent.atomic.AtomicReference<JSONObject?>(null)
    private fun compareFood(page: JSONObject) {
        try {
            val want = Json.parse(page.toString()) as Map<*, *>
            val day = want["k"] as? String ?: return
            val open = (want["sum"] as? Map<*, *>)?.get("open") as? Boolean ?: true
            val now = ZonedDateTime.now(ZoneId.systemDefault())
            var d = diff(want, food(now, true, day, open) ?: return)
            for ((t, lists) in listOf(now to false, now.minusMinutes(1) to true, now.minusMinutes(1) to false)) {
                if (d.isEmpty()) break
                food(t, lists, day, open)?.let { b -> if (diff(want, b).isEmpty()) d = emptyList() }
            }
            note(foodFile, d)
        } catch (e: Throwable) { note(foodFile, listOf("the engine failed: ${e.javaClass.simpleName} ${e.message ?: ""}".trim())) }
    }

    /** At the app's start: Today from the engine, handed to [show] as the page would hand it over. */
    fun first(show: (JSONObject) -> Unit) = io.execute {
        try { work(lists = false)?.let { show(json(it) as JSONObject) } } catch (e: Throwable) { Crash.note(ctx, e) }
    }

    /** A Today the page drew, checked against the engine's at the same minute (or the minute before, across a turn). */
    fun check(page: JSONObject) { if (waiting.getAndSet(page) == null) io.execute { waiting.getAndSet(null)?.let { compare(it) } } }
    private val waiting = java.util.concurrent.atomic.AtomicReference<JSONObject?>(null)
    private fun compare(page: JSONObject) {
        try {
            val want = Json.parse(page.toString())
            val now = ZonedDateTime.now(ZoneId.systemDefault())
            val a = work(now) ?: return
            var d = diff(want, a)
            // The minute may have turned between the two, and the page reads the packed and whole foods in only once
            // Add food has opened, so its protein ideas can come from the built-in list alone.
            for ((t, lists) in listOf(now to false, now.minusMinutes(1) to true, now.minusMinutes(1) to false)) {
                if (d.isEmpty()) break
                work(t, lists)?.let { b -> if (diff(want, b).isEmpty()) d = emptyList() }
            }
            note(file, d)
        } catch (e: Throwable) { note(file, listOf("the engine failed: ${e.javaClass.simpleName} ${e.message ?: ""}".trim())) }
    }

    /** What has been checked so far, for Data checks (Vault.stats). */
    fun last(f: File = file): JSONObject? = try { if (f.exists()) JSONObject(f.readText()) else null } catch (e: Exception) { null }

    private fun note(file: File, diffs: List<String>) {
        // Counted afresh for each app version, so a fixed difference stops showing.
        val ver = "${BuildConfig.VERSION_NAME}+${BuildConfig.VERSION_CODE}"
        val o = last(file)?.takeIf { it.optString("version") == ver } ?: JSONObject().put("version", ver)
        val n = o.optInt("n") + 1; val same = o.optInt("same") + if (diffs.isEmpty()) 1 else 0
        o.put("n", n).put("same", same).put("at", System.currentTimeMillis())
        if (diffs.isNotEmpty()) o.put("diffAt", System.currentTimeMillis()).put("diffs", JSONArray(diffs.take(8)))
        try { Handover.atomic(file, o.toString()) } catch (e: Exception) { }
    }

    companion object {
        /** Differences between the page's Today and the engine's, numbers equal to 1e-9 of their size. */
        fun diff(want: Any?, got: Any?, path: String = "$", out: MutableList<String> = ArrayList()): List<String> {
            if (out.size >= 8) return out
            when {
                want is Map<*, *> && got is Map<*, *> -> {
                    for (k in want.keys) if (!got.containsKey(k)) out.add("$path.$k: missing") else diff(want[k], got[k], "$path.$k", out)
                    for (k in got.keys) if (!want.containsKey(k)) out.add("$path.$k: extra")
                }
                want is List<*> && got is List<*> ->
                    if (want.size != got.size) out.add("$path: ${want.size} items against ${got.size}")
                    else want.indices.forEach { diff(want[it], got[it], "$path[$it]", out) }
                want is Number && got is Number -> { val a = want.toDouble(); val b = got.toDouble()
                    if (Math.abs(a - b) > 1e-9 * maxOf(1.0, Math.abs(a))) out.add("$path: $a against $b") }
                want != got -> out.add("$path: ${short(want)} against ${short(got)}")
            }
            return out
        }
        private fun short(v: Any?) = when (v) { null -> "null"; is Map<*, *> -> "an object"; is List<*> -> "a list"; is String -> "\"${v.take(40)}\""; else -> v.toString() }

        /** Plain JSON as the page writes it: a whole number has no ".0", so the screen reads it the same way. */
        fun json(v: Any?): Any = when (v) {
            null -> JSONObject.NULL
            is Map<*, *> -> JSONObject().also { o -> v.forEach { (k, x) -> o.put(k as String, json(x)) } }
            is List<*> -> JSONArray().also { a -> v.forEach { a.put(json(it)) } }
            is Double -> if (v.isFinite() && v == Math.rint(v) && Math.abs(v) < 1e15) v.toLong() else v
            is Float -> json(v.toDouble())
            is Int -> v.toLong()
            else -> v
        }
    }
}
