package app.health

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

/** A chart's smooth line says only what was measured. */
class CurveTest {
    @Test fun itGoesThroughEveryReading() {
        val c = Curve(floatArrayOf(0f, 1f, 4f, 5f), floatArrayOf(47f, 39f, 52f, 41f))
        c.x.forEachIndexed { i, x -> assertEquals(c.y[i], c.at(x), 1e-3f) }
    }

    @Test fun itNeverPassesTheReadingsEitherSide() {
        val r = Random(7)
        repeat(300) {
            val n = r.nextInt(2, 40); var at = 0f
            val x = FloatArray(n) { at += 0.2f + r.nextFloat() * 6f; at }; val y = FloatArray(n) { r.nextFloat() * 100f }
            val c = Curve(x, y)
            for (i in 0 until n - 1) for (k in 0..20) {
                val v = c.at(x[i] + (x[i + 1] - x[i]) * k / 20f)
                assertTrue("$v between ${y[i]} and ${y[i + 1]}", v >= minOf(y[i], y[i + 1]) - 0.01f && v <= maxOf(y[i], y[i + 1]) + 0.01f)
            }
        }
    }

    @Test fun itHoldsLevelPastItsEnds() {
        val c = Curve(floatArrayOf(2f, 3f), floatArrayOf(10f, 20f))
        assertEquals(10f, c.at(-5f), 0f); assertEquals(20f, c.at(9f), 0f)
    }
}
