package com.induswebagency.agentline

enum class WatchdogAction { NONE, RESTART_CAPTURE, RESTART_HELPER }

data class WatchdogDecision(val action: WatchdogAction, val reason: String)

/**
 * Decides when to bring the in-app call-audio tap back.
 *
 * On some phones the tap only works inside this app's process. If that process is later
 * restarted without the capture delegation, `app_capture` flips off and the next answered call
 * drops. Restarting the delegation uses `am instrument`, which kills the process and drops SIP
 * registration, so a ringing or active call always blocks it. Idle restarts wait at least five
 * minutes and then back off. A process that already holds the delegation is not restarted again.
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
    /** How many capture restarts have already been requested since capture was last healthy. */
    val restartAttempt: Int = 0,
    /** This process is already the capture-delegation instrumentation, so another start would only drop SIP. */
    val alreadyDelegated: Boolean = false,
    val minLossMs: Long = 30_000,
)

object HealthWatchdog {
    const val MIN_RESTART_GAP_MS = 5 * 60_000L
    const val MAX_RESTART_GAP_MS = 60 * 60_000L

    /** Gap before the next restart. Attempt 1 waits five minutes; each further restart doubles it. */
    fun cooldownFor(completedRestarts: Int): Long {
        if (completedRestarts <= 1) return MIN_RESTART_GAP_MS
        val shift = (completedRestarts - 1).coerceIn(0, 4)
        return (MIN_RESTART_GAP_MS shl shift).coerceAtMost(MAX_RESTART_GAP_MS)
    }

    fun evaluate(input: WatchInput): WatchdogDecision {
        if (input.inCall) {
            return WatchdogDecision(WatchdogAction.NONE, "call ringing or active; not restarting the process or SIP")
        }
        if (input.captureOn) return WatchdogDecision(WatchdogAction.NONE, "capture on")
        if (input.alreadyDelegated) {
            return WatchdogDecision(
                WatchdogAction.NONE,
                "capture delegation already running; not restarting the process, SIP stays registered",
            )
        }
        val lostSince = input.captureLostSinceMs
            ?: return WatchdogDecision(WatchdogAction.NONE, "capture loss not timed yet")
        val lostFor = input.nowMs - lostSince
        if (lostFor < input.minLossMs) return WatchdogDecision(WatchdogAction.NONE, "capture loss still short")
        val last = input.lastRestartMs
        val waitMs = cooldownFor(input.restartAttempt)
        if (last != null && input.nowMs - last < waitMs) {
            return WatchdogDecision(
                WatchdogAction.NONE,
                "restart backoff after attempt ${input.restartAttempt}; waiting ${waitMs / 1000}s between capture restarts",
            )
        }
        if (!input.helperConnected) {
            return WatchdogDecision(WatchdogAction.RESTART_HELPER, "privileged helper down and capture off")
        }
        val next = input.restartAttempt + 1
        return WatchdogDecision(
            WatchdogAction.RESTART_CAPTURE,
            "in-app capture off for ${lostFor / 1000}s; restarting capture delegation " +
                "(attempt $next, process restart, SIP re-registers before ready, next backoff ${cooldownFor(next) / 1000}s)",
        )
    }

    /** Next loss timestamp. A healthy sample clears it. The first unhealthy sample starts the clock. */
    fun nextLossSince(captureOn: Boolean, previous: Long?, nowMs: Long): Long? = when {
        captureOn -> null
        previous != null -> previous
        else -> nowMs
    }
}
