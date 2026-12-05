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

    fun name(method: Int) = when (method) {
        REDIRECTION -> "redirection"
        DIRECT -> "direct"
        else -> "auto"
    }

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

    /**
     * Where this call's audio open must run.
     *
     * The app process can hold direct-capture grants while still lacking call redirection.
     * Health `redirect_audio` is the helper's grant. An automatic or redirection choice on
     * Android 13+ has to open in the process that can actually redirect, or the tap builds
     * a direct-only plan and the log only ever says `legacy:`.
     */
    data class AudioRouteFacts(
        val helperRedirect: Boolean = false,
        val inProcessAvailable: Boolean = false,
        val inProcessRedirect: Boolean = false,
        val pstnInterceptable: Boolean? = null,
        val manageOngoingCalls: Boolean? = null,
        val companionOverride: Boolean? = null,
    )

    data class AudioRoute(
        val useInProcess: Boolean,
        val openMethod: Int,
        val attempts: List<String>,
        /** Set when redirection was requested and neither process can attempt it. */
        val blocker: String? = null,
    )

    fun route(selected: Int, sdk: Int, facts: AudioRouteFacts): AudioRoute {
        if (selected !in AUTO..DIRECT) throw IllegalArgumentException("unknown audio method $selected")
        val redirectPossible = facts.helperRedirect || facts.inProcessRedirect
        val wantsRedirect = selected == REDIRECTION || (selected == AUTO && sdk >= 33 && redirectPossible)
        if (selected == REDIRECTION && !redirectPossible) {
            return AudioRoute(useInProcess = false, openMethod = REDIRECTION, attempts = emptyList(),
                blocker = redirectionBlocked("CALL_AUDIO_INTERCEPTION unavailable", facts))
        }
        val useInProcess = when {
            wantsRedirect && facts.inProcessRedirect -> true
            wantsRedirect -> false
            else -> facts.inProcessAvailable
        }
        val redirectSupported = if (useInProcess) facts.inProcessRedirect else facts.helperRedirect || wantsRedirect
        return AudioRoute(useInProcess, selected,
            order(selected, redirectSupported = redirectSupported, directSupported = true))
    }

    /** True when this failure means redirection was not possible, so direct must not hide it. */
    fun redirectionRequirementMissed(message: String?): Boolean {
        val text = message.orEmpty()
        return text.contains("PSTN audio interception unavailable") ||
            text.contains("CALL_AUDIO_INTERCEPTION") ||
            text.contains("call redirection API unavailable") ||
            text.contains("Call redirection was not opened")
    }

    /** Names only the requirements that are actually false, plus what to tap. */
    fun redirectionBlocked(detail: String, facts: AudioRouteFacts = AudioRouteFacts()): String {
        val parts = mutableListOf("Call redirection was not opened. $detail")
        if (facts.pstnInterceptable == false || detail.contains("PSTN") || detail.contains("pstn_interceptable")) {
            parts += "pstn_interceptable=false. Turn off Wi-Fi calling and place the call on the mobile network. Redirection applies only while that mobile call is up."
        }
        if (facts.manageOngoingCalls == false) {
            parts += "manage_ongoing_calls=false. Tap Re-run setup. That sets the MANAGE_ONGOING_CALLS app op to allow."
        }
        if (facts.companionOverride == false) {
            parts += "companion_override=false. Alongside-dialer mode needs Re-run setup, which adds this app as a call companion. Default dialer mode does not use the companion override."
        }
        if (detail.contains("CALL_AUDIO_INTERCEPTION") || detail.contains("redirection API")) {
            parts += "The helper needs android.permission.CALL_AUDIO_INTERCEPTION. Tap Re-run setup."
        }
        return parts.joinToString(" ")
    }

    /** Sentences for the phone screen when the saved method wants redirection. */
    fun redirectionGaps(facts: AudioRouteFacts): List<String> {
        val gaps = mutableListOf<String>()
        if (facts.pstnInterceptable == false) gaps += "pstn_interceptable=false. Turn off Wi-Fi calling and use the mobile network. An idle report can read false until a mobile call is up."
        if (facts.manageOngoingCalls == false) gaps += "manage_ongoing_calls=false. Tap Re-run setup so the helper allows the MANAGE_ONGOING_CALLS app op."
        if (facts.companionOverride == false) gaps += "companion_override=false. Alongside dialer needs Re-run setup to add this app as a call companion. Default dialer mode does not use it."
        return gaps
    }

    /**
     * Whether the selected method can be attempted on a call, for SIP readiness.
     *
     * A false isPstnCallAudioInterceptable probe ("redirection blocked") is a warning only:
     * the manual redirection builders have worked on phones that report it. While the helper
     * holds CALL_AUDIO_INTERCEPTION, redirection is attemptable and SIP stays registered.
     */
    fun audioAttemptable(method: Int, direct: Boolean, redirect: Boolean, interceptPermission: Boolean): Boolean {
        val redirectTry = redirect || interceptPermission
        return when (method) {
            REDIRECTION -> redirectTry
            DIRECT -> direct
            else -> direct || redirectTry
        }
    }

    /** Warning text when redirection will be attempted although the probe says it is blocked; null otherwise. */
    fun redirectionWarning(method: Int, redirect: Boolean, interceptPermission: Boolean, direct: Boolean): String? {
        if (method == DIRECT || redirect || !interceptPermission) return null
        if (method == AUTO && direct) return null
        return "Warning: redirection probe reports blocked (pstn_interceptable=false); calls still try it."
    }

    /**
     * The warning text for a status. A redirection tap that opened leaves the earlier helper
     * attempt in openFailures (for example "process-default audio attribution does not match
     * helper"). That is a normal fallback to the manual builders, not a problem. A failure of
     * the direct or legacy method still counts, as does any recovery detail.
     */
    fun openProblem(backend: String, openFailures: String, recoveryDetail: String): String {
        val failures = if (backend.startsWith(BACKEND_REDIRECTION) &&
            !fallbackCountsAsMethodFailure(backend, openFailures)) "" else openFailures
        return listOf(failures, recoveryDetail).filter { it.isNotBlank() }.joinToString("; ")
    }

    /**
     * Whether a call that opened [backend] after [openFailures] counts toward saving another method.
     *
     * A failed redirection helper followed by working manual redirection is the same family, so
     * it is not a method failure. Only a failure of the other family (direct, logged as `legacy:`)
     * counts.
     */
    fun fallbackCountsAsMethodFailure(backend: String, openFailures: String): Boolean {
        val parts = openFailures.split(";").map { it.trim() }.filter { it.isNotEmpty() }
        if (parts.isEmpty()) return false
        if (!backend.startsWith(BACKEND_REDIRECTION)) return true
        return parts.any { it.startsWith("legacy:") || it.startsWith("direct:") }
    }

    /**
     * Whether an opened tap must switch the call to MODE_CALL_REDIRECT (5) itself.
     *
     * Downlink extraction works in MODE_IN_CALL, but uplink injection is routed into the call
     * only in redirection mode. Before 1.0.11 that mode was entered only when the earpiece-mute
     * setting was on, so redirected calls with it off had one-way audio.
     */
    fun needsRedirectMode(sdk: Int, backend: String, muteAlreadyRequested: Boolean): Boolean =
        sdk >= 33 && backend.startsWith(BACKEND_REDIRECTION) && !muteAlreadyRequested

    /** Invite provisioning keeps a method only when the user chose it. Otherwise automatic. */
    fun forProvision(current: Int, explicit: Boolean, chosen: Boolean = false): Int =
        if ((chosen || explicit) && current in AUTO..DIRECT) current else AUTO

    /** How to log isPstnCallAudioInterceptable without treating a false answer as a reason to skip the open. */
    fun pstnProbeText(value: Boolean?, error: String?): String = when {
        !error.isNullOrBlank() -> "isPstnCallAudioInterceptable threw: $error"
        value == false -> "isPstnCallAudioInterceptable returned false"
        value == true -> "isPstnCallAudioInterceptable returned true"
        else -> "isPstnCallAudioInterceptable unavailable"
    }

    /** A false or throwing probe is not a reason to skip building redirection. */
    fun abortRedirectionBeforeOpen(value: Boolean?, error: String?): Boolean = false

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
