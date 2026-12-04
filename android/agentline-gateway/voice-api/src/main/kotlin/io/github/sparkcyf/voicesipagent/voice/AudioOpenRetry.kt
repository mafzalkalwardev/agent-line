package io.github.sparkcyf.voicesipagent.voice

/**
 * How many times to repeat a failed call-audio open, and when to switch method.
 *
 * A direct open that cannot find the telephony output is not a timing race: retrying it
 * four times drops the call about three seconds after answer. Other failures get one retry
 * for a late MODE_IN_CALL, then redirection. Redirection itself is not retried in a loop.
 */
object AudioOpenRetry {
    fun telephonyOutputUnavailable(message: String?): Boolean {
        val text = message.orEmpty()
        return text.contains("TYPE_TELEPHONY") && text.contains("output unavailable")
    }

    /** True only for one more try of the same method. Telephony-output failures never qualify. */
    fun sameMethodRetry(message: String?, priorFailures: Int): Boolean {
        if (telephonyOutputUnavailable(message)) return false
        val text = message.orEmpty()
        if (text.contains("official:") || text.contains("redirection")) return false
        return priorFailures < 1
    }

    /**
     * Method to open next. [REDIRECTION] when direct failed with a missing telephony output,
     * or after the one allowed retry of any other open failure. Null when the call should end.
     */
    fun fallbackMethod(currentMethod: Int, message: String?, priorFailures: Int): Int? {
        if (currentMethod == REDIRECTION) return if (sameMethodRetry(message, priorFailures)) currentMethod else null
        if (telephonyOutputUnavailable(message) || priorFailures >= 1) return REDIRECTION
        return currentMethod
    }

    const val AUTO = 0
    const val REDIRECTION = 1
    const val DIRECT = 2
}
