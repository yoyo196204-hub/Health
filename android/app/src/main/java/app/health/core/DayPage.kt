package app.health.core

import app.health.engine.*
import app.health.engine.Model.Companion.fmt
import app.health.engine.Model.Companion.jsStr
import app.health.engine.Model.Companion.plural
import app.health.engine.Model.Companion.r1

/** One day as a single story on one axis of time (engine/Timeline.kt), as Day.kt draws it: the figures and words of each event (view-timeline.js). */
class DayPage(private val c: Core) {
    /** The day an address names ("20261119"), today when it names none or one still to come. */
    private fun day(key: String): String {
        val k = if (Regex("\\d{8}").matches(key)) "${key.take(4)}-${key.substring(4, 6)}-${key.substring(6)}" else c.today
        return if (k <= c.today && try { java.time.LocalDate.parse(k); true } catch (e: Exception) { false }) k else c.today
    }
    private fun label(e: Timeline.Ev): String = when (e.kind) {
        "meal" -> "${Ref.get.mealNames[e.m]} · ${fmt(e.kcal!!)} kcal · ${jsStr(e.p)} g${if (e.approx == true) " · time not logged" else ""}"
        "lift" -> "Strength ${e.day} · ${plural(e.sets!!, "set")}"
        "cardio" -> "Cardio${e.avg?.takeIf { it != 0.0 }?.let { " · avg ${jsStr(it)}" } ?: ""}"
        "check" -> "Morning check · ${jsStr(e.rmssd)} ms"
        "night" -> "Asleep · ${jsStr(e.h)} h"
        else -> mapOf("lab" to "Strap session", "wake" to "Woke", "bed" to "Asleep")[e.kind] ?: ""
    }
    internal fun draw(key: String): Map<String, Any?> {
        val k = day(key); val today = c.today; val nx = Days.shift(k, 1); val D = Timeline(c.M, c.zone).data(k); fun r(x: Double) = Math.round(x)
        val base = linkedMapOf<String, Any?>("k" to k, "title" to Text.wdShort(k), "eyebrow" to if (k == today) "Today" else if (k == Days.shift(today, -1)) "Yesterday" else k.take(4),
            "prev" to Days.shift(k, -1), "next" to if (nx <= today) nx else "")
        if (D == null) return base + ("none" to true)
        val meals = D.ev.filter { it.kind == "meal" }; val hv = D.hr?.v
        val sum = listOfNotNull(listOf(D.wake?.let { c.clock(it) } ?: Facts.DASH, "woke"), hv?.let { listOf("${jsStr(it.min())}–${jsStr(it.max())}", "bpm") },
            D.steps?.let { s -> listOf(fmt(s.sumOf { it.v }), "steps") }, if (meals.isNotEmpty()) listOf(fmt(meals.sumOf { it.kcal!! }), "kcal · ${jsStr(meals.sumOf { it.p!! })} g protein") else null)
        val chips = D.untimed.map { u -> when (u.kind) {
            "tag" -> linkedMapOf("l" to (Ref.get.dayTagWords.firstOrNull { it[0] == u.tag }?.get(1) ?: u.tag), "c" to "fuel")
            "weight" -> linkedMapOf("l" to "${jsStr(r1(u.v!!))} kg", "c" to "body", "i" to "body")
            else -> linkedMapOf("l" to u.day, "c" to "accent", "i" to "train") } }
        return base + linkedMapOf("a" to r(D.a), "b" to r(D.b), "wake" to D.wake?.let(::r), "bed" to D.bed?.let(::r), "sum" to sum, "chips" to chips,
            "ev" to D.ev.map { e -> linkedMapOf("kind" to e.kind, "t" to r(e.t), "end" to e.end?.let(::r), "approx" to (e.approx == true), "kcal" to (e.kcal ?: 0.0), "p" to (e.p ?: 0.0), "l" to if (e.kind == "workout") e.k ?: "" else label(e)) },
            "hr" to D.hr?.let { h -> linkedMapOf("t" to h.t.map(::r), "v" to h.v.map(::r)) }, "steps" to D.steps?.map { listOf(r(it.t), r(it.v)) },
            "ins" to D.insight?.let { linkedMapOf("kind" to it.kind, "t" to r(it.t), "end" to r(it.end), "text" to it.text, "usual" to (it.usual ?: ""), "how" to "#why-timeline") })
    }
}
