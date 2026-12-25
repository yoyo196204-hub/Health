package app.health.core

import java.time.ZonedDateTime

/**
 * What the core needs from the phone. The app gives it the real things (CoreHost.kt); the tests a record of what was asked,
 * so every tap can be replayed with no phone and no web page (CoreParityTest.kt).
 */
interface Phone {
    fun now(): ZonedDateTime
    /** Something only Android can do or say, by name: a haptic, a file, a permission, whether the strap is connected. */
    fun call(name: String, vararg a: Any?): Any?
    /** What the screens show now (Shell.kt ShellState.take). */
    fun show(msg: Map<String, Any?>)
    fun toast(msg: String, ms: Long, label: String)
    /** Runs [fn] on the core's own thread after [ms]; a newer one of the same [key] takes its place. */
    fun after(ms: Long, key: String, fn: () -> Unit)
    /** The state as text, for the vault. */
    fun write(text: String, seq: Long)
    /** Something the page still does: an address it draws, a tap on one of its screens, or a change it must read. */
    fun web(event: String, data: Map<String, Any?>)
}
