package app.health

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.content.Intent
import android.content.res.Configuration
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.WindowManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.BackEventCompat
import androidx.activity.OnBackPressedCallback
import androidx.compose.ui.platform.ComposeView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.health.connect.client.PermissionController
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import java.io.ByteArrayInputStream

/**
 * Every screen, page and sheet is drawn in Compose (Shell.kt), and most are worked out by the app's own core (CoreHost.kt,
 * core/). The web app in assets/www still runs in a hidden WebView underneath for what the core does not do yet: the live
 * strap and its lab, the data and checks pages, imports, Health Connect's sync, device sync and backups. If the page
 * can't run, the core carries on without it.
 * Native code adds what a browser cannot do: read Health Connect, talk to the H9 over the phone's own Bluetooth, and
 * write files. The page can only ever reach its own bundled files: every request it makes is answered from them here,
 * and its security policy allows nothing else (the internet permission is the updater's alone, Updater.kt).
 */
class MainActivity : ComponentActivity() {
    lateinit var web: WebView
    /** The page and the window it sits in, behind the native frame (onCreate). */
    private lateinit var page: FrameLayout
    private lateinit var root: FrameLayout
    val main = Handler(Looper.getMainLooper())
    lateinit var health: HealthReader
    lateinit var strap: Strap
    lateinit var watch: WatchSync
    lateinit var files: Files
    lateinit var feel: Feel
    lateinit var og: OpenGym
    lateinit var devsync: DeviceSync
    lateinit var vault: Vault
    lateinit var updater: Updater
    lateinit var nativeToday: NativeToday
    /** The app's own core, which runs the screens it owns; the page has the rest (CoreHost.kt). */
    lateinit var host: CoreHost
    /** What the native frame shows: the page's tab, whether it has something up, and Today's figures. */
    val shell = ShellState { Crash.note(this, it) }

    private var ready = false
    private var pageLost = 0
    private val queued = ArrayList<String>()
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var afterBluetooth: ((Boolean) -> Unit)? = null

    // Activity results are registered up front, as Android requires.
    val pickFiles = registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        fileCallback?.onReceiveValue(uris.toTypedArray()); fileCallback = null
    }
    val createJson = registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { files.saved(it) }
    val createCsv = registerForActivityResult(ActivityResultContracts.CreateDocument("text/csv")) { files.saved(it) }
    val pickFolder = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { files.folderPicked(it) }
    val pickOgFolder = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { og.picked(it) }
    val pickSyncFolder = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { devsync.picked(it) }
    val pickUpdateFolder = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { updater.picked(it) }
    val healthPermissions = registerForActivityResult(PermissionController.createRequestPermissionResultContract()) { health.status() }
    private val bluetoothPermissions = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { r ->
        afterBluetooth?.invoke(r.values.all { it }); afterBluetooth = null
    }
    private val notifyPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        emit("remind", JSONObject().put("allowed", ok).toString())
    }
    private val bluetoothOn = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        afterBluetooth?.invoke(it.resultCode == RESULT_OK); afterBluetooth = null
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        // Light or dark as chosen in the app, from the first frame: the phone's own setting is only the default.
        shell.dark = nightNow()
        super.onCreate(savedInstanceState)
        Crash.install(this)
        shortcuts()
        health = HealthReader(this, this); strap = Strap(this); files = Files(this); feel = Feel(this); og = OpenGym(this); devsync = DeviceSync(this)
        watch = WatchSync(this)
        updater = Updater(this).also { Updater.live = it }
        vault = Vault(this) { e, j -> emit(e, j) }
        // Today from the app's own engine, drawn before the page has loaded (NativeToday.kt).
        nativeToday = NativeToday(this, vault) { strap.live }
        nativeToday.first { t -> main.post { if (shell.today == null) try { shell.today = TodayData.of(t) } catch (e: Exception) { Crash.note(this, e) } } }
        host = CoreHost(this); host.begin()
        Remind.channel(this)
        // The sync folder's check every 15 minutes while the app is closed (SyncFolder.kt), once a folder is chosen.
        if (SyncFolder.tree(this) != null) SyncFolder.schedule(this)
        // An answer given from a notification while the app is open is taken in at once.
        Acts.listener = { emit("acts", "{}") }

        // Draw edge to edge, and pad the page by the system bars and the keyboard so nothing hides behind them.
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val night = shell.dark
        window.setBackgroundDrawable(android.graphics.drawable.ColorDrawable(paper(night)))
        // The page is an ordinary view, and the native frame (Shell.kt) a layer over it, clear wherever it draws nothing.
        // Drawn inside that layer instead, the page reached the screen only while the layer itself was moving: a sheet
        // rising or a page-drawn tab opening stopped part way once the native screen had faded out.
        // The page is padded by the system bars and the keyboard, so nothing hides behind them; the frame gets the same
        // insets for its own layout, so they are passed on, never used up here.
        // On a tablet the page is a phone-wide column in the middle, so it always has its phone layout: the frame draws the
        // tablet's screens natively (Shell.kt), and its phone-sized pages and sheets read off that column (native.js
        // pgRead). A phone is never wider than the cap, so nothing changes there.
        page = object : FrameLayout(this) {
            override fun onMeasure(w: Int, h: Int) {
                val cap = (PAGE_MAX_DP * resources.displayMetrics.density).toInt() + paddingLeft + paddingRight
                val ws = MeasureSpec.getSize(w)
                super.onMeasure(if (ws > cap) MeasureSpec.makeMeasureSpec(cap, MeasureSpec.EXACTLY) else w, h)
            }
        }
        openPage()
        ViewCompat.setOnApplyWindowInsetsListener(page) { v, ins ->
            val b = ins.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            v.setPadding(b.left, b.top, b.right, b.bottom); ins
        }
        root = FrameLayout(this).apply {
            setBackgroundColor(paper(night))
            addView(page, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT, android.view.Gravity.CENTER_HORIZONTAL))
            addView(ComposeView(this@MainActivity).apply { setContent { Shell(this@MainActivity, shell) } }, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        }
        setContentView(root)
        WindowInsetsControllerCompat(window, window.decorView).apply { isAppearanceLightStatusBars = !night; isAppearanceLightNavigationBars = !night }

        // The fastest rate this screen has at its own size: some phones hold an app that does not ask at 60 a second.
        @Suppress("DEPRECATION") val screen = windowManager.defaultDisplay
        screen.supportedModes.filter { it.physicalWidth == screen.mode.physicalWidth && it.physicalHeight == screen.mode.physicalHeight }.maxByOrNull { it.refreshRate }
            ?.let { m -> window.attributes = window.attributes.apply { preferredDisplayModeId = m.modeId } }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            // What is open shrinks under the finger as it pulls back from the edge, and stays if the finger turns round.
            private var held: Shrinks? = null
            override fun handleOnBackStarted(backEvent: BackEventCompat) { held = shell.shrinks() }
            override fun handleOnBackProgressed(backEvent: BackEventCompat) { if (shell.motion) held?.lean(backEvent.progress) }
            override fun handleOnBackCancelled() { held?.stay(); held = null }
            override fun handleOnBackPressed() {
                val small = held ?: shell.shrinks(); held = null
                if (small != null) { small.shrink(); return }
                if (host.on) host.back { went -> if (!went) leave() } else if (web.canGoBack()) web.goBack() else leave()
            }
            private fun leave() {
                isEnabled = false; onBackPressedDispatcher.onBackPressed(); isEnabled = true
            }
        })

        if (savedInstanceState == null) web.loadUrl(HOME)
        else web.restoreState(savedInstanceState)
        handle(intent)
    }

    /** The page behind the screens: the web view and everything it may ask of the app. */
    private fun openPage() {
        web = WebView(this)
        web.setBackgroundColor(paper(shell.dark))
        page.addView(web, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        val assets = WebViewAssetLoader.Builder().addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this)).build()
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            setSupportMultipleWindows(false)
            mediaPlaybackRequiresUserGesture = true
            // The phone's font size is applied by the page (size.js, from info().fontScale), capped at the 1.3x every
            // screen is tested at. Left to the WebView it would scale text with no cap and no test behind it.
            textZoom = 100
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, req: WebResourceRequest): WebResourceResponse? =
                assets.shouldInterceptRequest(req.url)
                    ?: WebResourceResponse("text/plain", "utf-8", 404, "Not here", emptyMap(), ByteArrayInputStream(ByteArray(0)))

            // Only the app's own pages load inside the app; anything else goes to the phone.
            override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean {
                if (req.url.host == HOST) return false
                try { startActivity(Intent(Intent.ACTION_VIEW, req.url)) } catch (e: Exception) { /* nothing can open it */ }
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                ready = true
                queued.forEach { web.evaluateJavascript(it, null) }
                queued.clear()
            }

            // The page's own process can be stopped by the phone (low memory) or crash. Left unhandled that closes the
            // whole app; the screens here don't need it, so it is started again behind them.
            override fun onRenderProcessGone(view: WebView, gone: android.webkit.RenderProcessGoneDetail): Boolean {
                ready = false; page.removeView(view); view.destroy()
                openPage()
                if (++pageLost <= 3) web.loadUrl(HOME)
                if (pageLost >= 2) host.begin(alone = true)
                return true
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, cb: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = cb
                // CSV and JSON files are labelled inconsistently by file managers; the page checks the content itself.
                return try { pickFiles.launch(arrayOf("*/*")); true } catch (e: Exception) { fileCallback = null; false }
            }
        }
        web.addJavascriptInterface(Bridge(this), "HealthNative")
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handle(intent)
    }

    // Data handed over from the web app in Chrome arrives as app.health://import?d=<gzip, base64url>.
    // A tapped reminder carries the tab it is about.
    private fun handle(intent: Intent?) {
        intent?.getStringExtra("shortcut")?.takeIf { it in SHORTCUTS }?.let { to ->
            intent?.removeExtra("shortcut")
            if (host.on) host.shortcut(to) else emit("shortcut", JSONObject().put("to", to).toString())
        }
        intent?.getStringExtra("hash")?.takeIf { Regex("^[a-z-]{1,20}$").matches(it) }?.let { h ->
            intent?.removeExtra("hash")
            goTab(h)
        }
        val data = intent?.data ?: return
        if (data.scheme == "app.health" && data.host == "import") {
            val d = data.getQueryParameter("d")
            if (!d.isNullOrEmpty() && d.length < 600_000) emit("import", JSONObject().put("d", d).toString())
        }
    }

    // Long-press the icon: Log food, Weigh in, Morning check. Set from code, not XML, so they point at this app
    // whatever its ID (the test build has its own).
    private fun shortcuts() {
        try {
            val sm = getSystemService(android.content.pm.ShortcutManager::class.java) ?: return
            val list = listOf(
                Triple("food", "Log food", R.drawable.sc_food),
                Triple("weigh", "Weigh in", R.drawable.sc_weigh),
                Triple("check", "Morning check", R.drawable.sc_check),
            ).mapIndexed { i, (id, label, icon) ->
                val open = Intent(this, MainActivity::class.java).setAction(Intent.ACTION_VIEW).putExtra("shortcut", id)
                android.content.pm.ShortcutInfo.Builder(this, id).setShortLabel(label).setLongLabel(label)
                    .setIcon(android.graphics.drawable.Icon.createWithResource(this, icon)).setIntent(open).setRank(i).build()
            }
            sm.dynamicShortcuts = list
        } catch (e: Exception) { /* the launcher has no shortcuts */ }
    }

    override fun onResume() {
        super.onResume()
        // This device is the one in use: reminders show here, not on the other device (SyncFolder.shouldShow).
        SyncFolder.onScreen(this)
        if (ready) emit("resume", "{}")
        // The day, the hour and what is due move on while the app is open.
        main.removeCallbacks(tick); main.post(tick)
        // A newer health.apk may have arrived in the updates folder or the sync folder while the app was away.
        updater.scan()
        updater.daily()
    }

    private val tick = object : Runnable { override fun run() { host.later(); main.postDelayed(this, 60_000 - System.currentTimeMillis() % 60_000 + 50) } }

    override fun onPause() {
        main.removeCallbacks(tick)
        if (ready) emit("pause", "{}")
        strap.rest()
        SyncFolder.onScreen(this)
        super.onPause()
    }

    // Whatever is still queued reaches the disk before the app can be stopped.
    override fun onStop() {
        vault.flush()
        super.onStop()
    }

    /** OxygenOS stops apps in the background to save battery; exempting Health keeps strap sessions and reminders alive. */
    fun batteryFree(): Boolean = (getSystemService(POWER_SERVICE) as android.os.PowerManager).isIgnoringBatteryOptimizations(packageName)
    @SuppressLint("BatteryLife")
    fun askBattery() = main.post {
        val ask = Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName"))
        try { startActivity(ask) } catch (e: Exception) {
            try { startActivity(Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) } catch (e2: Exception) { }
        }
    }
    /** Whether the phone is on ring, vibrate or silent (the OnePlus alert slider sets this). */
    fun ringer(): String = when ((getSystemService(AUDIO_SERVICE) as android.media.AudioManager).ringerMode) {
        android.media.AudioManager.RINGER_MODE_NORMAL -> "normal"; android.media.AudioManager.RINGER_MODE_VIBRATE -> "vibrate"; else -> "silent" }
    /** What decides whether the page's sounds are heard: the ringer, and the media volume they play at (the page's
     *  Web Audio goes out on the media stream, so media volume 0 is silence whatever the ringer says). */
    fun audio(): String {
        val am = getSystemService(AUDIO_SERVICE) as android.media.AudioManager
        val m = am.getStreamVolume(android.media.AudioManager.STREAM_MUSIC); val mx = am.getStreamMaxVolume(android.media.AudioManager.STREAM_MUSIC)
        return """{"ringer":"${ringer()}","media":$m,"mediaMax":$mx}"""
    }

    // ---------- light or dark ----------
    private val look by lazy { getSharedPreferences("look", MODE_PRIVATE) }
    private fun paper(dark: Boolean) = if (dark) 0xFF0C0C0B.toInt() else 0xFFF6F5F2.toInt()
    /** The theme picked in the app the last time it ran, or the phone's own. */
    private fun nightNow(): Boolean = when (look.getString("theme", "system")) {
        "light" -> false; "dark" -> true
        else -> (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    }
    private fun paint(dark: Boolean) {
        shell.dark = dark
        web.setBackgroundColor(paper(dark)); root.setBackgroundColor(paper(dark))
        window.setBackgroundDrawable(android.graphics.drawable.ColorDrawable(paper(dark)))
        WindowInsetsControllerCompat(window, window.decorView).apply { isAppearanceLightStatusBars = !dark; isAppearanceLightNavigationBars = !dark }
    }
    /**
     * The page chose light, dark or the phone's own ([mode]). It is kept, and Android is told too (12 and later), so the
     * very first picture of the next start, which Android draws before any of the app runs, already has the right colour.
     */
    fun setTheme(dark: Boolean, mode: String) = main.post {
        val m = if (mode == "light" || mode == "dark") mode else "system"
        val told = look.getString("told", "")
        look.edit().putString("theme", m).putString("told", m).apply()
        if (told != m && android.os.Build.VERSION.SDK_INT >= 31) try {
            (getSystemService(UI_MODE_SERVICE) as android.app.UiModeManager).setApplicationNightMode(when (m) {
                "light" -> android.app.UiModeManager.MODE_NIGHT_NO; "dark" -> android.app.UiModeManager.MODE_NIGHT_YES; else -> android.app.UiModeManager.MODE_NIGHT_AUTO })
        } catch (e: Exception) { Crash.note(this, e) }
        paint(if (m == "system") nightNow() else dark)
    }
    /** The phone went light or dark while the app is open: followed only when the app is set to follow it. */
    override fun onConfigurationChanged(c: Configuration) {
        super.onConfigurationChanged(c)
        val dark = nightNow()
        if (dark != shell.dark) paint(dark)
        if (look.getString("theme", "system") == "system") emit("night", JSONObject().put("dark", dark).toString())
    }

    override fun onDestroy() {
        Acts.listener = null
        if (Updater.live === updater) Updater.live = null
        watch.close(); host.close(); strap.close()
        web.destroy()
        super.onDestroy()
    }

    /** Sends an event to the page: window.__fromNative(name, data). Safe from any thread; queued until the page is ready. */
    fun emit(event: String, json: String) {
        if (::host.isInitialized && host.on) host.heard(event, json)
        val js = "window.__fromNative&&window.__fromNative(${JSONObject.quote(event)},$json)"
        main.post { if (ready) web.evaluateJavascript(js, null) else queued.add(js) }
    }

    // ---------- the native frame (Shell.kt) ----------
    /** Where the page is and Today's figures, after each drawing. */
    private var foodReady = false
    fun shellTake(json: String) {
        if (host.on) { host.pageSays(json); return }
        main.post { shell.take(json) }
        // Each Today, Food, Heart, Insights and You the page draws is checked against the engine's (NativeToday.kt), and once the page has said
        // the screen is a phone's, today's Food from the engine is ready before the Food tab is first opened.
        try { JSONObject(json).let { o ->
            if (o.optString("tab") == "today" && !o.optBoolean("cover")) o.optJSONObject("today")?.let(nativeToday::check)
            if (o.optString("tab") == "food" && !o.optBoolean("cover")) o.optJSONObject("food")?.let(nativeToday::checkFood)
            if (o.optString("tab") == "recovery" && !o.optBoolean("cover")) o.optJSONObject("heart")?.let { nativeToday.checkHeart(it, zeppIntent() != null, gadgetbridgeIntent() != null) }
            if (o.optString("tab") in setOf("review", "me") && !o.optBoolean("cover") && (o.has("insights") && !o.isNull("insights") || o.has("you") && !o.isNull("you"))) nativeToday.checkInsightsYou(o)
            if (!foodReady && o.has("wide") && !o.optBoolean("wide") && o.optString("tab") != "food") {
                foodReady = true
                nativeToday.firstFood { f -> main.post { if (shell.food == null && shell.tab != "food") try { shell.food = FoodData.of(f) } catch (e: Exception) { Crash.note(this, e) } } }
            }
        } }
        catch (e: Exception) { }
    }
    fun shellToast(json: String) { if (host.on) host.pageToast(json) else main.post { shell.takeToast(json) } }
    /** A tap in the frame, sent to the page as its own act or link. */
    fun go(g: Go) { if (host.on) host.go(g) else emit("act", g.json()) }
    /** A tap sent now is acted on at once, not queued until the page has loaded. */
    val pageReady get() = ready || host.on
    fun goTab(id: String) { if (!Regex("^[a-z-]{1,20}$").matches(id)) return; if (host.on) host.goTo(id) else emit("goto", JSONObject().put("hash", id).toString()) }
    fun toastAct() { if (host.on) host.toastAct() else emit("toastAct", "{}") }
    fun query(q: String) { if (host.on) host.query(q) else emit("query", JSONObject().put("q", q).toString()) }
    /** The frame is waiting for a screen that has not come: it is told afresh where the app is. */
    fun sync() { if (host.on) host.again() else emit("shellSync", "{}") }
    /** What the native Food sends back. */
    val foodActs by lazy { FoodActs(go = { go(it) }, swipe = { k, i, id -> swipe(k, i, id) }, portion = { i, id, q -> portion(i, id, q) }) }
    /** A food row swiped away (fdelrow) or again (fagain) in the native Food, as the page's own swipe. */
    fun swipe(kind: String, i: Int, id: String) { if (host.on) host.swipe(kind, i, id) else emit("swipe", JSONObject().put("s", kind).put("i", i).put("id", id).toString()) }
    /** A food row pinched to a new portion in the native Food. */
    fun portion(i: Int, id: String, q: Double) { if (host.on) host.portion(i, id, q) else emit("portion", JSONObject().put("i", i).put("id", id).put("q", q).toString()) }

    fun keepAwake(on: Boolean) = main.post {
        if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    /** Android 13 and later ask before an app may notify; earlier versions allow it. */
    fun askNotifications() {
        if (Remind.allowed(this) || android.os.Build.VERSION.SDK_INT < 33) { emit("remind", JSONObject().put("allowed", Remind.allowed(this)).toString()); return }
        try { notifyPermission.launch(android.Manifest.permission.POST_NOTIFICATIONS) } catch (e: Exception) { emit("remind", JSONObject().put("allowed", false).toString()) }
    }

    fun askBluetooth(perms: Array<String>, then: (Boolean) -> Unit) { afterBluetooth = then; bluetoothPermissions.launch(perms) }

    @SuppressLint("MissingPermission")
    fun turnOnBluetooth(then: (Boolean) -> Unit) {
        afterBluetooth = then
        try { bluetoothOn.launch(Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE)) } catch (e: Exception) { afterBluetooth = null; then(false) }
    }

    fun zeppIntent(): Intent? = packageManager.getLaunchIntentForPackage(ZEPP)
    fun gadgetbridgeIntent(): Intent? = packageManager.getLaunchIntentForPackage(GADGETBRIDGE) ?: packageManager.getLaunchIntentForPackage(GADGETBRIDGE_NIGHTLY)

    companion object {
        const val HOST = "appassets.androidplatform.net"
        private const val HOME = "https://$HOST/www/index.html"
        val SHORTCUTS = setOf("food", "weigh", "check")
        const val ZEPP = "com.huami.watch.hmwatchmanager"
        // Gadgetbridge, the open-source app that runs an Amazfit watch without Zepp, and its nightly build.
        const val GADGETBRIDGE = "nodomain.freeyourgadget.gadgetbridge"
        const val GADGETBRIDGE_NIGHTLY = "nodomain.freeyourgadget.gadgetbridge.nightly"
    }
}
