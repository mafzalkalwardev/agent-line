package com.induswebagency.agentline

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class HealthWatchdogTest {
    @Test fun captureOnDoesNothing() {
        val decision = HealthWatchdog.evaluate(sample(captureOn = true, lostSince = 0))
        assertEquals(WatchdogAction.NONE, decision.action)
    }

    @Test fun aLiveCallBlocksRestart() {
        val decision = HealthWatchdog.evaluate(sample(inCall = true, lostSince = 0))
        assertEquals(WatchdogAction.NONE, decision.action)
        assertEquals("call in progress", decision.reason)
    }

    @Test fun aShortLossDoesNotRestart() {
        val decision = HealthWatchdog.evaluate(sample(lostSince = 90_000))
        assertEquals(WatchdogAction.NONE, decision.action)
    }

    @Test fun aSustainedLossWithTheHelperRestartsCapture() {
        val decision = HealthWatchdog.evaluate(sample(lostSince = 0))
        assertEquals(WatchdogAction.RESTART_CAPTURE, decision.action)
    }

    @Test fun aSustainedLossWithoutTheHelperAsksForTheHelper() {
        val decision = HealthWatchdog.evaluate(sample(helper = false, lostSince = 0))
        assertEquals(WatchdogAction.RESTART_HELPER, decision.action)
    }

    @Test fun cooldownSuppressesASecondRestart() {
        val cooled = HealthWatchdog.evaluate(sample(lostSince = 0, lastRestart = 80_000))
        assertEquals(WatchdogAction.NONE, cooled.action)
        val later = HealthWatchdog.evaluate(sample(now = 160_000, lostSince = 0, lastRestart = 80_000))
        assertEquals(WatchdogAction.RESTART_CAPTURE, later.action)
    }

    @Test fun lossClockClearsWhenCaptureReturns() {
        assertNull(HealthWatchdog.nextLossSince(captureOn = true, previous = 10, nowMs = 20))
        assertEquals(10L, HealthWatchdog.nextLossSince(captureOn = false, previous = 10, nowMs = 20))
        assertEquals(20L, HealthWatchdog.nextLossSince(captureOn = false, previous = null, nowMs = 20))
    }

    private fun sample(
        captureOn: Boolean = false,
        helper: Boolean = true,
        inCall: Boolean = false,
        now: Long = 100_000,
        lostSince: Long? = null,
        lastRestart: Long? = null,
    ) = WatchInput(
        captureOn = captureOn,
        helperConnected = helper,
        inCall = inCall,
        nowMs = now,
        captureLostSinceMs = lostSince,
        lastRestartMs = lastRestart,
    )
}
