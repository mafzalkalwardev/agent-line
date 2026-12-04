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
     * Older builds stored a chosen method without [markerPresent]. Provisioning only ever wrote
     * direct, so a saved redirection was the user's choice, and a saved direct method is kept too
     * so an upgrade does not silently change a phone that was already on that method.
     * Automatic stays automatic. A marker written by this build is used as stored.
     */
    fun explicitFromStored(method: Int, markerPresent: Boolean, markerValue: Boolean): Boolean =
        if (markerPresent) markerValue else method == REDIRECTION || method == DIRECT
}
