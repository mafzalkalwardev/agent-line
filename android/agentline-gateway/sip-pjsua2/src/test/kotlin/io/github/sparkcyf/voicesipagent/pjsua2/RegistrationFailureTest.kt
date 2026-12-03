package io.github.sparkcyf.voicesipagent.pjsua2

import org.junit.Assert.assertEquals
import org.junit.Test

class RegistrationFailureTest {
    @Test fun keepsTheTlsHandshakeReasonOnTheStatusLine() {
        assertEquals(
            "register failed: 503 Service Unavailable; TLS handshake failed: certificate verify failed",
            registrationFailureDetail(503, "Service Unavailable", "TLS handshake failed: certificate verify failed"),
        )
        assertEquals("register failed: 408 Request Timeout", registrationFailureDetail(408, "Request Timeout", null))
    }
}
