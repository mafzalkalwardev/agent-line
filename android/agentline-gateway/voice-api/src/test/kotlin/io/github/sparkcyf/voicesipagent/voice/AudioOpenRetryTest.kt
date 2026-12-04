package io.github.sparkcyf.voicesipagent.voice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AudioOpenRetryTest {
    @Test fun samsungTelephonyOutputFailureUsesRedirectionImmediately() {
        val message = "legacy: IllegalStateException: TYPE_TELEPHONY output unavailable"
        assertTrue(AudioOpenRetry.telephonyOutputUnavailable(message))
        assertFalse(AudioOpenRetry.sameMethodRetry(message, priorFailures = 0))
        assertEquals(AudioOpenRetry.REDIRECTION, AudioOpenRetry.fallbackMethod(AudioOpenRetry.DIRECT, message, priorFailures = 0))

        val opened = mutableListOf<Int>()
        var method = AudioOpenRetry.DIRECT
        var prior = 0
        repeat(4) {
            if (!AudioOpenRetry.sameMethodRetry(message, prior) && method == AudioOpenRetry.DIRECT && prior == 0 && opened.isEmpty()) {
                val next = AudioOpenRetry.fallbackMethod(method, message, prior)
                if (next == null || next == method) return@repeat
                opened += next
                method = next
                prior = 0
            } else if (AudioOpenRetry.sameMethodRetry(message, prior)) {
                prior++
                opened += method
            } else {
                return@repeat
            }
        }
        assertEquals(listOf(AudioOpenRetry.REDIRECTION), opened)
    }

    @Test fun otherOpenFailureRetriesOnceThenUsesRedirection() {
        val message = "legacy: IllegalStateException: not in a cellular call: audio mode=0"
        assertEquals(AudioOpenRetry.DIRECT, AudioOpenRetry.fallbackMethod(AudioOpenRetry.DIRECT, message, priorFailures = 0))
        assertTrue(AudioOpenRetry.sameMethodRetry(message, priorFailures = 0))
        assertEquals(AudioOpenRetry.REDIRECTION, AudioOpenRetry.fallbackMethod(AudioOpenRetry.DIRECT, message, priorFailures = 1))
        assertFalse(AudioOpenRetry.sameMethodRetry(message, priorFailures = 1))
    }

    @Test fun redirectionFailureDoesNotLoop() {
        val message = "official: IllegalStateException: PSTN audio interception unavailable"
        assertFalse(AudioOpenRetry.sameMethodRetry(message, priorFailures = 0))
        assertFalse(AudioOpenRetry.sameMethodRetry(message, priorFailures = 1))
        assertNull(AudioOpenRetry.fallbackMethod(AudioOpenRetry.REDIRECTION, message, priorFailures = 0))
        assertNull(AudioOpenRetry.fallbackMethod(AudioOpenRetry.REDIRECTION, message, priorFailures = 1))
    }
}
