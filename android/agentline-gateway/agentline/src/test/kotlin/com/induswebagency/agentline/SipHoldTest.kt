package com.induswebagency.agentline

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SipHoldTest {
    @Test fun shizukuDownDoesNotHoldSip() {
        assertNull(cellularProblemBlockingSip(
            gatewayRunning = true,
            dialerChangeRunning = false,
            helperDown = true,
            accessProblem = null,
            audioReady = false,
            audioDetail = "",
        ))
    }

    @Test fun helperReportingAudioDownStillHoldsSip() {
        assertEquals(
            "Selected call audio unavailable: direct tap missing",
            cellularProblemBlockingSip(
                gatewayRunning = true,
                dialerChangeRunning = false,
                helperDown = false,
                accessProblem = null,
                audioReady = false,
                audioDetail = "direct tap missing",
            ),
        )
    }

    @Test fun companionSetupDoesNotHoldSipWhileTheHelperIsDown() {
        assertNull(cellularProblemBlockingSip(
            gatewayRunning = true,
            dialerChangeRunning = false,
            helperDown = true,
            accessProblem = "Companion call setup incomplete",
            audioReady = false,
            audioDetail = "",
        ))
        assertEquals(
            "Companion call setup incomplete",
            cellularProblemBlockingSip(
                gatewayRunning = true,
                dialerChangeRunning = false,
                helperDown = false,
                accessProblem = "Companion call setup incomplete",
                audioReady = true,
                audioDetail = "",
            ),
        )
    }

    @Test fun missingDialerStillHoldsSip() {
        assertEquals(
            "Select this app as default dialer to enable gateway calls",
            cellularProblemBlockingSip(
                gatewayRunning = true,
                dialerChangeRunning = false,
                helperDown = true,
                accessProblem = "Select this app as default dialer to enable gateway calls",
                audioReady = false,
                audioDetail = "",
            ),
        )
    }
}
