package io.github.sparkcyf.voicesipagent.privileged.shell

import com.induswebagency.agentline.AudioMethodPlan
import io.github.sparkcyf.voicesipagent.privileged.AudioMethod

/** Capture/injection backends the tap can open. */
internal enum class TapBackend { REDIRECTION, DIRECT }

/**
 * Redirection opened after the capability plan left it out. The requested method stays in force,
 * so an automatic call still abandons a silent redirection downlink for direct.
 */
internal fun recoveryAfterForcedRedirection(requestedMethod: Int): TapRecovery =
    TapRecovery(requestedMethod, redirectSupported = true, directSupported = true)

internal fun tapBackend(id: String): TapBackend = when (id) {
    AudioMethodPlan.BACKEND_REDIRECTION -> TapBackend.REDIRECTION
    AudioMethodPlan.BACKEND_DIRECT -> TapBackend.DIRECT
    else -> throw IllegalArgumentException("unknown audio backend $id")
}

/**
 * Pure decision logic for keeping a call's audio tap alive. [CallAudioTap] performs the actions;
 * this class only tracks which recoveries the current tap has already used.
 */
internal class TapRecovery(
    method: Int,
    redirectSupported: Boolean = true,
    directSupported: Boolean = true,
) {
    sealed interface Action {
        /** Rebuild only the capture record of the current backend, at the same rate. */
        data object RecreateRecord : Action
        /** Release the current backend and open [backend] mid-call. */
        data class Switch(val backend: TapBackend) : Action
        data object Close : Action
    }

    /**
     * Backends this tap may use, in order. The chosen method is first. The other available
     * method follows, so a failure can fall through before the call is ended. Silence on an
     * explicit method is left alone: only automatic abandons a quiet redirection tap.
     */
    val plan: List<TapBackend> = AudioMethodPlan.order(method, redirectSupported, directSupported).map(::tapBackend)

    private val leaveOnSilence = method == AudioMethod.AUTO

    private var current = -1
    private var muteRecoveryUsed = false
    private var transientRecoveryUsed = false
    private var zeroCheckDone = false

    val backend: TapBackend? get() = plan.getOrNull(current)

    /** Records which plan entry actually opened, so fallbacks only move forward. */
    fun opened(backend: TapBackend) {
        val index = plan.indexOf(backend)
        require(index >= 0) { "$backend is not in $plan" }
        current = index
        // Each backend gets its own record recoveries and downlink check.
        muteRecoveryUsed = false
        transientRecoveryUsed = false
        zeroCheckDone = false
    }

    /**
     * The record returned <= 0. [muteWithdrawn] is true when our own voice-call stream mute was
     * just withdrawn because of this failure.
     */
    fun onCaptureFailure(muteWithdrawn: Boolean): Action {
        if (backend == TapBackend.DIRECT) {
            if (muteWithdrawn && !muteRecoveryUsed) {
                muteRecoveryUsed = true
                return Action.RecreateRecord
            }
            if (!transientRecoveryUsed) {
                transientRecoveryUsed = true
                return Action.RecreateRecord
            }
        }
        return next()?.let(Action::Switch) ?: Action.Close
    }

    /** The direct record could not be rebuilt. Skip the remaining recreates and try the next backend. */
    fun recreateFailed(): Action {
        muteRecoveryUsed = true
        transientRecoveryUsed = true
        return next()?.let(Action::Switch) ?: Action.Close
    }

    /** [backend] did not open. Skip it and ask for whatever remains. */
    fun switchFailed(backend: TapBackend): Action {
        val index = plan.indexOf(backend)
        if (index > current) current = index
        return next()?.let(Action::Switch) ?: Action.Close
    }

    /**
     * Called for each captured frame with the current backend's frame count and peak. Returns a
     * switch when the downlink stayed digital zero for [ZERO_DOWNLINK_FRAMES]; checked once.
     */
    fun onDownlinkFrames(frames: Long, peak: Int): Action? {
        if (zeroCheckDone || frames < ZERO_DOWNLINK_FRAMES) return null
        zeroCheckDone = true
        if (peak != 0 || !leaveOnSilence) return null
        return next()?.let(Action::Switch)
    }

    private fun next(): TapBackend? = plan.getOrNull(current + 1)

    companion object {
        /**
         * AUTO order. Field reports (issue #1: POCO F6/F3, vivo V30 Lite, Galaxy A15, Redmi Note 13 Pro)
         * only got two-way audio from DIRECT, but redirection is the only backend verified on the
         * Pixel 11 Pro. Decide direct-first after testing DIRECT on the Pixel 11 Pro and moto.
         */
        val AUTO_ORDER = listOf(TapBackend.REDIRECTION, TapBackend.DIRECT)

        /** 3 s of 20 ms frames; a live cellular downlink carries at least comfort noise by then. */
        const val ZERO_DOWNLINK_FRAMES = 150L
    }
}
