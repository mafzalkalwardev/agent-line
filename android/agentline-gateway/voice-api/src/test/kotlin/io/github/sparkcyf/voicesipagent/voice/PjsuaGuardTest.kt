package io.github.sparkcyf.voicesipagent.voice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class PjsuaGuardTest {
    @Test fun streamStatsStayUnreadUntilMediaIsActive() {
        assertFalse(PjsuaGuard.streamStatsReadable(false))
        assertTrue(PjsuaGuard.streamStatsReadable(true))
    }

    @Test fun callbackThrowableDoesNotEscapeEvenWhenTheLoggerFails() {
        var seen: Throwable? = null
        val failure = AssertionError("director")
        PjsuaGuard.guard({ seen = it }) { throw failure }
        assertSame(failure, seen)

        // java.lang.Error (and pjsua2's own Error) must be caught, not only Exception.
        PjsuaGuard.guard({ throw IllegalStateException("logger failed") }) { throw OutOfMemoryError("swig") }
    }

    @Test fun unansweredDialerCallIsEndedInTheForeground() {
        assertTrue(PjsuaGuard.endForegroundDialerCall(alreadyLeaving = false, holdsDialer = true))
        assertFalse(PjsuaGuard.endForegroundDialerCall(alreadyLeaving = true, holdsDialer = true))
        assertFalse(PjsuaGuard.endForegroundDialerCall(alreadyLeaving = false, holdsDialer = false))
        assertFalse(PjsuaGuard.holdsDialer(null, null))
        assertFalse(PjsuaGuard.holdsDialer("", "com.induswebagency.agentline.gateway"))
        assertTrue(PjsuaGuard.holdsDialer(
            "com.induswebagency.agentline.gateway",
            "com.induswebagency.agentline.gateway",
        ))
    }

    @Test fun statusLineDropsAStaleRegisteredDetail() {
        assertEquals("not registered", PjsuaGuard.registrationText(false, "registered (pjsua2, 300s)"))
        assertEquals("not registered", PjsuaGuard.registrationText(false, ""))
        assertEquals("registering", PjsuaGuard.registrationText(false, "registering"))
        assertEquals(
            "held unregistered: cellular side not ready",
            PjsuaGuard.registrationText(false, "held unregistered: cellular side not ready"),
        )
        assertEquals("SIP worker failed: poll failed", PjsuaGuard.registrationText(false, "SIP worker failed: poll failed"))
        assertEquals("registered (pjsua2, 300s)", PjsuaGuard.registrationText(true, "registered (pjsua2, 300s)"))
    }
}
