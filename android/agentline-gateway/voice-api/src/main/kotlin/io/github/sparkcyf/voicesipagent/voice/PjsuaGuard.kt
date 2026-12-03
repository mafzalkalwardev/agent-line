package io.github.sparkcyf.voicesipagent.voice

/**
 * pjsua2 calls Java through SWIG directors. A throwable that leaves one of those callbacks
 * is not a normal Java exception on the pjsua thread: it segfaults that native thread.
 * Stream statistics are also invalid until PJSUA has an active media stream. Asking earlier
 * raises PJ_EINVAL inside the callback, which is the crash on a cancelled unanswered INVITE.
 */
object PjsuaGuard {
    /** [Call.getStreamStat] / getStreamInfo are safe only after media has gone active. */
    fun streamStatsReadable(mediaActive: Boolean): Boolean = mediaActive

    /**
     * Runs a pjsua2 director callback. [onError] failures are swallowed too: the logger must
     * not become the throwable that escapes back into native code.
     */
    fun guard(onError: (Throwable) -> Unit, body: () -> Unit) {
        val failure = try {
            body()
            null
        } catch (t: Throwable) {
            t
        } ?: return
        try {
            onError(failure)
        } catch (_: Throwable) {
        }
    }

    /**
     * Unanswered gateway calls need TelecomManager.endCall when this app is the default dialer.
     * Call.disconnect() alone is ignored by some Android 11 dialer stacks while the callee is still alerting.
     */
    fun endForegroundDialerCall(alreadyLeaving: Boolean, holdsDialer: Boolean): Boolean =
        !alreadyLeaving && holdsDialer

    /** Null packages are not a match: an unstubbed test double must not look like the default dialer. */
    fun holdsDialer(ourPackage: String?, dialerPackage: String?): Boolean =
        !ourPackage.isNullOrEmpty() && ourPackage == dialerPackage

    /**
     * Text for the in-app status line. A not-ready endpoint must not keep the previous "registered" copy.
     */
    fun registrationText(ready: Boolean, detail: String): String {
        if (ready) return detail.ifBlank { "registered" }
        if (detail.isBlank() || STALE_REGISTERED.containsMatchIn(detail)) return "not registered"
        return detail
    }

    private val STALE_REGISTERED = Regex("""(?i)\bregistered\b""")
}
