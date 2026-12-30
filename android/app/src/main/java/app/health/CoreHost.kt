package app.health

import android.animation.ValueAnimator
import android.content.Intent
import android.content.res.Configuration
import android.net.Uri
import app.health.core.Core
import app.health.core.JsonText
import app.health.core.Phone
import app.health.engine.J
import app.health.engine.Json
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/** The tabs whose figures are made ready while you are on another. */
private val BESIDE = listOf("food", "recovery", "review", "today")

/**
 * Runs the app's own core (core/Core.kt) on the phone: one thread for all of it, the vault for your data, the phone's own
 * haptics, sounds and settings, and the page for what the core does not do yet.
 *
 * The core takes over only once the handover (engine/Handover.kt) has shown that it reads your data exactly as the page
 * does; on the first start of a new version that is a few seconds in, and until then the page does everything, as before.
 * If the core ever fails three times in one run, the page takes the screens back, with your data as it stands.
 */
@Suppress("UNCHECKED_CAST")
class CoreHost(private val a: MainActivity) : Phone {
    private val ex = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "core") }
    private var core: Core? = null
    @Volatile var on = false; private set
    private var faults = 0
    private val prefs = a.getSharedPreferences("core", 0)
    private val sfx by lazy { Sfx(a) }

    private fun run(f: (Core) -> Unit) { try { ex.execute { core?.let { c -> guard { f(c) } } } } catch (e: java.util.concurrent.RejectedExecutionException) { /* closing */ } }
    private fun guard(f: () -> Unit) {
        try { f() } catch (e: Throwable) {
            Crash.note(a, e)
            if (++faults >= 3 && on) { on = false; core = null; a.emit("shellSync", "{}") }
        }
    }
    /** Starts the core if your data is known to read the same here; asked again once the page has finished the check.
     *  [alone]: the page can't run on this phone, so there is nothing to compare with and waiting would leave no screens. */
    fun begin(alone: Boolean = false) = ex.execute {
        if (on || core != null || faults >= 3) return@execute
        guard {
            val raw = a.vault.read()
            if (raw != null && !alone && a.vault.handoverDue()) return@guard
            // If the copy can't be kept, the core doesn't start and the page carries on as before.
            if (raw != null) a.vault.keepFirst(raw)
            val c = Core(this, raw); core = c; on = true; c.start()
            // The packs, the whole foods and the recipes, read and made ready to search off this thread.
            Thread { try { val l = a.nativeToday.foods(); l.ready(); run { it.later { c.foods = l } } } catch (e: Throwable) { Crash.note(a, e) } }.start()
        }
    }
    fun close() { on = false; ex.shutdown() }

    // ---------- what reaches the core ----------
    fun go(g: Go) = run { it.act(g.act, g.d, g.href) }
    fun goTo(hash: String) = run { it.go(hash) }
    fun query(q: String) = run { it.query(q) }
    fun swipe(s: String, i: Int, id: String) = run { it.swipe(s, i, id) }
    fun portion(i: Int, id: String, q: Double) = run { it.portion(i, id, q) }
    fun toastAct() = run { it.toastAct() }
    fun shortcut(to: String) = run { it.shortcut(to) }
    fun later() = run { it.later {} }
    /** The screens as they stand, sent again even if nothing changed. */
    fun again() = run { last = ""; it.push() }
    /** Back: true once the core has dealt with it, false when there is nowhere left to go. */
    fun back(done: (Boolean) -> Unit) = run { c -> val went = c.back(); c.push(); a.main.post { done(went) } }
    fun fromPage(json: String) = run { it.fromPage(json) }
    fun pageRead(seq: Long) = run { it.pageRead(seq) }
    fun pageSays(json: String) = run { it.pageSays(Json.parse(json) as J) }
    private var said = "" to 0L
    /** A toast the page raised; one the core has just said itself is not said twice. */
    fun pageToast(json: String) { val m = JSONObject(json).optString("msg"); if (m == said.first && System.currentTimeMillis() - said.second < 2000) return; run { it.pageToast() }; a.main.post { a.shell.takeToast(json) } }
    /** Something the phone's own parts report to the page, which the core shows too. */
    fun heard(event: String, json: String) { when (event) {
        "update" -> run { it.updater(Json.parse(json) as J) }; "updprog" -> run { it.updProgress(JSONObject(json).optDouble("p", 0.0)) }; "remind" -> run { it.push() } } }

    // ---------- what the core asks of the phone ----------
    override fun now(): ZonedDateTime = ZonedDateTime.now(ZoneId.systemDefault())
    private var last = ""
    override fun show(msg: Map<String, Any?>) { val t = JsonText.write(msg); if (t == last) return; last = t; a.main.post { if (on) a.shell.take(t) }; lookAhead(BESIDE) }
    private val ahead = HashMap<String, String>()
    /** The other tabs' figures, once nothing has changed for a moment, one at a time so a tap never waits for them. */
    private fun lookAhead(ids: List<String>) {
        timers.remove("beside")?.cancel(false)
        val id = ids.firstOrNull() ?: return
        timers["beside"] = ex.schedule({ core?.let { c ->
            // Only a look: one that fails is noted, and never counts against the core.
            try { c.beside(id)?.let { val t = JsonText.write(it); if (ahead.put(id, t) != t) a.main.post { if (on) a.shell.takeBeside(id, t) } }; lookAhead(ids.drop(1)) } catch (e: Throwable) { Crash.note(a, e) }
        } }, if (ids.size == BESIDE.size) 350 else 30, TimeUnit.MILLISECONDS)
    }
    override fun toast(msg: String, ms: Long, label: String) { said = msg to System.currentTimeMillis(); val t = JSONObject().put("msg", msg).put("ms", ms).put("label", label).toString(); a.main.post { a.shell.takeToast(t) } }
    private val timers = ConcurrentHashMap<String, ScheduledFuture<*>>()
    override fun after(ms: Long, key: String, fn: () -> Unit) { timers.remove(key)?.cancel(false); timers[key] = ex.schedule({ core?.let { c -> guard { c.later(fn) } } }, ms, TimeUnit.MILLISECONDS) }
    init { a.vault.saved = { err -> run { it.saving(err) } } }
    override fun write(text: String, seq: Long) = a.vault.write(text, seq)
    override fun web(event: String, data: Map<String, Any?>) { if (event == "back") a.main.post { if (a.web.canGoBack()) a.web.goBack() } else a.emit(event, JsonText.write(data)) }
    override fun call(name: String, vararg x: Any?): Any? = when (name) {
        "still" -> !ValueAnimator.areAnimatorsEnabled()
        "haptic" -> { a.feel.haptic(x[0] as String); null }
        "sound" -> sfx.play(x[0] as String, x[1] as String, x[2] == "always")
        "get" -> prefs.getString(x[0] as String, null) ?: a.vault.local(x[0] as String)
        "put" -> { prefs.edit().putString(x[0] as String, x[1] as String).apply(); null }
        "batteryFree" -> a.batteryFree(); "batteryAsk" -> { a.askBattery(); null }
        "remindAllowed" -> Remind.allowed(a); "remindAsk" -> { a.main.post { a.askNotifications() }; null }
        "ogFolder" -> JSONObject(a.og.status()).let { if (it.isNull("folder")) null else it.getString("folder") }
        "ogApp" -> JSONObject(a.og.status()).optBoolean("app"); "ogOpen" -> { a.og.open(); null }
        "syncFolder" -> SyncFolder.tree(a) != null
        "share" -> a.main.post { try { a.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, x[0] as String).putExtra(Intent.EXTRA_TEXT, x[1] as String), x[0] as String)) } catch (e: Exception) { /* nothing to share with */ } }.let { null }
        "theme" -> { val t = x[0] as String; a.setTheme(t == "dark" || t == "system" && (a.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES, t); null }
        "release" -> release; "installed" -> installed
        "updAutoOn" -> a.updater.autoOn(); "updAuto" -> { a.updater.setAuto(x[0] == true); null }; "updOnline" -> { a.updater.online(true); null }; "updScan" -> { a.updater.scan(true); null }
        "updPick" -> { a.main.post { a.updater.pick() }; null }; "updForget" -> { a.updater.forget(); null }; "updAllow" -> { a.updater.allow(); null }; "updInstall" -> { a.updater.install(); null }
        "open" -> { a.main.post { try { a.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(x[0] as String))) } catch (e: Exception) { /* no browser */ } }; null }
        else -> null
    }
    /** This build's number, date and changes, written by the GitHub build. */
    private val release: J? by lazy { try { a.assets.open("www/release.js").bufferedReader().use { it.readText() }.substringAfter("const RELEASE = ").substringBefore(";\n").let { Json.parse(it) as? J } } catch (e: Exception) { null } }
    private val installed: String? by lazy { try { Instant.ofEpochMilli(a.packageManager.getPackageInfo(a.packageName, 0).lastUpdateTime).atZone(ZoneId.systemDefault()).toLocalDate().toString() } catch (e: Exception) { null } }
}
