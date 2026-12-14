package app.health.engine

// Which session is next and what it holds: a port of train.js nextDay(), sessionPlan(), painRun(), altPool() and the kit
// checks they use. The programme's days come in a fixed rotation; then dumbbells-at-home versions, then shoulder care,
// then the day's own swaps. Reads the state and writes nothing.

@Suppress("UNCHECKED_CAST")
class Train(val M: Model) {
    private val R get() = Ref.get
    private fun sec(n: String) = M.sec(n)
    private val settings get() = sec("settings")
    private val profile get() = sec("profile")

    data class Lift(val id: String, val base: String, val sets: Double, val lo: Double, val hi: Double, val note: String, val from: String?, val why: String)
    data class Plan(val day: String, val name: String, val focus: String, val lifts: List<Lift>, val retired: List<String>)
    data class Pain(val last: String?, val run: Int)

    private val progId get() = settings["prog"] as String
    fun prog(): Map<String, Ref.PlanDay> = R.progDays[progId]!!
    fun equipHas(id: String, word: String) = (R.exd[id]?.eq ?: "").lowercase().contains(word)
    fun freeKit(id: String) = equipHas(id, "dumbbell") || equipHas(id, "bodyweight") || equipHas(id, "band") || equipHas(id, "floor")

    /** The day after the last one you did in this programme: rotation, not the calendar, so a missed day skips nothing. */
    fun nextDay(before: String): String {
        val order = prog().keys.toList(); val lifts = sec("lifts")
        val last = lifts.keys.filter { it < before && (lifts[it] as J)["prog"] == progId }.maxOrNull() ?: return order[0]
        val i = order.indexOf((lifts[last] as J)["day"])
        return order.getOrNull((i + 1) % order.size) ?: order[0]
    }

    /** Shoulder reports for one exercise, newest first, stopping at the day you brought it back. */
    fun painRun(id: String, before: String): Pain {
        var run = 0; var last: String? = null; val lifts = sec("lifts"); val cleared = sec("cleared")[id] as? String
        for (k in lifts.keys.filter { it < before }.sorted().reversed()) {
            if (cleared != null && k <= cleared) break
            val st = ((lifts[k] as J)["sx"] as? J)?.get(id) as? String ?: continue
            if (last == null) last = st
            if (st == "pain") run++ else break
        }
        return Pain(last, run)
    }

    private fun primaryOf(id: String): String? { val h = R.exd[id]?.hits ?: return null; return h.keys.firstOrNull { h[it] == 1.0 } ?: h.keys.firstOrNull() }
    /** Other exercises for the same main muscle: closest first, then always-available kit, then the least technical. */
    fun altPool(id: String, free: Boolean = false, busy: Set<String> = emptySet(), safe: Boolean = profile["shoulder"] == true): List<String> {
        val prim = primaryOf(id) ?: return emptyList()
        val share = { k: String -> R.exd[k]!!.hits[prim] ?: 0.0 }
        return R.exd.keys.filter { k -> k != id && k !in busy && share(k) != 0.0 && (!free || freeKit(k)) && (!safe || R.exd[k]!!.sh == "safe") }
            .sortedWith(compareByDescending<String> { share(it) }.thenBy { if (freeKit(it)) 0 else 1 }.thenBy { R.exd[it]!!.demand })
    }

    /** The programme day for day k, with home kit, shoulder care and the day's swaps applied. */
    fun sessionPlan(k: String, dayId: String): Plan = M.cached("plan$k$dayId$progId") {
        val D = prog()[dayId]!!; val home = profile["equip"] == "home"; val care = profile["shoulder"] == true
        val out = ArrayList<Lift>(); val used = HashSet<String>(); val retired = ArrayList<String>()
        val swaps = sec("swaps")[k] as? J
        for (l in D.lifts) {
            var id = l[0] as String; var from: String? = null; var why = ""
            if (home && !freeKit(id)) {
                val hm = R.home[id]
                val h = if (hm != null && hm !in used) hm else altPool(id, free = true, busy = used).firstOrNull()
                if (h != null) { from = id; id = h; why = "Dumbbells-at-home version." }
            }
            if (care && R.shoulderSub[id] != null) {
                val alt = R.shoulderSub[id]!!.firstOrNull { it !in used && (!home || freeKit(it)) } ?: continue
                from = from ?: id; id = alt; why = "Shoulder care: the same muscles without the end-range position."
            }
            if (care) {
                val P = painRun(id, k)
                if (P.run >= 2) { retired.add(id); continue }
                if (P.last == "pain") {
                    val alt = altPool(id, free = home, busy = used, safe = true).firstOrNull()
                    if (alt != null) { from = from ?: id; id = alt; why = "Pain reported here last session, so it is swapped today." }
                }
            }
            val base = id; val sw = swaps?.get(id) as? String
            if (sw != null && R.exd[sw] != null && sw !in used) { from = from ?: id; id = sw; why = "Swapped for today." }
            if (id in used) continue
            used.add(id)
            out.add(Lift(id, base, l[1] as Double, l[2] as Double, l[3] as Double, (l.getOrNull(4) as? String) ?: "", from, why))
        }
        Plan(dayId, D.n, D.focus, out, retired)
    }
}
