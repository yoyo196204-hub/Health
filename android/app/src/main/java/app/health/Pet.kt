package app.health

import androidx.compose.foundation.layout.Column
import androidx.compose.ui.window.PopupProperties
import androidx.compose.ui.window.Popup
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin
import kotlin.random.Random

/**
 * Bean: a small creature beside the greeting whose mood is this morning's recovery (the same verdict as the
 * Recovery ring) and whose eyelids are last night's sleep against what you need. It makes nothing up: with no
 * verdict yet it is only curious. Tap it and it hops and says how it feels; drag it and it stretches after the finger,
 * then springs home. Turned off in Me › Feel › Pet. Everything it reads is in [PetMood.of], so another creature or
 * another rule is one place to change.
 */
class PetMood(val body: (Palette) -> Color, val breathMs: Int, val bounce: Float, val smile: Float, val line: String) {
    companion object {
        /** [rec] is the recovery level (go, care, easy, unknown); [sleepF] is hours slept over hours needed, 0 if no night. */
        fun of(rec: String, sleepF: Float): PetMood = when (rec) {
            "go" -> PetMood({ it.good }, 2400, 1f, 1f, "Recovered and ready. Let's go.")
            "care" -> PetMood({ it.mid }, 3200, 0.6f, 0.3f, "Halfway recovered. Easy does it.")
            "easy" -> PetMood({ it.sleep }, 4600, 0.3f, -0.4f, "Running low today. Go gently with me.")
            else -> PetMood({ it.accent }, 3000, 0.7f, 0.15f, "Still getting to know you.")
        }.let { m -> if (sleepF in 0.01f..0.75f) PetMood(m.body, m.breathMs + 600, m.bounce * 0.7f, m.smile, "${m.line} Short night, though. Yawn.") else m }
        /** How open the eyes are, 0.35 to 1: a short night shows. */
        fun lids(sleepF: Float) = if (sleepF <= 0.01f) 1f else (0.35f + 0.65f * ((sleepF - 0.5f) / 0.4f)).coerceIn(0.35f, 1f)
    }
}

@Composable
fun Pet(rec: String, sleepF: Float, modifier: Modifier = Modifier) {
    val P = LocalPalette.current; val feel = LocalFeel.current; val moving = LocalMotion.current
    val mood = remember(rec, sleepF) { PetMood.of(rec, sleepF) }
    val lids = PetMood.lids(sleepF)
    val scope = rememberCoroutineScope()
    val sx = remember { Animatable(1f) }; val sy = remember { Animatable(1f) }; val hop = remember { Animatable(0f) }
    val dx = remember { Animatable(0f) }; val dy = remember { Animatable(0f) }
    var blink by remember { mutableFloatStateOf(1f) }
    var said by remember { mutableStateOf(false) }
    var taps by remember { mutableIntStateOf(0) }

    // Read only where it is drawn: read here, it built Bean again at every frame of its breathing.
    val breath = if (moving) rememberInfiniteTransition(label = "pet").animateFloat(
        0f, 1f, infiniteRepeatable(tween(mood.breathMs, easing = FastOutSlowInEasing), RepeatMode.Reverse), label = "breath",
    ) else remember { mutableFloatStateOf(0.5f) }
    // Blinks now and then, at no fixed beat, so it reads as alive rather than looping.
    if (moving) LaunchedEffect(Unit) {
        while (true) {
            delay(2200L + Random.nextLong(2600))
            val b = Animatable(1f); b.animateTo(0.05f, tween(70)) { blink = value }; b.animateTo(1f, tween(120)) { blink = value }
        }
    }
    LaunchedEffect(taps) { if (taps > 0) { said = true; delay(2600); said = false } }

    // A fixed size: what Bean says floats over the screen (a popup) and never widens the header it sits in, which
    // used to push the greeting about and shift Bean itself the moment it spoke.
    val bubble = remember { MutableTransitionState(false) }.apply { targetState = said }
    Box(modifier.size(52.dp).zIndex(1f), contentAlignment = Alignment.Center) {
        Canvas(
            Modifier.size(52.dp)
                .semantics { contentDescription = "Bean, your pet. ${mood.line}" }
                .graphicsLayer {
                    translationX = dx.value; translationY = dy.value + hop.value
                    scaleX = sx.value * (1f + 0.025f * breath.value); scaleY = sy.value * (1f - 0.02f * breath.value)
                    transformOrigin = androidx.compose.ui.graphics.TransformOrigin(0.5f, 1f)
                }
                .pointerInput(mood, moving) {
                    detectTapGestures {
                        taps++; feel("ok")
                        if (!moving) return@detectTapGestures
                        scope.launch { sx.snapTo(1.22f); sy.snapTo(0.78f); launch { sx.animateTo(1f, Springs.bouncy()) }; sy.animateTo(1f, Springs.bouncy()) }
                        scope.launch { hop.animateTo(-16.dp.toPx() * (0.5f + mood.bounce), Springs.light()); hop.animateTo(0f, Springs.bouncy()) }
                    }
                }
                .pointerInput(moving) {
                    if (!moving) return@pointerInput
                    // Stretches after the finger with a growing resistance, then springs home with a wobble.
                    val reach = 26.dp.toPx(); var rx = 0f; var ry = 0f
                    val home = { feel("swipe"); rx = 0f; ry = 0f
                        scope.launch { dx.animateTo(0f, Springs.bouncy()) }; scope.launch { dy.animateTo(0f, Springs.bouncy()) }
                        scope.launch { sx.animateTo(1f, Springs.bouncy()) }; scope.launch { sy.animateTo(1f, Springs.bouncy()) }; Unit }
                    detectDragGestures(onDragEnd = home, onDragCancel = home) { ch, d ->
                        ch.consume(); rx += d.x; ry += d.y
                        val nx = rubber(rx, reach); val ny = rubber(ry, reach)
                        val pull = (kotlin.math.abs(nx) - kotlin.math.abs(ny)) / reach
                        scope.launch { dx.snapTo(nx); dy.snapTo(ny); sx.snapTo(1f + 0.18f * pull); sy.snapTo(1f - 0.18f * pull) }
                    }
                },
        ) {
            val w = size.width; val h = size.height; val c = mood.body(P)
            // Body: a soft blob whose edge ripples slightly with each breath.
            val body = Path()
            val cx = w / 2; val cy = h * 0.56f; val r = w * 0.42f
            for (i in 0..48) {
                val a = 2 * PI * i / 48
                val wob = 1f + 0.035f * sin(3 * a + breath.value * PI).toFloat()
                val x = cx + (r * wob * cos(a)).toFloat(); val y = cy + (r * 0.9f * wob * sin(a)).toFloat() * (if (sin(a) > 0) 0.92f else 1f)
                if (i == 0) body.moveTo(x, y) else body.lineTo(x, y)
            }
            body.close()
            drawPath(body, c)
            drawCircle(Color.White.copy(alpha = 0.28f), r * 0.28f, Offset(cx - r * 0.38f, cy - r * 0.42f))
            // Eyes: their height is the blink times how rested you are.
            val ink = if (P.dark) P.bg else Color(0xFF1E2430)
            val eh = (r * 0.26f * lids * blink).coerceAtLeast(1.2f)
            for (s in listOf(-1f, 1f)) {
                drawOval(ink, Offset(cx + s * r * 0.36f - r * 0.1f, cy - r * 0.18f - eh / 2), Size(r * 0.2f, eh))
            }
            // Mouth: a smile, a line or a small frown, from the recovery verdict.
            val m = Path(); val mw = r * 0.34f; val my = cy + r * 0.22f
            m.moveTo(cx - mw / 2, my); m.quadraticBezierTo(cx, my + mw * 0.6f * mood.smile, cx + mw / 2, my)
            drawPath(m, ink, style = Stroke(width = r * 0.07f, cap = StrokeCap.Round))
            if (mood.smile > 0.5f) for (s in listOf(-1f, 1f)) drawCircle(Color(0xFFFF7A8A).copy(alpha = 0.35f), r * 0.1f, Offset(cx + s * r * 0.62f, cy + r * 0.08f))
        }
        if (bubble.currentState || bubble.targetState) Popup(
            alignment = Alignment.TopEnd, offset = with(LocalDensity.current) { IntOffset(4.dp.roundToPx(), 56.dp.roundToPx()) },
            properties = PopupProperties(focusable = false, clippingEnabled = true),
        ) {
            AnimatedVisibility(bubble, enter = scaleIn(Springs.bouncy(), transformOrigin = TransformOrigin(0.85f, 0f)) + fadeIn(),
                exit = scaleOut(transformOrigin = TransformOrigin(0.85f, 0f)) + fadeOut()) {
                Column(horizontalAlignment = Alignment.End) {
                    // A small point up at Bean, so the words read as its own.
                    Canvas(Modifier.padding(end = 20.dp).size(14.dp, 7.dp)) {
                        drawPath(Path().apply { moveTo(0f, size.height); lineTo(size.width / 2, 0f); lineTo(size.width, size.height); close() }, P.bg3)
                    }
                    Box(Modifier.widthIn(max = 220.dp).background(P.bg3, RoundedCornerShape(14.dp)).padding(horizontal = 12.dp, vertical = 8.dp)) {
                        Txt(mood.line, 13.sp, P.ink, lines = 3)
                    }
                }
            }
        }
    }
}

/** Moves less the further it is pulled, never past 1.6 × [reach]. */
internal fun rubber(v: Float, reach: Float): Float { val a = kotlin.math.abs(v); return kotlin.math.sign(v) * reach * 1.6f * (1 - 1 / (a / reach + 1)) }
