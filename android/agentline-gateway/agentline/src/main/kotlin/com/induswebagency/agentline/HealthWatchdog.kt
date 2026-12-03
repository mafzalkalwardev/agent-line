package com.induswebagency.agentline

enum class WatchdogAction { NONE, RESTART_CAPTURE, RESTART_HELPER }

data class WatchdogDecision(val action: WatchdogAction, val reason: String)

/**
 * Decides when to bring the in-app call-audio tap back.
 *
 * On Transsion phones the tap only works inside this app's process. If that process is later
 * restarted without the capture delegation, `app_capture` flips off and the next answered call
 * drops. This watchdog notices the loss, waits out a short blip, and restarts the delegation
 * when no call is up. Restarts are cooled down so a failure cannot loop.
 */
data class WatchInput(
    val captureOn: Boolean,
    val helperConnected: Boolean,
    val inCall: Boolean,
    val nowMs: Long,
    /** When capture was first observed off. Null while it is on, or before the first observation. */
    val captureLostSinceMs: Long?,
    /** When a restart was last requested. Null if this install has never restarted capture. */
    val lastRestartMs: Long?,
    val minLossMs: Long = 30_000,
    val cooldownMs: Long = 60_000,
)

object HealthWatchdog {
    fun evaluate(input: WatchInput): WatchdogDecision {
        if (input.inCall) return WatchdogDecision(WatchdogAction.NONE, "call in progress")
        if (input.captureOn) return WatchdogDecision(WatchdogAction.NONE, "capture on")
        val lostSince = input.captureLostSinceMs
            ?: return WatchdogDecision(WatchdogAction.NONE, "capture loss not timed yet")
        val lostFor = input.nowMs - lostSince
        if (lostFor < input.minLossMs) return WatchdogDecision(WatchdogAction.NONE, "capture loss still short")
        val last = input.lastRestartMs
        if (last != null && input.nowMs - last < input.cooldownMs) {
            return WatchdogDecision(WatchdogAction.NONE, "restart cooldown")
        }
        if (!input.helperConnected) {
            return WatchdogDecision(WatchdogAction.RESTART_HELPER, "privileged helper down and capture off")
        }
        return WatchdogDecision(WatchdogAction.RESTART_CAPTURE, "in-app capture off; restarting delegation")
    }

    /** Next loss timestamp. A healthy sample clears it. The first unhealthy sample starts the clock. */
    fun nextLossSince(captureOn: Boolean, previous: Long?, nowMs: Long): Long? = when {
        captureOn -> null
        previous != null -> previous
        else -> nowMs
    }
}
