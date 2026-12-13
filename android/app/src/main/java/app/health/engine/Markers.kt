@file:Suppress("UNCHECKED_CAST")

package app.health.engine

import java.time.DayOfWeek
import java.time.LocalDate
import java.time.ZoneOffset
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.pow

/**
 * The long game (markers.js): the handful of measures that, across large cohorts, track how long and how well people
 * live, each read against the published dose-response, and the one change worth the most. Every rule is the web
 * engine's; see that file for the studies. ParityTest compares the two.
 *
 * Only the figures are here. The card's drawing (markersCard, and each marker's icon, colour and scale stops) stays
 * with the screen that draws it.
 */
class Markers(val I: Insights) {
    companion object {
        /** HUNT non-exercise VO2peak (Nes 2011): intercept, age, activity index, waist, resting HR, and the model's SEE. */
        val VO2M = mapOf("m" to listOf(100.27, 0.296, 0.226, 0.369, 0.155, 5.70), "f" to listOf(74.736, 0.247, 0.198, 0.259, 0.114, 5.14))
        const val MET = 3.5
        const val RR_MET = 0.87
        /** Paluch 2022: quartile medians of steps a day and the hazard ratio of each against the lowest. */
        val STEP_Q = listOf(3553.0 to 1.0, 5801.0 to 0.60, 7842.0 to 0.55, 10901.0 to 0.47)

        /** Steps a day against Paluch's curve, by straight lines between quartile medians, never beyond the ends. */
        fun stepsHR(st: Double): Double {
            if (st <= STEP_Q[0].first) return 1.0
            for (i in 1 until STEP_Q.size) if (st <= STEP_Q[i].first) {
                val (x0, y0) = STEP_Q[i - 1]; val (x1, y1) = STEP_Q[i]
                return y0 + (y1 - y0) * (st - x0) / (x1 - x0)
            }
            return STEP_Q.last().second
        }
    }

    private val M get() = I.M
    private fun sec(n: String) = M.sec(n)
    private fun shift(k: String, n: Int) = Days.shift(k, n)
    private fun range(n: Int, end: String) = Days.range(n, end)
    private val today get() = M.today
    private val profile get() = M.S["profile"] as J
    private fun sets(k: String): Int = ((sec("lifts")[k] as? J)?.get("ex") as? J ?: emptyMap()).values
        .sumOf { x -> (x as? List<Any?>)?.count { s -> ((s as? List<Any?>)?.getOrNull(1) as? Double ?: 0.0) > 0 } ?: 0 }

    // ---------- fitness ----------
    data class PA(val pa: Double, val f: Double, val i: Double, val d: Double, val perWk: Double, val min: Double, val n: Int, val est: Boolean)
    /** HUNT's activity index from the last four weeks: sessions a week, how long, how hard. */
    fun paIndex(end: String = today): PA = M.cached("PA$end") {
        val H = M.hrProfile(); val all = ArrayList<Triple<Double, Double, Boolean>>() // minutes, intensity, estimated
        for (k in range(28, end)) {
            val ss = M.sessions(k).filter { it.dur >= 300 }
            for (s in ss) {
                val z = s.z; val t = z.sum().takeIf { it != 0.0 } ?: s.dur
                // HUNT's intensity: easy (1), out of breath and sweating (5), near exhaustion (10).
                val hard = if ((z.getOrNull(3) ?: 0.0) / t > 0.3) 10.0
                    else if (((z.getOrNull(2) ?: 0.0) + (z.getOrNull(3) ?: 0.0)) / t > 0.25 || s.strength == true || (s.avg != null && s.avg != 0.0 && s.avg >= H.zones[1])) 5.0 else 1.0
                all.add(Triple(s.dur / 60, hard, false))
            }
            // A day lifted with no timed workout behind it: work sets at about three minutes each.
            if (sec("lifts")[k] != null && ss.none { it.strength == true }) { val n = sets(k); if (n > 0) all.add(Triple(n * 3.0, 5.0, true)) }
        }
        val perWk = all.size / 4.0; val r = Math.round(perWk)
        val f = if (r < 1) 0.0 else if (r == 1L) 1.0 else if (r <= 3) 2.5 else 5.0
        val md = if (all.isNotEmpty()) Stats.median(all.map { it.first })!! else 0.0
        val d = if (md < 15) 0.1 else if (md < 30) 0.38 else if (md <= 60) 0.75 else 1.0
        val i = if (all.isNotEmpty()) Stats.median(all.map { it.second })!! else 1.0; val ii = if (i >= 7.5) 10.0 else if (i >= 3) 5.0 else 1.0
        PA(f * ii * d, f, ii, d, perWk, md, all.size, all.any { it.third })
    }
    /** The latest measured waist at or before a day; none without a tape reading. */
    fun waistOn(k: String): Double? = sec("waist").keys.filter { it <= k }.maxOrNull()?.let { sec("waist")[it] as Double }
    data class Rhr(val v: Double, val n: Int)
    /** Resting heart rate over four weeks, on one consistent scale. */
    fun rhr28(end: String = today): Rhr? {
        val v = range(28, end).mapNotNull { M.restingHR(it)?.v }.filter { it.isFinite() }
        return if (v.size >= 5) Rhr(Stats.median(v)!!, v.size) else null
    }
    fun vo2Of(sex: Any?, age: Double, pa: Double, waist: Double, rhr: Double): Double {
        val c = VO2M[sex] ?: VO2M["m"]!!
        return c[0] - c[1] * age + c[2] * pa - c[3] * waist - c[4] * rhr
    }
    data class Lever(val k: String, val t: String, val dv: Double, val how: String, val rr: Double)
    data class Fitness(
        val P: PA, val need: String? = null, val v: Double? = null, val lo: Double? = null, val hi: Double? = null, val see: Double? = null, val mets: Double? = null,
        val band: Int? = null, val rhr: Double? = null, val nR: Int? = null, val waist: Double? = null, val age: Double? = null, val levers: List<Lever> = emptyList(),
        val was: Double? = null, val dv: Double? = null,
    )
    fun fitness(end: String = today): Fitness = M.cached("FIT$end") {
        val p = profile
        // Years from the date of birth (midnight UTC, as Date.parse reads a bare date) to local noon on `end`.
        val dob = LocalDate.parse(p["dob"] as String).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
        val age = (LocalDate.parse(end).atTime(12, 0).atZone(I.zone).toInstant().toEpochMilli() - dob) / (365.25 * Model.DAY)
        val R = rhr28(end); val P = paIndex(end); val wc = waistOn(end)
        if (R == null || !age.isFinite() || wc == null || wc == 0.0) return@cached Fitness(P, need = if (R == null) "rhr" else "waist")
        val c = VO2M[p["sex"]] ?: VO2M["m"]!!; val v = vo2Of(p["sex"], age, P.pa, wc, R.v); val mets = v / MET
        val band = if (mets < 7.9) 0 else if (mets < 10.9) 1 else 2
        // What each lever is worth, in ml/kg/min and as the cohort risk that goes with it.
        val nextF = if (P.f < 1) 1.0 else if (P.f < 2.5) 2.5 else 5.0; val nextD = if (P.d < 0.75) 0.75 else P.d
        val perKg = M.projection().perKg
        val paT = if (nextF > P.f) "${if (nextF == 5.0) "4 or more" else if (nextF == 2.5) "2–3" else "1"} sessions a week"
            else if (nextD > P.d) "Sessions of 30–60 min" else if (P.i < 10) "Some near-maximal intervals" else null
        val levers = listOf(
            Triple("rhr", "Resting heart rate 5 bpm lower", c[4] * 5) to "Zone 2 cardio three times a week lowers it over 8–12 weeks.",
            Triple("waist", "Waist 5 cm smaller", c[3] * 5) to (if (perKg != null && perKg != 0.0) "About ${Model.jsStr(Model.r1(5 / perKg))} kg of fat loss at your own rate of waist change."
                else "Roughly 5 kg of fat loss for most people; your own rate shows once there are three waist readings."),
            Triple("pa", paT, c[2] * ((if (nextF > P.f) nextF * P.i * maxOf(P.d, 0.75) else if (nextD > P.d) P.f * P.i * nextD else P.f * 10 * P.d) - P.pa)) to
                "Counts lifting and cardio alike: how often, how long and how hard.",
        ).filter { (l, _) -> !l.second.isNullOrEmpty() && l.third > 0.05 }
            .map { (l, how) -> Lever(l.first, l.second!!, l.third, how, RR_MET.pow(l.third / MET)) }.sortedByDescending { it.dv }
        // Eight weeks ago, the same way, for the change.
        val k8 = shift(end, -56); val R8 = rhr28(k8); val w8 = waistOn(k8)
        val was = if (R8 != null && w8 != null && w8 != 0.0) vo2Of(p["sex"], age - 56 / 365.25, paIndex(k8).pa, w8, R8.v) else null
        Fitness(P, null, v, v - 1.96 * c[5], v + 1.96 * c[5], c[5], mets, band, R.v, R.n, wc, age, levers, was, if (was != null) v - was else null)
    }

    // ---------- sleep timing and strength ----------
    data class Jetlag(val nf: Int, val nw: Int, val v: Double? = null, val later: Boolean? = null, val msf: Double? = null, val msw: Double? = null)
    /** Social jetlag (Wittmann 2006): mid-sleep on free days (Saturday and Sunday mornings) against workdays. */
    fun socialJetlag(end: String = today): Jetlag = M.cached("SJL$end") {
        val free = ArrayList<Double>(); val work = ArrayList<Double>()
        for (k in range(42, end)) {
            val m = M.midpoint(k) ?: continue
            val wd = LocalDate.parse(k).dayOfWeek
            (if (wd == DayOfWeek.SATURDAY || wd == DayOfWeek.SUNDAY) free else work).add(m)
        }
        if (free.size < 3 || work.size < 6) return@cached Jetlag(free.size, work.size)
        val msf = Stats.mean(free)!!; val msw = Stats.mean(work)!!; val d = (msf - msw) / 60
        Jetlag(free.size, work.size, abs(d), d > 0, msf, msw)
    }
    data class Strength(val perWk: Double, val days: Double, val est: Boolean)
    /** Muscle-strengthening minutes a week over four weeks (Momma 2022: most benefit at 30–60). */
    fun strengthMin(end: String = today): Strength {
        var min = 0.0; var days = 0; var est = false
        for (k in range(28, end)) {
            val ss = M.sessions(k).filter { it.strength == true && it.dur >= 300 }
            if (ss.isNotEmpty()) { min += ss.fold(0.0) { a, s -> a + s.dur / 60 }; days++ }
            else if (sec("lifts")[k] != null) { val n = sets(k); if (n > 0) { min += n * 3; days++; est = true } }
        }
        return Strength(min / 4, days / 4.0, est)
    }

    // ---------- every marker ----------
    /** One measure: its value as shown ([v], a number or text), where you sit ([st]: 0 needs attention, 1 in between, 2 where the
     * evidence puts the most benefit), the value read against the scale ([at]), and what the cohorts showed ([s]). */
    data class Marker(val id: String, val t: String, val v: Any?, val u: String?, val st: Int?, val at: Double?, val s: String, val ev: String,
                      val ci: List<Double>? = null, val raw: Double? = null)
    fun markers(end: String = today): List<Marker> = M.cached("MK$end") {
        val p = profile; val out = ArrayList<Marker>(); val age = M.ageYears(); val fmt = Model::fmt; val r1 = { x: Double -> Model.jsStr(Model.r1(x)) }
        val F = fitness(end)
        if (F.v != null) {
            val L = F.levers.firstOrNull()
            out.add(Marker("fit", "Fitness, estimated", Model.r1(F.v), "ml/kg/min", F.band, F.v,
                "${r1(F.mets!!)} METs, ${listOf("low", "middle", "high")[F.band!!]} in the cohorts (95% range ${Math.round(F.lo!!)}–${Math.round(F.hi!!)}).${
                    if (L != null) " Biggest lever: ${L.t.lowercase()}, +${r1(L.dv)}." else ""}", "fitness", ci = listOf(F.lo, F.hi)))
        } else out.add(Marker("fit", "Fitness, estimated", null, null, null, null,
            if (F.need == "rhr") "Needs 5 resting heart rates in 4 weeks: morning checks with the strap, or the watch." else "Needs a waist measurement.", "fitness"))
        val SR = M.stepRun(range(28, end)); val stv = SR.vals
        val left = if (SR.out.isNotEmpty()) " ${Model.plural(SR.out.size, "day")} left out: watch worn under ${Model.WEAR_H} h." else ""
        if (stv.size >= 14) {
            val s = Stats.median(stv)!!; val hr = stepsHR(s); val top = if (age >= 60) 6000.0 else 8000.0
            out.add(Marker("steps", "Steps a day", fmt(s), "4-week median", if (s >= top) 2 else if (s >= 5800) 1 else 0, s,
                "Cohorts at this level: ${if (hr < 1) "${Math.round((1 - hr) * 100)}% lower mortality than at 3,500" else "the reference level"}. The curve flattens at ${
                    fmt(top)}–${fmt(top + 2000)}${if (s < top) ", ${fmt(top - s)} a day away" else ""}.$left", "steps", raw = s))
        }
        val R = rhr28(end)
        if (R != null) {
            val rr = 1.09.pow((R.v - 60) / 10)
            out.add(Marker("rhr", "Resting heart rate", Math.round(R.v).toDouble(), "bpm", if (R.v < 60) 2 else if (R.v <= 80) 1 else 0, R.v,
                "Each 10 bpm higher went with 9% higher mortality in 1.2 million adults. ${
                    if (R.v >= 60) "At yours: ${Math.round((rr - 1) * 100)}% above a resting rate of 60." else "Below 60: the lowest band."}", "rhrrisk"))
        }
        val wc = waistOn(end); val h = p["h"] as? Double
        if (wc != null && wc != 0.0 && h != null && h != 0.0) {
            val whtr = wc / h
            out.add(Marker("whtr", "Waist ÷ height", Experiments.fixed(whtr, 2), "", if (whtr < 0.5) 2 else if (whtr < 0.6) 1 else 0, whtr,
                if (whtr < 0.5) "Under 0.5: \"keep your waist to less than half your height\"."
                else "${r1(wc - 0.5 * h)} cm of waist above half your height; it predicted heart and metabolic risk better than BMI.", "waist"))
        }
        val sl = range(28, end).mapNotNull(M::sleepOn); val slOut = range(28, end).count { sec("sleep")[it] != null && M.sleepOn(it) == null }
        if (sl.size >= 7) {
            val a = Stats.mean(sl)!!
            out.add(Marker("sleep", "Sleep a night", "${floor(a).toLong()}:${"%02d".format(Math.round((a % 1) * 60))}", "h, 4 weeks",
                if (a >= 7 && a <= 9) 2 else if (a >= 6) 1 else 0, a,
                (if (a < 7) "Under 7 hours: 12% higher mortality in pooled cohorts of 1.4 million. ${fmt((7 - a) * 60)} minutes a night short."
                    else if (a > 9) "Over 9 hours went with higher mortality, though illness behind long sleep explains much of it."
                    else "Within the 7–9 hours adults are advised.") + (if (slOut > 0) " ${Model.plural(slOut, "night")} left out: watch off during it." else ""), "sleepdur"))
        }
        val Q = I.sri(14, end)
        if (Q.v != null) out.add(Marker("sri", "Sleep regularity", Math.round(Q.v).toDouble(), "SRI", if (Q.v >= 81) 2 else if (Q.v >= 71) 1 else 0, Q.v,
            if (Q.v >= 81) "At or above the UK Biobank median of 81."
            else "The least regular fifth (under about 71) had higher mortality than the most regular, more than short sleep alone explained.", "regular"))
        val J = socialJetlag(end)
        if (J.v != null) out.add(Marker("sjl", "Social jetlag", Experiments.fixed(J.v, 1), "h", if (J.v < 1) 2 else if (J.v < 2) 1 else 0, J.v,
            "Weekend nights centre ${Insights.hm(J.msf!!)}, weekdays ${Insights.hm(J.msw!!)}. ${
                if (J.v >= 1) "Each hour of this went with a higher BMI beyond sleep length. Keep weekend wake-up within an hour of weekdays."
                else "Within an hour: your body clock is not being shifted each weekend."}", "sjl"))
        val SM = strengthMin(end); val anyLift = sec("lifts").isNotEmpty() || range(28, end).any { k -> M.sessions(k).any { it.strength == true } }
        // No grade down for more: the cohort curve flattens past 60–140 minutes, it does not turn harmful.
        if (anyLift) out.add(Marker("str", "Strength training", Math.round(SM.perWk).toDouble(), "min a week${if (SM.est) ", est." else ""}",
            if (SM.perWk >= 30) 2 else if (SM.perWk > 0) 1 else 0, SM.perWk,
            if (SM.perWk < 30) "Most of the benefit came by 30–60 minutes a week (10–20% lower mortality); ${fmt(30 - SM.perWk)} more minutes reach it."
            else if (SM.perWk <= 60) "In the 30–60 minutes a week where cohorts saw the most benefit." else "Above 60 a week the extra mortality benefit fades; the gain is in strength and muscle.", "msa"))
        // Active minutes come from heart-rate sessions only; with none in four weeks there is nothing to grade.
        val AW = (0..3).map { M.activityWeek(shift(end, -7 * it)) }; val who = Stats.mean(AW.map { it.who })!!
        if (AW.any { it.n > 0 }) out.add(Marker("aer", "Active minutes", Math.round(who).toDouble(), "a week, 4-week avg", if (who >= 150) 2 else if (who >= 75) 1 else 0, who,
            if (who >= 150) "Meets the WHO 150–300 (vigorous counting double)."
            else "${Math.round(150 - who)} short of the WHO 150. Walks with the strap count when they reach your moderate zone.", "zones"))
        out
    }

    data class Best(val w: Double, val t: String, val s: String)
    /** The one change that is worth the most, judged by what the cohorts saw, for the headline and the top of the card. */
    fun bestLever(Ms: List<Marker> = markers()): Best? {
        if (I.dataDays() < Insights.DATA_MIN) return null
        val F = fitness(); val cand = ArrayList<Best>()
        val by = { id: String -> Ms.firstOrNull { it.id == id } }
        by("steps")?.takeIf { it.st == 0 }?.let { s -> cand.add(Best(0.40, "More steps is your biggest lever",
            "Going from ${s.v} to 6,000 a day went with about ${Math.round((1 - stepsHR(6000.0) / stepsHR(s.raw!!)) * 100)}% lower mortality in cohorts.")) }
        if (by("str")?.st == 0) cand.add(Best(0.15, "Start strength training", "30–60 minutes a week went with 10–20% lower mortality, beyond what cardio gave."))
        val L = F.levers.firstOrNull()
        if (L != null && F.band!! < 2) cand.add(Best(1 - L.rr, "${L.t}: fitness +${Model.jsStr(Model.r1(L.dv))}",
            "≈ ${Math.round((1 - L.rr) * 100)}% lower all-cause risk in cohorts. ${L.how}"))
        by("sleep")?.takeIf { it.st == 0 }?.let { cand.add(Best(0.12, "Sleep is short", it.s)) }
        by("sjl")?.takeIf { it.st == 0 }?.let { cand.add(Best(0.08, "Weekends shift your clock ${it.v} h", it.s)) }
        return cand.sortedByDescending { it.w }.firstOrNull()
    }
}
