package app.health.engine

/**
 * The app's words for things it says on more than one screen (words.js). Each idea has one wording, read from the web
 * engine's own constants in ref.json, so the two engines can't name the same reading differently.
 */
object Words {
    private val R get() = Ref.get
    /** The band of your own values, and its name. */
    val USUAL_WORD get() = R.usualWord
    val RANGE get() = R.range
    fun upper1(s: String) = Facts.upper1(s)
    /** The day's recovery verdict: one short word, and what it means you do. */
    val VERDICT_WORD get() = R.verdictWord
    val VERDICT_DO get() = R.verdictDo
    /** Data checks: what each result is called. */
    val CHECK_WORD get() = R.checkWord
    /** A statistic over days that barely differ, and a figure whose inputs look wrong: shown as these. */
    val TOO_FEW get() = R.tooFew
    val NO_CLEAN get() = R.noClean
    /** Day tags, [id, chip, what it means in full], and the question that asks for them the next morning. */
    val DAYTAGS get() = R.dayTagWords
    val DAYTAG_ASK get() = R.dayTagAsk
    val BMI_CUTS get() = R.bmiCuts

    /** The count line of the data checks on You and Insights (short: the You tile, without the passed count when something needs you). */
    fun checksLine(ok: Int, bad: Int, look: Int, na: Int, short: Boolean = false): String {
        if (bad + look == 0) return "All $ok passed${if (na != 0 && !short) " · $na need more data" else ""}"
        return listOf(if (bad != 0) "$bad off" else "", if (look != 0) "$look worth a look" else "", if (short) "" else "$ok passed").filter { it.isNotEmpty() }.joinToString(" · ")
    }
    /** BMI, read against the cut-offs for Asian adults (WHO 2004; India's 2008 consensus). */
    fun bmiLabel(bmi: Double) = "BMI ${Model.jsStr(Model.r1(bmi))} ($BMI_CUTS)"
    fun bmiNote(bmi: Double): String {
        val band = if (bmi >= 25) "the obese band (25 and over)" else if (bmi >= 23) "the overweight band (23 to 25)" else if (bmi >= 18.5) "the healthy band (18.5 to 23)" else "under 18.5, the underweight band"
        return "In $band. Your waist says more about risk than BMI does."
    }
}
