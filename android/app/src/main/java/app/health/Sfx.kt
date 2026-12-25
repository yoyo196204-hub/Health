package app.health

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import kotlin.math.PI
import kotlin.math.asin
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin

/**
 * The app's sounds, made on the phone from a few struck tones each (the same notes the web app plays, feel.js): short,
 * with a quick rise and a fall, never a beep. They play at the media volume and stay quiet when the phone does, unless
 * You › Feel says otherwise.
 */
class Sfx(private val a: MainActivity) {
    private class Note(val f: Double, val at: Double, val len: Double, val vol: Double, val tri: Boolean = false, val to: Double? = null)
    private val notes = mapOf(
        "press" to listOf(Note(2400.0, 0.0, .018, .05, true)), "detent" to listOf(Note(3000.0, 0.0, .014, .035, true)), "notch" to listOf(Note(2000.0, 0.0, .022, .07, true)),
        "hold" to listOf(Note(1200.0, 0.0, .03, .04)), "tick" to listOf(Note(1760.0, 0.0, .03, .06)), "swipe" to listOf(Note(880.0, 0.0, .1, .07, to = 1480.0)),
        "ok" to listOf(Note(880.0, 0.0, .14, .2), Note(1318.5, .06, .2, .18)), "done" to listOf(Note(1046.5, 0.0, .5, .17), Note(1318.5, .07, .5, .15), Note(1568.0, .14, .7, .15)),
        "warn" to listOf(Note(466.0, 0.0, .16, .2, true), Note(370.0, .11, .22, .2, true)), "heavy" to listOf(Note(180.0, 0.0, .22, .28, to = 90.0)),
        "connect" to listOf(Note(659.3, 0.0, .22, .18), Note(987.8, .09, .35, .18)), "lost" to listOf(Note(987.8, 0.0, .2, .18), Note(659.3, .1, .35, .18)),
        "start" to listOf(Note(1568.0, 0.0, .9, .14), Note(3136.0, 0.0, .5, .03)),
        "inhale" to listOf(Note(392.0, 0.0, 1.1, .12, to = 523.3)), "exhale" to listOf(Note(392.0, 0.0, 1.3, .11, to = 293.7)),
    )
    private val made = HashMap<String, ShortArray>()
    private var playing: AudioTrack? = null

    /** One sound as samples: each note rises over 8 ms and falls away to nothing, gliding to its second pitch if it has one. */
    private fun make(kind: String): ShortArray? = notes[kind]?.let { L ->
        val out = DoubleArray(((L.maxOf { it.at + it.len } + .02) * RATE).toInt())
        for (n in L) {
            val rise = min(.008, n.len / 3); var ph = 0.0; val s0 = (n.at * RATE).toInt()
            for (i in 0 until (n.len * RATE).toInt()) {
                val t = i / RATE.toDouble(); val f = if (n.to == null) n.f else n.f * (n.to / n.f).pow(min(1.0, t / (n.len * .8)))
                ph += 2 * PI * f / RATE
                val g = if (t < rise) FLOOR * (n.vol / FLOOR).pow(t / rise) else n.vol * (FLOOR / n.vol).pow((t - rise) / (n.len - rise))
                if (s0 + i < out.size) out[s0 + i] += g * if (n.tri) asin(sin(ph)) * 2 / PI else sin(ph)
            }
        }
        ShortArray(out.size) { (out[it].coerceIn(-1.0, 1.0) * 32767).toInt().toShort() }
    }

    /** Plays [kind]; says why it was not heard ("vibrate", "silent", "media"), or the media volume it played at ("8 of 15"). */
    @Synchronized fun play(kind: String, volume: String, always: Boolean): String? {
        val ring = a.ringer(); if (!always && ring != "normal") return ring
        val am = a.getSystemService(android.content.Context.AUDIO_SERVICE) as android.media.AudioManager
        val at = am.getStreamVolume(android.media.AudioManager.STREAM_MUSIC); if (at == 0) return "media"
        val pcm = made.getOrPut(kind) { make(kind) ?: return null }; val gain = when (volume) { "soft" -> .45; "loud" -> 1.8; else -> 1.0 }
        try {
            playing?.let { it.stop(); it.release() }; playing = null
            val out = ShortArray(pcm.size) { (pcm[it] * gain).coerceIn(-32767.0, 32767.0).toInt().toShort() }
            playing = AudioTrack.Builder().setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                .setAudioFormat(AudioFormat.Builder().setSampleRate(RATE).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                .setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(out.size * 2).build().apply { write(out, 0, out.size); play() }
        } catch (e: Exception) { Crash.note(a, e); return null }
        return "$at of ${am.getStreamMaxVolume(android.media.AudioManager.STREAM_MUSIC)}"
    }
    private companion object { const val RATE = 44100; const val FLOOR = .0001 }
}
