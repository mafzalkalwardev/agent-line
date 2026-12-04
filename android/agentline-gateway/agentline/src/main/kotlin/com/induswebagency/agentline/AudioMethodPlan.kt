package com.induswebagency.agentline

/**
 * Which call-audio backend to open, and in what order.
 *
 * Values match [io.github.sparkcyf.voicesipagent.privileged.AudioMethod]: 0 automatic,
 * 1 redirection, 2 direct. This module cannot depend on that Android type.
 *
 * Automatic prefers call redirection when the phone reports it (Android 13+ and
 * redirect_audio) and otherwise uses direct telephony. An explicit choice is tried
 * first. The other available method is always next, so a call ends only after every
 * available method has failed.
 */
object AudioMethodPlan {
    const val AUTO = 0
    const val REDIRECTION = 1
    const val DIRECT = 2

    const val BACKEND_REDIRECTION = "redirection"
    const val BACKEND_DIRECT = "direct"

    fun order(method: Int, redirectSupported: Boolean, directSupported: Boolean): List<String> {
        if (method !in AUTO..DIRECT) throw IllegalArgumentException("unknown audio method $method")
        val preferRedirect = method == REDIRECTION || (method == AUTO && redirectSupported)
        val ranked = if (preferRedirect) {
            listOf(BACKEND_REDIRECTION, BACKEND_DIRECT)
        } else {
            listOf(BACKEND_DIRECT, BACKEND_REDIRECTION)
        }
        return ranked.filter { backend ->
            (backend == BACKEND_REDIRECTION && redirectSupported) || (backend == BACKEND_DIRECT && directSupported)
        }
    }

    /** Invite provisioning keeps a method only when the user chose it. Otherwise automatic. */
    fun forProvision(current: Int, explicit: Boolean): Int =
        if (explicit && current in AUTO..DIRECT) current else AUTO

    /**
     * Invite provisioning used to force direct. 1.0.7 then marked every saved direct method as
     * explicit, so a phone that never chose it in the UI stayed on direct. Only [userChose]
     * (set from the UI, adb, or a settings file) keeps that method. Forced direct becomes automatic.
     * Redirection was never written by provisioning, so a saved redirection stays.
     */
    fun migratedAudioMethod(storedMethod: Int, userChose: Boolean): Pair<Int, Boolean> {
        if (userChose && storedMethod in AUTO..DIRECT) return storedMethod to true
        if (storedMethod == REDIRECTION) return REDIRECTION to true
        return AUTO to false
    }

    data class FailureStreak(val failedMethod: Int = -1, val workedMethod: Int = -1, val count: Int = 0)

    /** After the chosen method fails and another works on two calls, persist the one that worked. */
    fun noteWorkingFallback(previous: FailureStreak, failedMethod: Int, workedMethod: Int): Pair<FailureStreak, Int?> {
        if (failedMethod !in AUTO..DIRECT || workedMethod !in AUTO..DIRECT || failedMethod == workedMethod) {
            return previous to null
        }
        val count = if (previous.failedMethod == failedMethod && previous.workedMethod == workedMethod) {
            previous.count + 1
        } else {
            1
        }
        val streak = FailureStreak(failedMethod, workedMethod, count)
        return streak to if (count >= 2) workedMethod else null
    }
}
