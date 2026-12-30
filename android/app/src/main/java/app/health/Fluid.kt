package app.health

import androidx.compose.animation.core.snap
import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.withInfiniteAnimationFrameNanos
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.sin

// ---------- which way the phone leans, and the time the water keeps ----------

/**
 * What moves every drop of liquid in the app: which way the phone leans (-1…1), a push when the screen is swept aside,
 * and one clock. One sensor and one clock serve them all, and only while some liquid is on a screen you are looking at.
 */
@Stable
class Lean {
    internal var users by mutableIntStateOf(0)
    /** The sweep of a swipe between tabs, added to the lean; back to 0 once it stops. */
    var push by mutableFloatStateOf(0f)
    internal val tilt = mutableFloatStateOf(0f)
    internal val clock = mutableDoubleStateOf(0.0)
}

/** Where nothing leans it (a picture, a test), the water is still. */
val LocalLean = compositionLocalOf { Lean() }

/** Whether figures and rings count up from nothing as they are first drawn, or are there already (a copy in flight). */
val LocalFresh = compositionLocalOf { true }

@Composable
fun LeanSource(lean: Lean, on: Boolean) {
    val ctx = LocalContext.current; val owner = LocalLifecycleOwner.current
    var seen by remember { mutableStateOf(owner.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) }
    DisposableEffect(owner) {
        val o = LifecycleEventObserver { _, e -> if (e == Lifecycle.Event.ON_RESUME) seen = true else if (e == Lifecycle.Event.ON_PAUSE) seen = false }
        owner.lifecycle.addObserver(o); onDispose { owner.lifecycle.removeObserver(o) }
    }
    val run = on && seen && lean.users > 0
    var raw by remember { mutableFloatStateOf(0f) }
    DisposableEffect(run) {
        val sm = ctx.getSystemService(Context.SENSOR_SERVICE) as SensorManager?
        val s = sm?.getDefaultSensor(Sensor.TYPE_GRAVITY) ?: sm?.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
        val l = object : SensorEventListener {
            override fun onSensorChanged(e: SensorEvent) { raw = (-e.values[0] / SensorManager.GRAVITY_EARTH).coerceIn(-0.7f, 0.7f) }
            override fun onAccuracyChanged(s: Sensor?, a: Int) {}
        }
        if (run && sm != null && s != null) sm.registerListener(l, s, SensorManager.SENSOR_DELAY_UI)
        onDispose { sm?.unregisterListener(l); raw = 0f }
    }
    val t = animateFloatAsState(if (run) raw + lean.push else 0f, Springs.water(), label = "lean")
    LaunchedEffect(run) {
        if (!run) return@LaunchedEffect
        var last = 0L
        // On a 120 Hz screen the water moves every other frame: slow as it is, no eye can tell, and it leaves the frames to what moves fast.
        while (true) withInfiniteAnimationFrameNanos { now -> if (last != 0L && now - last < 14_000_000L) return@withInfiniteAnimationFrameNanos; if (last != 0L) lean.clock.doubleValue += ((now - last) / 1e9).coerceAtMost(0.05); last = now; lean.tilt.floatValue = t.value }
    }
    if (!run) lean.tilt.floatValue = 0f
}

// ---------- the liquid in a ring ----------

/** How a ring's liquid behaves: it beats like a heart, fizzes like a drink, or drifts like a slow tide. */
enum class Mood { Beat, Fizz, Tide }

/** Sets a ring's liquid sloshing, as a knock does, and lets it settle. */
internal suspend fun Animatable<Float, *>.knock() { @Suppress("UNCHECKED_CAST") (this as Animatable<Float, androidx.compose.animation.core.AnimationVector1D>).let { it.snapTo(7f); it.animateTo(0f, Springs.slosh()) } }

/** One heartbeat, 0 to 1, at [bpm] on the clock everything liquid shares: a lub and a smaller dub, then rest. */
internal fun beat(t: Double, bpm: Int): Float = ((t * bpm / 60.0) % 1.0).toFloat().let { bump(it, 0.10f, 0.055f) + 0.55f * bump(it, 0.32f, 0.07f) }
private fun bump(f: Float, at: Float, w: Float): Float { val d = (f - at) / w; return exp(-d * d) }

/**
 * Liquid as high as [level]. It rises on a spring, keeps level as the phone leans and sloshes when knocked; [mood] is
 * its character, and a beating one keeps time at [bpm]. With motion off it is still.
 */
@Composable
internal fun Liquid(level: Float, color: Color, mood: Mood, modifier: Modifier, slosh: Animatable<Float, *>? = null, bpm: Int = 60) {
    val moving = LocalMotion.current; val lean = LocalLean.current; val fresh = LocalFresh.current
    if (moving) DisposableEffect(lean) { lean.users++; onDispose { lean.users-- } }
    val lv = remember { Animatable(if (moving && fresh) 0f else level) }
    LaunchedEffect(level, moving) { if (moving) lv.animateTo(level, Springs.fill()) else lv.snapTo(level) }
    Canvas(modifier) {
        val r = size.minDimension / 2; val c = center
        if (lv.value <= 0.005f) return@Canvas
        val t = lean.clock.doubleValue
        val beat = if (mood == Mood.Beat) beat(t, bpm) else 0f
        clipPath(Path().apply { addOval(Rect(c, r)) }) {
            val top = c.y + r - lv.value * 2 * r - beat * r * 0.07f
            val speed = when (mood) { Mood.Beat -> 1.6; Mood.Fizz -> 2.6; Mood.Tide -> 0.9 }
            val calm = when (mood) { Mood.Beat -> 1.1f + 1.5f * beat; Mood.Fizz -> 1.5f; Mood.Tide -> 2.6f }
            val waves = if (mood == Mood.Tide) 0.9f else 1.3f
            val amp = (calm + (slosh?.value ?: 0f)) * density
            val ph = ((t * speed) % (2 * PI)).toFloat()
            fun y(x: Float, p: Float, a: Float) = top + a * sin(x / size.width * 2f * PI.toFloat() * waves + p) - lean.tilt.floatValue * (x - c.x) * 0.7f
            fun wave(p: Float, a: Float, col: Color) {
                val w = Path(); w.moveTo(0f, size.height); var x = 0f
                while (x <= size.width + 4f) { w.lineTo(x, y(x, p, a)); x += 3f }
                w.lineTo(size.width, size.height); w.close(); drawPath(w, col)
            }
            wave(ph + PI.toFloat(), amp * 0.8f, color.copy(alpha = 0.13f))
            wave(ph, amp, color.copy(alpha = 0.22f))
            // Small bubbles, each on its own way up; they thin out as they near the top.
            if (mood == Mood.Fizz && moving) for (i in 0 until 6) {
                val go = ((t * (0.16 + 0.035 * (i % 3)) + i * 0.37) % 1.0).toFloat()
                val x = c.x + ((i * 0.61f) % 1f - 0.5f) * r * 1.3f + sin(go * 9f + i) * 2f * density
                val yy = size.height + (y(x, ph, amp) - size.height) * go
                drawCircle(color.copy(alpha = 0.42f * (1f - go) * (go * 6f).coerceAtMost(1f)), (1.1f + 0.5f * (i % 3)) * density, Offset(x, yy))
            }
        }
    }
}

// ---------- one way to change what a screen shows ----------

/** One part giving way to another beside it: [dir] 1 when the new one is to the right, -1 to the left. The same everywhere. */
internal fun beside(dir: Int, moving: Boolean = true): ContentTransform =
    if (!moving) fadeIn(snap()) togetherWith fadeOut(snap()) else (slideInHorizontally(Springs.medium()) { dir * it / 4 } + fadeIn(Springs.light())) togetherWith (slideOutHorizontally(Springs.medium()) { -dir * it / 5 } + fadeOut(Springs.gone()))
