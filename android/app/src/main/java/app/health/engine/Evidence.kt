package app.health.engine

import app.health.engine.Model.Companion.fmt
import app.health.engine.Model.Companion.jsStr
import app.health.engine.Model.Companion.r1
import java.math.BigDecimal
import java.math.RoundingMode

/**
 * The evidence sheets with your own figures in them (data.js EVID): the same words as the web engine's, checked word for
 * word in ParityTest. The rest are fixed text in engine/text.json (Text.kt). Bold, italics and links are <b>, <i>, <a>.
 */
@Suppress("UNCHECKED_CAST")
class Evidence(private val F: Facts) {
    private val M get() = F.I.M
    private fun sec(n: String) = M.sec(n)
    private fun why(key: String, label: String) = "<a class=\"why\" href=\"#why-$key\">$label</a>"
    private fun rd(x: Double) = Math.round(x).toString()
    private fun s1(x: Double) = jsStr(r1(x))

    /** The explanation of [key], or null when there is no such sheet. */
    fun body(key: String): String? { val e = Text.evid[key] ?: return null; return e.body ?: live(key) }

    private fun live(key: String): String? = when (key) {
        "kcal" -> { val T = M.targets(); val L = T.live; val R = L.model
            "Resting energy by Mifflin-St Jeor: <b>${fmt(L.bmr)} kcal</b>. Daily burn by formula, from steps and training: <b>${fmt(L.formula)} kcal</b>.${if (R.e != null) " Burn learned from your scale and your log: <b>${fmt(R.e)} kcal</b>, ±${fmt(1.96 * R.sd!!)} (95%)." else ""}<br><br>" +
                "The equation misses by 10–15% in individuals, so the target moves from the formula to your own burn as its interval narrows: today it leans <b>${rd(L.trust * 100)}%</b> on your data (fully once its standard error is 150 kcal or less). Until then it may pull at most 25% from the formula; after that your own burn is used as measured.<br><br>" +
                "Daily burn <b>${fmt(L.tdee)}</b> less a deficit of <b>${fmt(L.deficit)}</b> gives <b>${fmt(L.live)} kcal</b>. The deficit is your pace times the energy in a kilogram of <i>your</i> change (${fmt(L.rho)} kcal/kg, see ${why("burn", "the burn")}). " +
                if (T.locked) "Your target is held at <b>${fmt(T.kcal)} kcal</b> until ${Text.weekday(T.next)}, so it does not wobble with each day's steps. ${why("lock", "Why weekly")}" else "" }
        "rate" -> { val P = Text.pace[sec("settings")["pace"]]!!
            "Losing 0.7% of body weight a week while lifting preserved and slightly increased lean mass. Losing 1.4% a week did not, and the slower group gained more strength. Reviews of dieting lifters land on 0.5–1% a week.<br><br>" +
                "Your pace is <b>${P.n.lowercase()}</b>${if (P.rate != 0.0) ": ${jsStr(P.rate)}% a week, about ${s1(P.rate / 100 * M.targets().live.wt)} kg" else ""}. Change it in You › Goal. If the trend drops faster than 1% a week, the app tells you to eat more." }
        "protein" -> { val T = M.targets(); val adj = rd(T.live.adj)
            "Muscle gain from resistance training stops improving above about 1.6 g of protein per kg a day. Fat mass does not need protein, so the app uses an adjusted weight of $adj kg: ${jsStr(T.live.pf)} × $adj ≈ <b>${jsStr(T.full)} g</b>. In a trial of 40 young men on a steep deficit with hard training, 2.4 g/kg against 1.2 lost more fat (4.8 against 3.5 kg) and gained a little lean mass.<br><br>" +
                "${T.step?.let { "You are on step ${it.i + 1} of ${it.of}: <b>${jsStr(T.protein)} g</b> a day." } ?: "Your target is the full amount."} When your complete days average well below it, the target starts at half, then seven tenths, then all of it. Each Monday, an average of nine tenths of the step you are on moves you up one; a step is never taken back. I found no trial of protein raised this way: the steps borrow from walking trials, where goals near what people already did were met far more often. You can switch it off in You › Goal.<br><br>" +
                "Two plates of poli, bhaji and varan give about 30–40 g. That gap is why whey, soya, usal and dahi carry this plan." }
        "spread" -> { val T = M.targets(); val P = T.live.perMeal
            "Muscle protein synthesis responds to each meal, and about 0.4 g per kg per meal saturates the response. Spread across three or four meals, that is <b>${jsStr(P)} g</b> at each main meal for you.${if (T.perMeal < P) " While your daily target is on a step, the app asks for <b>${jsStr(T.perMeal)} g</b>." else ""} A 15 g breakfast and a 70 g dinner add up to the same total but give the muscle fewer chances to build.<br><br>" +
                "The daily total matters most; spreading it is the refinement." }
        "project" -> { val P = M.projection()
            "Each waist measurement is paired with your smoothed weight on that day, and a straight line is fitted through the pairs. ${if (P.perKg != null) "So far your waist has moved <b>${s1(P.perKg)} cm per kg</b> (${P.n} measurements)." else "It needs three waist measurements across at least 2 kg of change."} " +
                "Projecting forward assumes the line stays straight and the current rate holds; both drift, so the dates move as you log. The range under each date is the 95% interval of the weight trend’s rate over 21 days." }
        "steps" -> { val S = F.factOf("stepTarget"); val was = S.x["was"] as Double?
            "Mortality fell steadily with more daily steps and levelled off around 8,000–10,000 in adults under 60, and the benefit began well below that. So the goal stays near what you do: each morning it is the 60th percentile of your last nine days with a count, a level you already pass about four days in ten. Days the watch was off and counts that look broken are left out. " +
                "It moves up and down with you, never during a day, and stops at 10,000, where the curve is flat. Today it is <b>${fmt(S.value as Double)}</b>${if (was != null) "; yesterday it was ${fmt(was)}" else ""}.<br><br>In a trial of 20 inactive adults, mostly women, goals set this way were met on 58% of days, against 23% for a fixed 10,000. It is one small trial. You can fix the goal yourself in You › Goal." }
        "lift" -> "Muscle growth rises with weekly sets per muscle, and training a muscle at least twice a week beats once. Your programme is <b>${Text.programs[sec("settings")["prog"]]!!.n.lowercase()}</b>, trained in openGym from the plan file Health makes. Stop 1–3 reps short of failure. ${why("block", "How the block is set up")}<br><br>" +
            if (sec("profile")["shoulder"] == true) "With shoulder care on, pressing is neutral-grip or angled, laterals stop at shoulder height, and overhead pressing and flyes are swapped for movements that never reach the provocative end range."
            else "Turn on shoulder care in You › Training if a shoulder is sore: the plan then keeps every exercise out of the positions that provoke it."
        "trimp" -> { val H = M.hrProfile()
            "Each session's load is Edwards' zone TRIMP, a simple form of Banister's training impulse: minutes at 50–59% of maximum heart rate count once, 60–69% twice, and so on up to five times at 90% and above. Your maximum is <b>${jsStr(H.max)}</b> bpm (${if (H.maxSrc == "seen") "the highest the strap has seen" else "from your age, until the strap sees higher"}).<br><br>" +
                "Only heart rate that is really there counts: the strap's trace, or the watch's once it has been matched to the strap. A session without either, lifting logged with no timed workout, or a strap session saved before traces were kept, is left out and named, not guessed.<br><br>" +
                "The last 7 days are shown beside your usual week over the last four, and monotony (Foster: the week's average daily load divided by its spread; above about 2, every day is alike) as context. The ratio of this week to the usual is not shown as an injury risk: re-analysis found that reading does not hold up." }
        "zones" -> { val H = M.hrProfile(); val z = H.zones
            "Intensity is a share of your heart-rate reserve, the gap between resting and maximum (Karvonen): moderate is 40–59%, vigorous 60–89%. For you: moderate <b>${jsStr(z[0])}–${jsStr(z[1] - 1)}</b>, vigorous <b>${jsStr(z[1])}–${jsStr(z[2] - 1)}</b> bpm.<br><br>" +
                "Maximum: ${if (H.maxSrc == "seen") "<b>${jsStr(H.max)}</b>, the highest your chest strap has recorded, which beats the formula's ${jsStr(H.est)}" else "<b>${jsStr(H.max)}</b> by 208 − 0.7 × age; formulas miss by about 10 bpm either way, so the first workout that goes higher replaces it"}. Resting: <b>${jsStr(H.rest)}</b>, ${H.restSrc}.<br><br>" +
                "WHO advises 150–300 moderate minutes a week, vigorous counting double, and muscle-strengthening on 2 or more days." }
        "balance" -> { val L = M.targets().live
            "Intake on complete days, minus the energy your body change represents, is the energy you burn. Health works it out every day with the energy model (${why("burn", "how")}), not from a fixed 7,700 kcal per kilogram: at your size a kilogram of change holds about <b>${fmt(L.rho)} kcal</b>.<br><br>" +
                "When the learned burn sits far below the formula (${fmt(L.formula)} kcal), unlogged oil, snacks or outside meals are the commonest reason, not a slow metabolism. It does not matter for the target: the target is built on the same log, so it lands where it should either way." }
        "burn" -> { val R = M.energy.result; val bf = R.bf ?: M.energy.bodyFat(M.today)
            "Every morning weigh-in and every completely logged day go into a Kalman filter that tracks two hidden numbers: your true weight under the scale's noise, and the energy you burn a day. Weight tomorrow = weight today + (eaten − burned) ÷ the energy in a kilogram of change; the burn itself may drift slowly (adaptation, a new routine).<br><br>" +
                "A kilogram of change is not 7,700 kcal for everyone: the share that is fat depends on how much fat there is (Forbes), and fat holds 9,440 kcal/kg against 1,816 for lean tissue with its water (Hall). Your body fat, <b>${s1(bf.pct)}%</b>, comes from ${if (bf.src == "rfm") "your waist and height (Relative Fat Mass, calibrated against DXA in 12,581 adults)" else "your BMI and age (add a waist measurement for a better estimate)"}; so about <b>${rd((R.fatShare ?: 0.7) * 100)}%</b> of a change is fat and a kilogram holds <b>${fmt(R.rho ?: 7400.0)} kcal</b>.<br><br>" +
                "Days without a complete log add uncertainty, not bias. The scale's own day-to-day noise is measured from your weigh-ins (yours: ±${s1(R.noise ?: 0.7)} kg). The same principle, run with a metabolic model on weigh-ins alone, came within 40 kcal/d of doubly labelled water on average over two years in the CALERIE trial, and within 215 kcal/d for individuals.<br><br>${F.burnWords(R)}" }
        "dfa" -> { val T = thresholds()
            "During cardio the strap sends every beat-to-beat interval. Every 30 seconds the app takes the last two minutes of them and works out <b>α1</b>, the short-term scaling exponent of detrended fluctuation analysis: how much each beat's timing depends on the ones before. At easy effort the pattern is well correlated (α1 near 1); as effort rises it breaks down, and a value of 0.75 has matched the first ventilatory threshold in recreational runners, people with heart disease, and the first lactate threshold in elite triathletes. 0.5 sits near the second threshold.<br><br>" +
                "A threshold is estimated only when a session actually crosses 0.75: a straight line of α1 on heart rate through the windows between 0.5 and 1.1, at least six windows, 15 bpm of range and a clear negative relation. Missed beats bias α1, so a window with more than 5% corrected beats is dropped; under 3% the bias is small and the threshold moved by under a beat in testing. A chest strap is needed: wrist sensors do not give true beat-to-beat intervals.${if (T.isNotEmpty()) "<br><br>Yours so far: <b>${T.joinToString(", ") { jsStr(it) }} bpm</b>, newest first." else ""} " +
                "The agreement in the studies is within a few beats on average but about ±15 bpm for an individual test, so three estimates that agree are worth more than one." }
        "rf" -> { val r = (M.S["meta"] as J)["rf"] as? J
            "Heart rate and blood pressure each have their own rhythm. At one breathing rate, different for each person and usually between 4.5 and 6.5 breaths a minute, breathing drives both in step and the swing in heart rate is largest: the resonance frequency. It depends mainly on blood volume, so taller people tend to resonate slower, and it is stable over months.<br><br>" +
                "The finder runs the standard protocol: two minutes at each of 6.5, 6, 5.5, 5 and 4.5 breaths a minute. For each rate it measures the peak-to-trough swing of your heart rate per breath, the main criterion, and the height of the low-frequency peak; the largest swing wins, and a near tie goes to the stronger peak. " +
                if (r != null) "Yours, found ${Facts.dateLabel(r["at"] as String)}: <b>${jsStr(r["rate"])}</b> a minute." else "" }
        "fitness" -> { val V = F.K.fitness()
            "Aerobic fitness (VO2peak) is one of the strongest single predictors of mortality: in 33 cohorts with 102,980 people, each 1 MET higher (3.5 ml/kg/min) went with <b>13% lower all-cause mortality</b>, and below 7.9 METs risk was 70% higher than at 10.9 or more.<br><br>" +
                "Measuring it takes a maximal treadmill test. The HUNT study measured it directly in 4,260 healthy adults and found that age, waist, resting heart rate and leisure activity together explained 61% of it in men and 56% in women. The app uses that equation, with your waist, your 4-week resting heart rate on one consistent scale, and an activity index built from what you actually did (sessions a week, their median length, how hard by heart rate).${
                    if (V.v != null) "<br><br>Today: <b>${s1(V.v)} ml/kg/min</b> (${s1(V.mets!!)} METs). Resting heart rate ${rd(V.rhr!!)} from ${V.nR} days, waist ${s1(V.waist!!)} cm, ${s1(V.P.perWk)} sessions a week of about ${rd(V.P.min)} minutes, activity index ${s1(V.P.pa)} of 50." else ""}<br><br>" +
                "It is an estimate: 95% of people sit within about ±${if (sec("profile")["sex"] == "f") 10 else 11} ml/kg/min of it. For tracking <i>change</i> it does better: in an independent cohort retested over years it followed measured changes with an error of 3.6, so the app only calls a change beyond that." }
        "sjl" -> { val J = F.K.socialJetlag()
            "Social jetlag is the gap between the middle of your sleep on free days and on workdays: the shift your body clock goes through every weekend, as if flying across time zones and back. In a population survey of about 65,000 people, more of it went with a higher BMI beyond what sleep length explained.<br><br>" +
                "The app takes the middle of each night from the watch, compares the nights ending on Saturday and Sunday mornings with the rest, over six weeks${if (J.v != null) ": <b>${BigDecimal(J.v).setScale(1, RoundingMode.HALF_UP).toPlainString()} hours</b>, weekends ${if (J.later == true) "later" else "earlier"} (from ${J.nf} weekend and ${J.nw} weekday nights)" else ""}. " +
                "Under an hour is small. The fix is a wake-up time on weekends within an hour of weekdays, with morning light." }
        "msa" -> { val G = F.K.strengthMin()
            "Independent of aerobic activity, muscle-strengthening activity went with 10–17% lower all-cause mortality, heart disease, cancer and diabetes. The curve was J-shaped: the most benefit at about <b>30–60 minutes a week</b>, then fading for mortality at much higher volumes (no harm shown for strength itself). Lifting and cardio together beat either alone.<br><br>" +
                "The app counts the minutes of your strength workouts over four weeks${if (G.est) "; days logged without a timed workout count three minutes per work set, set plus rest" else ""}: <b>${rd(G.perWk)} minutes a week</b> on ${s1(G.days)} days." }
        else -> null
    }

    /** Threshold estimates from cardio sessions, newest first (view-training.js thresholds). */
    fun thresholds(): List<Double> = sec("cardio").keys.sortedDescending()
        .flatMap { k -> (sec("cardio")[k] as List<J>).mapNotNull { (it["vt1"] as? Double)?.takeIf { v -> v != 0.0 } } }.take(12)
}
