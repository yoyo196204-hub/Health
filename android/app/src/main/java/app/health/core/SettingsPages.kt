package app.health.core

import app.health.engine.*
import app.health.engine.Model.Companion.fmt
import app.health.engine.Model.Companion.jsStr
import app.health.engine.Model.Companion.plural
import app.health.engine.Model.Companion.r1
import java.time.LocalDate

/** You › the pages of settings: the goal, training, your profile, the app itself (reminders, feel, updates) and the evidence (view-me.js). */
@Suppress("UNCHECKED_CAST")
class SettingsPages(private val c: Core) {
    private val M get() = c.M
    private fun put(k: String, v: Any?, msg: String? = null) { c.set[k] = v; c.save(); c.buzz("tick"); if (msg != null) c.toast(msg) }
    private fun Blocks.choose(k: String, o: List<Pair<String, String>>, f: (String) -> Unit = { put(k, it) }) = seg(o, c.str(k), f)

    internal fun page(k: String): Map<String, Any?> = when (k) {
        "goal" -> c.drawn(k, "Goal and targets", "You") { goal() }
        "train" -> c.drawn(k, "Training", "You") { train() }
        "profile" -> c.drawn(k, "Profile", "You") { profile() }
        "evid" -> c.drawn(k, "The evidence", "You") { for ((id, e) in Text.evid) row(Front.plainText(e.t), Front.plainText(e.g), tag = Text.level.getOrNull(e.lv)) { c.nav("why-$id") } }
        "remind" -> c.drawn(k, "Reminders", "You") { remind() }
        "update" -> c.drawn(k, "Updates", "You") { update() }
        else -> c.drawn(k, "Look and feel", "You") { feel() }
    }

    // ---------- goal ----------
    private fun settled(): Model.Targets { c.meta["tgt"] = null; if (M.settleTargets()) c.save(); return M.targets() }
    private fun Blocks.goal() {
        val T = M.targets(); val L = T.live; val pace = c.str("pace"); val P = Text.pace[pace] ?: Text.pace["steady"]!!; val fixed = c.str("stepMode") == "fixed"
        head("Pace", "rate", "Why these")
        choose("pace", Text.pace.map { it.key to it.value.n }) { v -> put("pace", v, "Pace: ${Text.pace[v]!!.n.lowercase()}. Targets recalculated.") }
        text(P.d)
        if (P.rate != 0.0) p("Deficit <b>${fmt(L.deficit)} kcal a day</b>, about ${jsStr(r1(L.deficit * 7 / 7700))} kg a week${if (P.rate / 100 * L.wt * 1100 > 0.25 * L.tdee + 1) ", capped at ¼ of your burn" else ""}.")
        head("Protein", "protein", "The evidence")
        choose("protein", listOf("std" to "Standard · 1.6 g/kg", "high" to "Higher · 2.0 g/kg"))
        text(if (c.str("protein") == "high") "Worth it when the deficit is large or hunger is the struggle." else "Where the benefit for muscle levels off. Plenty for most.")
        small("In steps"); choose("proteinUp", ONOFF)
        if (T.step != null || M.proteinRose()) p("<b>${jsStr(T.protein)} g</b> a day now. ${c.F.factOf("protein").word}")
        head("Follow my measured burn", "kcal")
        choose("followBurn", ONOFF) { v -> c.set["followBurn"] = v; c.save(); val t = settled(); c.buzz("tick"); c.toast(if (v == "on") "Following your measured burn once it is reliable. Target ${fmt(t.kcal)} kcal" else "On the formula. Target ${fmt(t.kcal)} kcal") }
        if (c.str("followBurn") == "off") text("Off: the formula sets it.") else if (!L.reliable) text("From ${Model.BURN_FOLLOW_DAYS} complete days.")
        text(c.F.factOf("kcalNote").word ?: "")
        head("Steps", "steps")
        val now = c.F.factOf("stepTarget").value as? Double ?: 8000.0
        fun hundred(x: Double) = (Math.round(x / 100) * 100.0).coerceIn(1000.0, 30000.0)
        seg(listOf("auto" to "Follows you", "fixed" to "Fixed"), c.str("stepMode")) { v -> if (v == "fixed" && (c.set["stepFixed"] as? Double ?: 0.0) == 0.0) c.set["stepFixed"] = hundred(now); put("stepMode", v) }
        if (fixed) {
            val move = { d: Int -> { c.set["stepFixed"] = hundred(((c.set["stepFixed"] as? Double)?.takeIf { it != 0.0 } ?: now) + 500 * d); c.save(); c.buzz("tick") } }
            amount(c.F.factText("stepTarget"), move(-1), move(1)); text(c.F.sureText("stepTarget"))
        } else { p("<b>${c.F.factText("stepTarget")}</b> today. ${c.F.factOf("stepTarget").word}"); text(c.F.sureText("stepTarget")) }
        head("This week")
        table(listOf("Calories ${c.F.sureText("kcal")}", "${c.F.factText("kcal")} kcal", "strong", ""), listOf("Protein", "${c.F.factText("protein")} g", "strong", ""),
            listOf("Live estimate today", "${fmt(L.live)} kcal · ${jsStr(L.liveProtein)} g", "muted", ""), listOf("Next update", Text.wdLong(T.next), "", ""))
        p("Held for the week. <a href=\"#why-lock\">Why</a>")
        buttons(Blocks.Btn("Recalculate now") { val t = settled(); c.buzz("ok"); c.toast("Target now ${fmt(t.kcal)} kcal") })
    }

    // ---------- training ----------
    private fun Blocks.og() { small("Use openGym"); seg(ONOFF, if (M.ogOn()) "on" else "off") { v -> c.set["og"] = v; c.save(); if (M.ogOn()) { c.sec("profile")["days"] = M.trainDays(); c.save() }; c.buzz("tick") } }
    private fun Blocks.train() {
        val pr = c.sec("profile"); val prog = c.str("prog")
        if (!M.ogOn()) { head("openGym"); og(); text("Off: watch workouts and strap cardio still count."); return }
        head("Train in openGym", "block", "How the block is set up"); og()
        val sent = c.meta["ogplan"] as? J; val folder = c.ph.call("ogFolder") as? String; val at = (sent?.get("at") as? String)?.let(Facts::dateLabel)
        if (sent != null) { if (c.dev.og) text("Your plan changed after the file of $at: send it again.", "flag") else text("Sent $at, still current. New loads need no new file.") }
        if (folder != null) step("Put the plan in openGym’s folder", "", Blocks.Btn("Put it there", "solid") { c.ask("ogplan", "v" to "folder") }, Blocks.Btn("Save elsewhere") { c.ask("ogplan") })
        else step("Save the plan file", "", Blocks.Btn("Save the plan file", "solid") { c.ask("ogplan") })
        step("Import it in openGym", "Plan › share icon › Import a plan file › Health plan for openGym.json. Turn on Use this weekly schedule, then Add to my plan.")
        step("Start the block", "Plan › menu › Programmes › Health · ${Text.programs[prog]?.short ?: ""} block › Start programme.")
        if (sent != null) text("Sending a newer one? Delete the old “(Health)” routines and block in openGym first.", "small")
        head("Programme", "lift", "Why this plan")
        for ((k, P) in Text.programs) row(P.n, P.blurb, prog == k, true) {
            val per = Ref.get.programPer[k] ?: 3.0; if (prog != k) c.sec("profile")["days"] = per
            put("prog", k, "${P.short}: ${jsStr(per)} days a week") }
        text("Changing keeps every session logged.", "small")
        val equip = pr["equip"] as? String ?: "gym"
        head("Where you train"); seg(listOf("gym" to "Gym", "home" to "Dumbbells at home"), equip) { pr["equip"] = it; c.save(); c.buzz("tick") }
        text(if (equip == "home") "Gym exercises are replaced by the closest dumbbell, band or bodyweight version." else "The programme as written.")
        val sore = pr["shoulder"] == true
        head("Shoulder care", "shoulder", "How it works")
        toggle("Protect a sore shoulder", "No loaded overhead work or flyes, plus a warm-up and a check-in.", sore) { pr["shoulder"] = !sore; c.save(); c.buzz("tick") }
        val rest = c.set["rest"] as? Double ?: 0.0
        head("Rest between sets", "rest"); seg(listOf(0.0 to "Auto", 60.0 to "1:00", 90.0 to "1:30", 120.0 to "2:00", 150.0 to "2:30", 180.0 to "3:00", 240.0 to "4:00"), rest) { put("rest", it) }
        text(if (rest != 0.0) "The same rest after every set, in openGym too." else "Auto: 2:30 after big lifts, 1:30 after small ones.")
        head("Smallest dumbbell step"); seg(listOf(1.0 to "1 kg", 2.0 to "2 kg", 2.5 to "2.5 kg"), c.set["dbStep"] as? Double) { put("dbStep", it) }
        text("How much a dumbbell lift goes up by.")
    }

    // ---------- profile ----------
    private fun Blocks.profile() {
        val pr = c.sec("profile"); val f = c.form; val bmi = M.targets().live.bmi
        fun has(k: String) = (pr[k] as? Double)?.let { jsStr(it) } ?: pr[k] as? String ?: ""
        fun field(l: String, k: String, ty: String = "number") = input(l, f[k] ?: has(k), ty) { f[k] = it }
        select("Sex", f["sex"] ?: has("sex"), listOf("m" to "Male", "f" to "Female")) { f["sex"] = it }
        field("Date of birth", "dob", "date"); field("Height, cm", "h")
        if (M.ogOn()) table(listOf("Training days a week", jsStr(M.trainDays()), "")) else select("Training days a week", f["days"] ?: has("days"), (2..6).map { "$it" to "$it" }) { f["days"] = it }
        field("Start weight, kg", "w0"); field("Start waist, cm", "waist0")
        text("Start weight and waist begin the progress lines.", "small")
        buttons(Blocks.Btn("Save profile", "solid", wide = true) { saveProfile() })
        head(Words.bmiLabel(bmi), "waist", "Why waist matters more"); text(Words.bmiNote(bmi))
    }
    /** A value that cannot be right is passed over and the one before it kept. */
    private fun saveProfile() {
        val f = c.form; val p = c.sec("profile")
        for ((k, lo, hi) in listOf(Triple("h", 120.0, 230.0), Triple("w0", 30.0, 250.0), Triple("waist0", 40.0, 200.0))) f[k]?.let { Store.num(it, lo, hi) }?.let { p[k] = it }
        f["sex"]?.let { p["sex"] = it }
        f["dob"]?.let { t -> val y = try { (c.nowMs - LocalDate.parse(t).atStartOfDay(java.time.ZoneOffset.UTC).toInstant().toEpochMilli()) / (365.25 * 86400000) } catch (e: Exception) { 0.0 }; if (y >= 12 && y <= 100) p["dob"] = t }
        p["days"] = if (M.ogOn()) M.trainDays() else f["days"]?.toDoubleOrNull() ?: p["days"]
        c.save(); f.clear(); c.buzz("ok"); c.toast("Profile saved")
    }

    // ---------- reminders ----------
    private fun Blocks.remind() {
        text("Only sent if the thing is still undone.")
        if (c.ph.call("batteryFree") == false) {
            text("Let Health keep running"); text("Reminders are set as alarms. The phone may stop it in the background to save battery. Allow it once and the phone leaves it alone; it uses no more battery than the session itself.")
            buttons(Blocks.Btn("Allow", "solid") { c.ph.call("batteryAsk"); c.buzz("tick") }); p("If the phone still stops it: Settings › Apps › Health › Battery usage, turn on <b>Allow background activity</b>.")
        }
        val allowed = c.ph.call("remindAllowed") != false
        if (!allowed) { text("Notifications for Health are switched off on this phone.", "flag"); buttons(Blocks.Btn("Allow notifications", "solid") { c.ph.call("remindAsk") }) }
        fun times(k: String, o: List<Pair<String, String>>) = choose(k, listOf("off" to "Off") + o) { v -> put(k, v); if (v != "off" && !allowed) c.ph.call("remindAsk") }
        fun at(vararg t: String) = t.map { it to it }
        head("Morning check and weigh-in", "checkin", "Why regularly"); times("remAm", at("05:30", "06:00", "06:30", "07:00", "07:30", "08:00", "08:30", "09:00"))
        text("At your usual waking time. Type the weight into the notification itself.")
        head("Waist, once a week", "waist", "Why the waist"); times("remWk", listOf("1" to "Mon", "3" to "Wed", "5" to "Fri", "6" to "Sat", "0" to "Sun"))
        text("Fifteen minutes after the morning reminder on that day, or at 08:15.")
        head("Food log, evening", "logging", "Why whole days"); times("remPm", at("20:00", "20:30", "21:00", "21:30", "22:00", "22:30"))
        text("Skips days with all three meals in. Its button logs yesterday’s breakfast again.")
        text("Android may deliver a reminder a few minutes late to save battery.${if (c.ph.call("syncFolder") == true) " With a sync folder, each shows only on the device you used last." else ""}", "small")
    }

    // ---------- feel ----------
    private var heard = ""
    private var gest = false
    private fun Blocks.feel() {
        val h = c.str("haptics"); val s = c.str("sound")
        val asPhone = "system" to "As the phone"
        head("Theme"); choose("theme", listOf(asPhone, "light" to "Light", "dark" to "Dark")) { put("theme", it); c.ph.call("theme", it) }
        head("Haptics"); choose("haptics", listOf("full" to "Full", "subtle" to "Subtle", "off" to "Off")) { c.set["haptics"] = it; c.save(); c.buzz("ok") }
        text(if (h == "off") "No vibration at all." else if (h == "subtle") "Only for saves, finished sets, removals and warnings." else "Saves, finishes, warnings and dial detents. Taps never vibrate.")
        buttons(*listOf("detent" to "Dial", "ok" to "Saved", "done" to "Finished", "warn" to "Refused").map { (k, l) -> Blocks.Btn(l, "mini") { if (h == "off") c.toast("Haptics are off"); c.buzz(k) } }.toTypedArray())
        head("Sound"); choose("sound", listOf("key" to "Key moments", "all" to "Every touch", "off" to "Off"))
        text(if (s == "off") "No sounds." else if (s == "all") "A sound with every haptic." else "Saves, finishes, the strap and the pacer. Taps stay silent.")
        if (s != "off") {
            val said = { k: String -> { v: String -> c.set[k] = v; c.save(); c.sound("ok"); Unit } }
            small("Loudness"); choose("sndVol", listOf("soft" to "Soft", "normal" to "Normal", "loud" to "Loud"), said("sndVol"))
            small("Phone on vibrate or silent"); choose("sndRing", listOf("follow" to "Stay quiet", "always" to "Play anyway"), said("sndRing"))
            text("Sounds play at the media volume.", "small")
            val t = { k: String -> { heard = why(c.sound(k)); if (k == "inhale") c.ph.after(1400, "exhale") { c.sound("exhale") } } }
            buttons(Blocks.Btn("Play a test sound", "solid", f = t("ok")), Blocks.Btn("Finished", "mini", f = t("done")), Blocks.Btn("Refused", "mini", f = t("warn")), Blocks.Btn("Strap", "mini", f = t("connect")), Blocks.Btn("Breathe", "mini", f = t("inhale")))
            text(heard, "small")
        }
        head("Gestures"); fold("Every gesture", gest, "${Text.gestures.size}, each with its button") { gest = !gest }
        if (gest) for ((g, d, alt) in Text.gestures) step(g, "$d. Or: $alt.")
        small("Shake to undo"); choose("shakeUndo", ONOFF)
        small("Opens by itself on"); choose("amOpen", listOf("on" to "Morning check", "off" to "Off")); choose("mealOpen", listOf("on" to "Meal due", "off" to "Off"))
        head("Motion"); choose("motion", listOf(asPhone, "full" to "Full", "reduced" to "Reduced")); text("Reduced: nothing moves.")
        head("Evening"); choose("evening", listOf("off" to "Off", "20" to "8 pm", "21" to "9 pm", "22" to "10 pm"))
        head("Pet"); choose("pet", ONOFF)
    }
    /** What a test sound did, said plainly when nothing can be heard, with what to change. */
    private fun why(r: Any?): String = when (r) {
        "vibrate" -> "The phone is on vibrate (the alert slider), so the app stays quiet. Move the slider to ring, or choose Play anyway above."
        "silent" -> "The phone is on silent (the alert slider, or Do Not Disturb), so the app stays quiet. Move the slider to ring, or choose Play anyway above."
        "media" -> "Media volume is at zero. Press the volume up key while a sound plays to raise it."
        is String -> "Playing at media volume $r. If you hear nothing, raise the media volume."
        else -> "Playing. If you hear nothing, raise the media volume."
    }

    // ---------- updates (Updater.kt says what it finds; updater.js) ----------
    private class Upd(val st: String = "", val p: Int = 0, val err: String = "", val net: String = "", val auto: Boolean? = null, val folder: String? = null, val sync: Boolean = false, val can: Boolean = true, val up: J? = null, val skipped: J? = null)
    private var U = Upd()
    private fun Upd.with(st: String = this.st, p: Int = this.p, err: String = this.err, net: String = this.net, auto: Boolean? = this.auto, folder: String? = this.folder, sync: Boolean = this.sync, can: Boolean = this.can, up: J? = this.up, skipped: J? = this.skipped) = Upd(st, p, err, net, auto, folder, sync, can, up, skipped)
    /** What the updater says, as it goes. */
    internal fun updater(r: J) {
        val st = r["state"] as? String; val was = U.err; val err = r["err"] as? String ?: ""
        U = U.with(st = st ?: U.st, err = err, net = r["net"] as? String ?: U.net, auto = r["auto"] as? Boolean ?: U.auto, folder = if ("folder" in r) r["folder"] as? String else U.folder, sync = r["sync"] as? Boolean ?: U.sync,
            can = r["canInstall"] as? Boolean ?: U.can, up = if (st == "none") null else r["update"] as? J ?: U.up, skipped = r["skipped"] as? J ?: U.skipped)
        if (r["net"] == "latest") c.toast("Health is up to date.", 2500)
        if (st == "done") c.toast("Updated. Health restarts as the new version.", 6000)
        if (err.isNotEmpty() && err != was) c.buzz("warn")
    }
    internal fun progress(p: Double) { U = U.with(st = "copying", p = Math.round(p.coerceIn(0.0, 1.0) * 100).toInt()) }
    /** A newer version is waiting, or a check is wanted. */
    private fun Blocks.update() {
        val R = c.ph.call("release") as? J; val built = R?.get("at") as? String; val age = built?.let { Days.gap(it, c.today).toInt() }; val inst = c.ph.call("installed") as? String; val u = U
        head("This version")
        table(*listOfNotNull(listOf("Version", c.dev.version.ifEmpty { "–" }, "", ""), listOf("Built", built?.let(Text::full) ?: "–", "", ""), inst?.let { listOf("Installed", Text.full(it), "", "") }).toTypedArray())
        if (age != null && age >= 21) text("Built ${plural(age, "day")} ago: there is probably a newer version.", "flag")
        head("What changed")
        val notes = (R?.get("notes") as? List<*>)?.filterIsInstance<String>() ?: emptyList()
        if (notes.isEmpty()) text("This copy was not built by GitHub, so it has no list of changes.")
        for (n in notes) { val h = n.substringBefore(": "); text(h); if (h != n) text(n.substringAfter(": ")) }
        // Asked for by you or once a day: the one thing the app uses the internet for.
        val auto = u.auto ?: (c.ph.call("updAutoOn") != false); val asking = u.net == "checking" || u.net == "downloading"
        head("Updates from GitHub")
        text(when (u.net) { "checking" -> "Asking GitHub…"; "downloading" -> "Downloading the new version…"; "latest" -> "You have the newest version."; else -> "" })
        if (u.net == "error") text(u.err, "flag")
        buttons(Blocks.Btn("Check now", "solid", asking) { U = U.with(err = "", net = "checking"); c.ph.call("updOnline") }, Blocks.Btn("Daily check: ${if (auto) "on" else "off"}") { U = U.with(auto = !auto); c.ph.call("updAuto", !auto); c.buzz("tick") })
        text("Health asks GitHub for its newest release, once a day when you open it and whenever you tap Check now. That is the only thing it uses the internet for: nothing you log is sent. A download is installed only if it is Health, newer, and signed with Health’s own key.", "small")
        head("Install from a folder")
        if (u.up != null) card(u, u.up) else {
            text("${if (u.folder != null) "Looking in ${u.folder}${if (u.sync) " and the sync folder" else ""}." else if (u.sync) "Looking in the sync folder." else "Pick the folder a new health.apk lands in, usually Download."} Nothing newer is there now.")
            u.skipped?.let { text("${it["file"]} was not offered: ${it["why"]}.") }
            if (u.net != "error") text(u.err, "flag")
        }
        buttons(Blocks.Btn(if (u.folder != null) "Change folder" else "Choose folder", if (u.folder != null) "ghost" else "solid") { c.ph.call("updPick") },
            Blocks.Btn("Look again") { U = Upd(U.st, U.p, "", U.net, U.auto, U.folder, U.sync, U.can, U.up, null); c.ph.call("updScan"); c.toast("Looking for an update…", 1500) }, if (u.folder != null) Blocks.Btn("Stop looking") { c.ph.call("updForget") } else null)
        text("Or put a health.apk in a folder yourself, for example from the browser’s Downloads.", "small")
        head("Get the newest")
        text("Or in your browser: this opens the newest version on GitHub; open the downloaded file and Android installs it over this one, keeping all your data. It is signed with the same key, so nothing else will install over it.")
        buttons(Blocks.Btn("Download the newest", "solid") { c.ph.call("open", APK) }, Blocks.Btn("All versions") { c.ph.call("open", RELEASES) })
    }
    private fun Blocks.card(u: Upd, up: J) {
        val R = up["release"] as? J; val name = R?.get("name") as? String ?: up["name"] as? String ?: "new version"; val size = up["size"] as? Double ?: 0.0; val busy = u.st in listOf("copying", "installing", "confirm"); val ask = u.st == "allow" || !u.can
        small("Update ready: Health $name")
        text(when { u.st == "copying" -> "Preparing… ${u.p}%"; u.st == "installing" -> "Handing over to Android…"; u.st == "confirm" -> "Confirm on the screen Android shows"; u.st == "done" -> "Installed"; ask -> "Android needs your OK once to install updates from Health"
            else -> "${c.dev.version.let { if (it.isEmpty()) "" else "$it → " }}$name${(R?.get("at") as? String)?.let { " · built ${Facts.dateLabel(it)}" } ?: ""}${if (size > 0) " · ${(size / 1048576).let { m -> if (m > 10) "${Math.round(m)}" else "%.1f".format(java.util.Locale.US, m) }} MB" else ""}" })
        if (ask) buttons(Blocks.Btn("Allow installing", "solid") { c.ph.call("updAllow") }) else if (!busy) buttons(Blocks.Btn("Install $name", "solid") { U = U.with(err = "", st = "copying", p = 0); c.buzz("tick"); c.ph.call("updInstall") })
        for (n in (R?.get("notes") as? List<*> ?: emptyList<Any>()).filterIsInstance<String>().take(40)) text(n)
        text(u.err, "flag")
        text("${if (up["src"] == "net") "Downloaded from GitHub" else "Found in ${up["from"] ?: "the folder"}"} · ${up["file"] ?: "health.apk"} · signed with Health’s key. Your data stays as it is.", "small")
    }

    companion object {
        val MINE = setOf("goal", "train", "profile", "app", "remind", "feel", "update", "evid")
        private val ONOFF = listOf("on" to "On", "off" to "Off")
        private const val RELEASES = "https://github.com/yoyo196204-hub/Health/releases"
        private const val APK = "$RELEASES/latest/download/health.apk"
    }
}
